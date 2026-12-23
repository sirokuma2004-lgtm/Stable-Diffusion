"""Prompt Atelier ホストサーバー

- web/ の画面を配信する
- Forge (Stable Diffusion WebUI Forge) の API を中継して画像を生成する
- 生成した画像を履歴として保存し、スマホからも閲覧できるようにする

標準ライブラリだけで動く（サムネイルは Pillow があれば作る）。
"""
from __future__ import annotations

import base64
import gzip
import hashlib
import io
import ipaddress
import json
import logging
import os
import queue
import random
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import Counter
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import tagger

try:
    from PIL import Image  # type: ignore
except Exception:  # Pillow は任意
    Image = None

APP_NAME = "PromptAtelier"
VERSION = "1.1.0"
log = logging.getLogger("atelier")


# ─────────────────────────── パス・設定 ───────────────────────────

def data_dir() -> Path:
    if os.name == "nt":
        root = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
    else:
        root = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    d = root / APP_NAME
    d.mkdir(parents=True, exist_ok=True)
    return d


def default_output_dir() -> Path:
    return Path.home() / "Pictures" / APP_NAME


def web_dir() -> Path:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
    return base / "web"


def new_access_key() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 読み間違えやすい文字を除く
    raw = "".join(secrets.choice(alphabet) for _ in range(12))
    return "-".join(raw[i:i + 4] for i in range(0, 12, 4))


class Config:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data = {
            "port": 7870,
            "forge_url": "http://127.0.0.1:7860",
            "access_key": "",
            "output_dir": str(default_output_dir()),
        }
        if path.exists():
            try:
                self.data.update(json.loads(path.read_text("utf-8")))
            except Exception:
                log.exception("設定ファイルを読めませんでした")
        if not self.data.get("access_key"):
            self.data["access_key"] = new_access_key()
        self.save()

    def __getitem__(self, k):
        return self.data[k]

    def update(self, **kw):
        with self.lock:
            self.data.update(kw)
            self.save()

    def save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), "utf-8")
        tmp.replace(self.path)

    @property
    def output_dir(self) -> Path:
        p = Path(self.data["output_dir"]).expanduser()
        p.mkdir(parents=True, exist_ok=True)
        return p


# ─────────────────────────── Forge API ───────────────────────────

class ForgeError(Exception):
    pass


class Forge:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self._cache: dict[str, tuple[float, object]] = {}

    @property
    def url(self) -> str:
        return self.cfg["forge_url"].rstrip("/")

    def call(self, path: str, body=None, timeout: float = 10):
        data = None if body is None else json.dumps(body).encode("utf-8")
        req = urllib.request.Request(self.url + path, data=data, method="POST" if body is not None else "GET",
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8") or "null")
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = json.loads(e.read().decode("utf-8")).get("detail") or ""
            except Exception:
                pass
            if e.code == 404:
                raise ForgeError("Forge の API が見つかりません。Forge を --api 付きで起動してください。") from e
            raise ForgeError(f"Forge がエラーを返しました ({e.code}) {detail}".strip()) from e
        except (urllib.error.URLError, socket.timeout, ConnectionError, TimeoutError) as e:
            raise ForgeError(f"Forge ({self.url}) に接続できません") from e

    def cached(self, key: str, fn, ttl: float = 30):
        now = time.time()
        hit = self._cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
        v = fn()
        self._cache[key] = (now, v)
        return v

    def clear_cache(self):
        self._cache.clear()

    def info(self) -> dict:
        out = {"ok": False, "url": self.url, "error": None}
        try:
            opts = self.call("/sdapi/v1/options", timeout=5)
            out["current_model"] = (opts or {}).get("sd_model_checkpoint") or ""
            out["models"] = self.cached("models", lambda: [m["title"] for m in self.call("/sdapi/v1/sd-models")])
            out["samplers"] = self.cached("samplers", lambda: [s["name"] for s in self.call("/sdapi/v1/samplers")])
            try:
                out["schedulers"] = self.cached("schedulers", lambda: [s.get("label") or s["name"] for s in self.call("/sdapi/v1/schedulers")])
            except ForgeError:
                out["schedulers"] = []
            out["upscalers"] = self.cached("upscalers", self._upscalers, ttl=300)
            out["ad_models"] = self.cached("ad_models", self._ad_models, ttl=300)
            out["ok"] = True
        except ForgeError as e:
            out["error"] = str(e)
        return out

    def _upscalers(self) -> list:
        """Hires.fix で使える拡大方法（Latent 系と、ESRGAN などの拡大モデル）"""
        names: list[str] = []
        try:
            names += [m["name"] for m in self.call("/sdapi/v1/latent-upscale-modes") or [] if m.get("name")]
        except ForgeError:
            names += ["Latent"]
        try:
            names += [m["name"] for m in self.call("/sdapi/v1/upscalers") or [] if m.get("name") and m["name"] != "None"]
        except ForgeError:
            pass
        return list(dict.fromkeys(names))

    def _ad_models(self) -> list:
        """ADetailer が入っていれば、その検出モデルの一覧。無ければ空"""
        try:
            return list((self.call("/adetailer/v1/ad_model") or {}).get("ad_model") or [])
        except ForgeError:
            return []

    def loras(self, refresh=False) -> list:
        if refresh:
            try:
                self.call("/sdapi/v1/refresh-loras", {}, timeout=60)
            except ForgeError:
                pass
            self._cache.pop("loras", None)

            self._cache.pop("loras_raw", None)

        def fetch():
            res = [{"name": i.get("name"), "alias": i.get("alias") or ""} for i in self.loras_raw() if i.get("name")]
            return sorted(res, key=lambda x: x["name"].lower())
        return self.cached("loras", fetch, ttl=300)

    def loras_raw(self) -> list:
        """LoRA の一覧（ファイルの場所と学習時のメタデータつき）"""
        return self.cached("loras_raw", lambda: self.call("/sdapi/v1/loras", timeout=30) or [], ttl=300)

    def models_raw(self) -> list:
        return self.cached("models_raw", lambda: self.call("/sdapi/v1/sd-models") or [], ttl=300)


# ─────────────────────────── 履歴 ───────────────────────────

class History:
    # 縮小版：一覧用（thumb）と、ビューア用（view。PNG より軽い JPEG）
    SIZES = {"thumb": (384, ".jpg", 80), "view": (1600, ".v.jpg", 90)}

    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.lock = threading.Lock()
        self.thumbs = data_dir() / "thumbs"
        self.thumbs.mkdir(exist_ok=True)
        self._list_cache: dict = {}
        self._todo: "queue.Queue[Path]" = queue.Queue()
        threading.Thread(target=self._thumb_worker, daemon=True).start()
        threading.Thread(target=self._backfill, daemon=True).start()

    @property
    def index(self) -> Path:
        return self.cfg.output_dir / "history.jsonl"

    def _read(self) -> list[dict]:
        if not self.index.exists():
            return []
        out = []
        for line in self.index.read_text("utf-8").splitlines():
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError:
                    pass
        return out

    @staticmethod
    def _words(r: dict) -> tuple[set, set]:
        """その絵を作ったタグ（小文字・空白区切り）と LoRA の名前。ランダム枠は、実際に使われた語だけ"""
        norm = lambda t: " ".join(str(t).replace("\\", "").replace("_", " ").lower().split())
        used = {norm(re.sub(r"^[(\[{]+|(?<!\\)[)\]}]+$|:[\d.]+\)*$", "", p.strip())) for p in str(r.get("prompt") or "").split(",")}
        pos = (r.get("items") or {}).get("pos")
        if not pos:
            loras = set(re.findall(r"<lora:([^:>]+)", str(r.get("prompt") or "")))
            return {w for w in used if w and "<" not in w and w != "break"}, loras
        words, loras = set(), set()
        for x in pos:
            t = str(x.get("t") or "") if isinstance(x, dict) else ""
            if t.startswith("<lora:"):
                loras.add(t[6:].rstrip(">").split(":")[0])
            elif t.startswith("{") and t.endswith("}"):
                words |= {w for w in map(norm, t[1:-1].split("|")) if w in used}
            elif t:
                words.add(norm(t))
        words.discard("")
        return words, loras

    def _rows(self) -> list[tuple[dict, set, set]]:
        """新しい順の全履歴と、その語。読み込みとファイルの確認は重いので、履歴が変わるまで（最長 30 秒）使い回す"""
        try:
            mt = self.index.stat().st_mtime_ns
        except OSError:
            return []
        hit = self._list_cache.get("rows")
        if hit and hit[0] == mt and time.time() - hit[1] < 30:
            return hit[2]
        with self.lock:
            rows = [(r, *self._words(r)) for r in self._read() if (self.cfg.output_dir / r["file"]).exists()]
        rows.reverse()
        self._list_cache["rows"] = (mt, time.time(), rows)
        return rows

    def find(self, fav: bool = False, q: list | None = None) -> list[tuple[dict, set, set]]:
        """絞り込み。q は [種類, 値] の並びで、すべてに合う絵を返す。種類は tag・model・lora"""
        def ok(row):
            r, words, loras = row
            return (not fav or r.get("fav")) and all(
                v in words if k == "tag" else v in loras if k == "lora" else k == "model" and r.get("model") == v for k, v in q or [])
        return [row for row in self._rows() if ok(row)]

    def list(self, offset: int, limit: int, fav: bool = False, q: list | None = None) -> dict:
        """一覧の一部と、全体の枚数、日付ごとの枚数（新しい順）"""
        rows = self.find(fav, q)
        days: list[list] = []
        for r, *_ in rows:
            d = str(r["file"]).split("/")[0]
            if not days or days[-1][0] != d:
                days.append([d, 0])
            days[-1][1] += 1
        return {"items": [r for r, *_ in rows[offset:offset + limit]], "total": len(rows), "days": days}

    def facets(self, fav: bool = False, q: list | None = None) -> dict:
        """絞り込みの候補と、その枚数（多い順）"""
        tags, models, loras = Counter(), Counter(), Counter()
        for r, w, l in self.find(fav, q):
            tags.update(w)
            loras.update(l)
            if r.get("model"):
                models[r["model"]] += 1
        return {"tags": tags.most_common(3000), "models": models.most_common(), "loras": loras.most_common()}

    def lora_usage(self) -> dict:
        """これまでの生成で、各 LoRA を使った絵の枚数"""
        return dict(Counter(n for _, _, loras in self._rows() for n in loras))

    def usage(self) -> dict:
        """これまでの生成で、各タグを使った回数（ポジティブ・ネガティブとも）"""
        try:
            mt = self.index.stat().st_mtime
        except OSError:
            return {}
        hit = self._list_cache.get("usage")
        if hit and hit[0] == mt:
            return hit[2]
        with self.lock:
            recs = self._read()
        out: dict[str, int] = {}
        for r in recs:
            it = r.get("items") or {}
            tags = [x.get("t") for x in (it.get("pos") or []) + (it.get("neg") or []) if isinstance(x, dict)]
            if not it:
                tags = [re.sub(r"^[(\[]+|[)\]]+$|:[\d.]+\)?$", "", p.strip()) for p in
                        (str(r.get("prompt") or "") + "," + str(r.get("negative_prompt") or "")).split(",")]
            for t in {str(t).strip().lower().replace("_", " ") for t in tags if t}:
                if t and not t.startswith("<"):
                    out[t] = out.get(t, 0) + 1
        self._list_cache["usage"] = (mt, time.time(), out)
        return out

    def _write(self, items: list[dict]):
        tmp = self.index.with_suffix(".tmp")
        tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in items), "utf-8")
        tmp.replace(self.index)

    def set_fav(self, rid: str, fav: bool) -> bool:
        with self.lock:
            items = self._read()
            hit = False
            for r in items:
                if r.get("id") == rid:
                    r["fav"] = bool(fav)
                    hit = True
            if hit:
                self._write(items)
            return hit

    def add(self, png: bytes, rec: dict) -> dict:
        now = datetime.now()
        rid = now.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        rel = f"{now:%Y-%m-%d}/{rid}.png"
        path = self.cfg.output_dir / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(png)
        rec = dict(rec, id=rid, file=rel, created=int(now.timestamp()))
        with self.lock, self.index.open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        self._todo.put(path)
        return rec

    def delete(self, ids: list[str]) -> int:
        """画像と履歴をまとめて消す。消した枚数を返す"""
        want = set(ids)
        with self.lock:
            items = self._read()
            keep = [r for r in items if r.get("id") not in want]
            for r in items:
                if r.get("id") in want:
                    for p in (self.cfg.output_dir / r["file"], self.thumbs / f"{r['id']}.jpg", self.thumbs / f"{r['id']}.v.jpg"):
                        try:
                            p.unlink()
                        except FileNotFoundError:
                            pass
            if len(keep) != len(items):
                self._write(keep)
            return len(items) - len(keep)

    def resolve(self, rel: str) -> Path | None:
        root = self.cfg.output_dir.resolve()
        p = (root / rel).resolve()
        if root not in p.parents or not p.is_file():
            return None
        return p

    def thumb(self, path: Path, size: str = "thumb") -> Path | None:
        if Image is None:
            return None
        px, ext, quality = self.SIZES[size]
        t = self.thumbs / (path.stem + ext)
        if t.exists() and t.stat().st_mtime >= path.stat().st_mtime:
            return t
        try:
            with Image.open(path) as im:
                im = im.convert("RGB")
                if max(im.size) > px:
                    im.thumbnail((px, px))
                tmp = t.with_name(t.name + ".tmp")
                im.save(tmp, "JPEG", quality=quality, optimize=True)
                tmp.replace(t)
            return t
        except Exception:
            log.exception("縮小版を作れませんでした")
            return None

    def _thumb_worker(self):
        """生成した画像の縮小版を、ギャラリーで開く前に作っておく"""
        while True:
            p = self._todo.get()
            for size in self.SIZES:
                if p.exists():
                    self.thumb(p, size)

    def _backfill(self):
        """起動時に、新しい画像から順に、まだ無い一覧用の縮小版を作る"""
        if Image is None:
            return
        time.sleep(3)
        try:
            with self.lock:
                recs = self._read()
        except Exception:  # noqa: BLE001
            return
        for r in reversed(recs[-3000:]):
            p = self.cfg.output_dir / r.get("file", "")
            if r.get("id") and not (self.thumbs / f"{r['id']}.jpg").exists() and p.is_file():
                self.thumb(p, "thumb")


# ─────────────────────────── 生成ジョブ ───────────────────────────

WILD = re.compile(r"\{([^{}]*\|[^{}]*)\}")


def expand_wild(s: str, rng: random.Random) -> str:
    """{a|b|c} を、どれか1つにする（ランダム枠）"""
    return WILD.sub(lambda m: rng.choice([x.strip() for x in m.group(1).split("|")]), s or "")


class Jobs:
    """Forge は1件ずつしか生成できないので、ここで順番に処理する。"""

    FINISHED = ("done", "error", "interrupted")

    def __init__(self, forge: Forge, history: History):
        self.forge = forge
        self.history = history
        self.ipa: "Ipa | None" = None
        self.q: queue.Queue[str] = queue.Queue()
        self.jobs: dict[str, dict] = {}
        self.order: list[str] = []
        self.lock = threading.Lock()
        self._progress_cache = (0.0, None)
        self._preview_cache: tuple[str, str] = ("", "")
        threading.Thread(target=self._worker, daemon=True).start()

    def submit(self, params: dict) -> str:
        if params.get("ref_image") and self.ipa:
            # 参照画像は先に保存しておき、以降はファイル名で扱う
            params["ref_file"] = self.ipa.save_ref(str(params.pop("ref_image")))
        jid = uuid.uuid4().hex[:12]
        count = max(1, min(16, int(params.get("batch_size", 1))))
        with self.lock:
            self.jobs[jid] = {"id": jid, "state": "queued", "params": params, "results": [], "error": None,
                              "created": time.time(), "count": count, "sub": None}
            self.order.append(jid)
            self._gc()
        self.q.put(jid)
        return jid

    def _gc(self):
        cutoff = time.time() - 3600
        for jid in list(self.order):
            j = self.jobs[jid]
            if j["state"] in self.FINISHED and j["created"] < cutoff:
                self.order.remove(jid)
                del self.jobs[jid]

    def _summary(self, j: dict) -> dict:
        p = j["params"]
        out = {k: j[k] for k in ("id", "state", "results", "error", "count", "created")}
        out["prompt"] = (p.get("prompt") or "")[:160]
        out["i2i"] = bool(p.get("init_file"))
        out["ref"] = bool(p.get("ref_file"))
        out["width"], out["height"] = p.get("width"), p.get("height")  # 生成中の枠の縦横比に使う
        if j["state"] == "queued":
            out["queue_pos"] = sum(1 for o in self.order if self.jobs[o]["state"] in ("queued", "running")
                                   and self.order.index(o) < self.order.index(j["id"]))
        return out

    def get(self, jid: str) -> dict | None:
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return None
            out = self._summary(j)
            sub = j.get("sub")
        if out["state"] == "running":
            out.update(self._progress(sub))
        return out

    def busy(self) -> int:
        """まだ終わっていない生成（生成中と順番待ち）の数"""
        with self.lock:
            return sum(1 for j in self.jobs.values() if j["state"] not in self.FINISHED)

    def list(self) -> list[dict]:
        """待っている・生成中のジョブと、10分以内に終わったジョブ"""
        cutoff = time.time() - 600
        with self.lock:
            items = [self._summary(self.jobs[o]) for o in self.order
                     if self.jobs[o]["state"] not in self.FINISHED or self.jobs[o].get("ended", 0) > cutoff]
            running = next((self.jobs[o] for o in self.order if self.jobs[o]["state"] == "running"), None)
            sub = running.get("sub") if running else None
        for it in items:
            if it["state"] == "running":
                it.update(self._progress(sub))
        return items

    def _preview(self, b64: str) -> tuple[str, str]:
        """途中経過の絵の印と中身。Forge の設定によっては原寸の PNG で来るので、大きいものは縮めて JPEG にする"""
        pid = hashlib.md5(b64.encode()).hexdigest()[:12]
        if pid == self._preview_cache[0]:
            return self._preview_cache
        url = "data:image/png;base64," + b64
        if Image is not None and len(b64) > 60_000:
            try:
                with Image.open(io.BytesIO(base64.b64decode(b64))) as im:
                    im = im.convert("RGB")
                    im.thumbnail((640, 640))
                    buf = io.BytesIO()
                    im.save(buf, "JPEG", quality=75)
                url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
            except Exception:  # noqa: BLE001
                log.warning("途中経過の絵を縮められませんでした")
        self._preview_cache = (pid, url)
        return self._preview_cache

    def _progress(self, sub=None) -> dict:
        t, v = self._progress_cache
        if v is None or time.time() - t >= 0.6:
            try:
                p = self.forge.call("/sdapi/v1/progress?skip_current_image=false", timeout=5) or {}
            except ForgeError:
                return {"progress": 0}
            st = p.get("state") or {}
            v = {"progress": p.get("progress") or 0, "eta": p.get("eta_relative") or 0, "_st": st}
            if p.get("current_image"):
                v["preview_id"], v["preview"] = self._preview(p["current_image"])
            self._progress_cache = (time.time(), v)
        v = dict(v)
        st = v.pop("_st", {})
        if st.get("sampling_steps"):
            v["step_text"] = f"{st.get('sampling_step', 0)}/{st['sampling_steps']} ステップ"
            if sub:
                i, n = sub
                v["step_text"] += f"・{i + 1}/{n} 枚目"
                v["progress"] = (i + (v.get("progress") or 0)) / n
            elif (st.get("job_count") or 0) > 1:
                v["step_text"] += f"・{(st.get('job_no') or 0) + 1}/{st['job_count']} 枚目"
        return v

    def cancel(self, jid: str) -> bool:
        """待っているジョブは取り消し、生成中なら中断する"""
        with self.lock:
            j = self.jobs.get(jid)
            if not j or j["state"] in self.FINISHED:
                return False
            if j["state"] == "queued":
                j["state"] = "interrupted"
                j["ended"] = time.time()
                return True
            j["interrupt"] = True
        self.forge.call("/sdapi/v1/interrupt", {}, timeout=10)
        return True

    def interrupt(self, all_jobs: bool = False):
        with self.lock:
            for j in self.jobs.values():
                if j["state"] == "queued" and all_jobs:
                    j["state"] = "interrupted"
                    j["ended"] = time.time()
                if j["state"] == "running":
                    j["interrupt"] = True
        self.forge.call("/sdapi/v1/interrupt", {}, timeout=10)

    def _worker(self):
        while True:
            jid = self.q.get()
            with self.lock:
                j = self.jobs.get(jid)
                if not j or j["state"] != "queued":
                    continue
                j["state"] = "running"
            try:
                self._run(j)
                with self.lock:
                    j["state"] = "interrupted" if j.get("interrupt") else "done"
            except Exception as e:  # noqa: BLE001
                log.exception("生成に失敗しました")
                with self.lock:
                    j["state"] = "error"
                    j["error"] = str(e)
            with self.lock:
                j["ended"] = time.time()
                j["sub"] = None

    def _payload(self, p: dict) -> tuple[str, dict]:
        """Forge に送る内容。画像からの再生成なら img2img、そうでなければ txt2img"""
        payload = {
            "prompt": p.get("prompt", ""),
            "negative_prompt": p.get("negative_prompt", ""),
            "width": int(p.get("width", 512)),
            "height": int(p.get("height", 768)),
            "steps": int(p.get("steps", 25)),
            "cfg_scale": float(p.get("cfg_scale", 7)),
            "sampler_name": p.get("sampler_name") or "Euler a",
            "seed": int(p.get("seed", -1)),
            "batch_size": 1,
            "n_iter": 1,
            "send_images": True,
            "save_images": False,
        }
        if p.get("scheduler"):
            payload["scheduler"] = p["scheduler"]
        ad = [m for m in (p.get("ad_models") or []) if isinstance(m, str) and m]
        scripts = {}
        if ad:
            scripts["ADetailer"] = {"args": [True, False] + [{"ad_model": m} for m in ad]}
        if p.get("ref_file") and self.ipa:
            ref = self.history.resolve(str(p["ref_file"]))
            if not ref:
                raise ValueError("画風の参照画像が見つかりません（削除された可能性があります）")
            scripts["ControlNet"] = {"args": [self.ipa.unit(ref, float(p.get("ref_weight", 0.6)))]}
        if scripts:
            payload["alwayson_scripts"] = scripts
        if p.get("init_file"):
            src = self.history.resolve(str(p["init_file"]))
            if not src:
                raise ValueError("元の画像が見つかりません（削除された可能性があります）")
            payload["init_images"] = [base64.b64encode(src.read_bytes()).decode("ascii")]
            payload["denoising_strength"] = max(0.05, min(1.0, float(p.get("denoise", 0.5))))
            return "/sdapi/v1/img2img", payload
        if p.get("hr"):
            payload.update({
                "enable_hr": True,
                "hr_scale": max(1.0, min(4.0, float(p.get("hr_scale", 1.5)))),
                "hr_upscaler": p.get("hr_upscaler") or "Latent",
                "denoising_strength": max(0.0, min(1.0, float(p.get("hr_denoise", 0.4)))),
                "hr_second_pass_steps": max(0, int(p.get("hr_steps", 0))),
                "hr_additional_modules": ["Use same choices"],
            })
        return "/sdapi/v1/txt2img", payload

    def _run(self, j: dict):
        p = j["params"]
        model = p.get("model") or ""
        if model:
            cur = (self.forge.call("/sdapi/v1/options", timeout=10) or {}).get("sd_model_checkpoint")
            if cur != model:
                self.forge.call("/sdapi/v1/options", {"sd_model_checkpoint": model}, timeout=600)
        path, base = self._payload(p)
        count = j["count"]
        wild = bool(WILD.search(base["prompt"]) or WILD.search(base["negative_prompt"]))
        rng = random.Random()
        # ランダム枠があるときは1枚ずつ選び直す。無ければまとめて生成する
        rounds = count if wild else 1
        for i in range(rounds):
            if j.get("interrupt"):
                break
            payload = dict(base)
            if wild:
                payload["prompt"] = expand_wild(base["prompt"], rng)
                payload["negative_prompt"] = expand_wild(base["negative_prompt"], rng)
                if base["seed"] >= 0:
                    payload["seed"] = base["seed"] + i
                with self.lock:
                    j["sub"] = (i, count)
            else:
                payload["n_iter"] = count
            res = self.forge.call(path, payload, timeout=3600) or {}
            try:
                info = json.loads(res.get("info") or "{}")
            except json.JSONDecodeError:
                info = {}
            seeds = info.get("all_seeds") or []
            images = res.get("images") or []
            n = 1 if wild else count
            for k, b64 in enumerate(images[:n]):
                png = base64.b64decode(b64.split(",", 1)[-1])
                w, h = payload["width"], payload["height"]
                if payload.get("enable_hr"):
                    w, h = round(w * payload["hr_scale"] / 8) * 8, round(h * payload["hr_scale"] / 8) * 8
                rec = {
                    "prompt": payload["prompt"], "negative_prompt": payload["negative_prompt"],
                    "width": w, "height": h, "steps": payload["steps"],
                    "cfg_scale": payload["cfg_scale"], "sampler_name": payload["sampler_name"],
                    "scheduler": payload.get("scheduler", ""), "model": model or info.get("sd_model_name") or "",
                    "seed": seeds[k] if k < len(seeds) else info.get("seed"),
                    "items": p.get("items"),
                }
                if payload.get("enable_hr"):
                    rec["hr"] = {"scale": payload["hr_scale"], "upscaler": payload["hr_upscaler"], "denoise": payload["denoising_strength"],
                                 "base": [payload["width"], payload["height"]]}
                if p.get("ad_models"):
                    rec["ad"] = p["ad_models"]
                if p.get("ref_file"):
                    rec["ref"] = {"file": p["ref_file"], "weight": float(p.get("ref_weight", 0.6))}
                if p.get("init_file"):
                    rec["i2i"] = {"from": p["init_file"], "denoise": payload["denoising_strength"]}
                if wild:
                    rec["template"] = base["prompt"]
                r = self.history.add(png, rec)
                with self.lock:
                    j["results"].append(r)


# ─────────────────────────── 画風の参照（IP-Adapter） ───────────────────────────

HF = "https://huggingface.co/"
# Forge の ControlNet（組み込み）で使う IP-Adapter。ファイルは Forge の models/ControlNet に、
# 画像を読むためのエンコーダは models/ControlNetPreprocessor に置く（Forge が探す場所と名前に合わせる）
IPA_ENCODERS = {
    "CLIP-ViT-bigG (IPAdapter)": {"file": "CLIP-ViT-bigG.safetensors", "size": 3689912664,
                                  "sha256": "657723e09f46a7c3957df651601029f66b1748afb12b419816330f16ed45d64d",
                                  "url": HF + "h94/IP-Adapter/resolve/main/sdxl_models/image_encoder/model.safetensors"},
    "CLIP-ViT-H (IPAdapter)": {"file": "CLIP-ViT-H-14.safetensors", "size": 2528373448,
                               "sha256": "6ca9667da1ca9e0b0f75e46bb030f7e011f44f86cbfb8d5a36590fcd7507b030",
                               "url": HF + "h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors"},
}
IPA_PRESETS = [
    {"id": "noob", "label": "NoobAI 用（Illustrious・NoobAI 系のアニメ絵向け）",
     "file": "ip-adapter_noob-mark1.safetensors", "size": 1405172056,
     "sha256": "5cdb6a00be1b12579745b5bed0c7b83f0869073d8a864fa8cd50a9356601919a",
     "url": HF + "subby2006/noob-ipa/resolve/main/noobIPAMARK1_mark1.safetensors",
     "module": "CLIP-ViT-bigG (IPAdapter)"},
    {"id": "plus", "label": "SDXL 標準（Plus・写実寄りのモデル向け）",
     "file": "ip-adapter-plus_sdxl_vit-h.safetensors", "size": 847517512,
     "sha256": "3f5062b8400c94b7159665b21ba5c62acdcd7682262743d7f2aefedef00e6581",
     "url": HF + "h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors",
     "module": "CLIP-ViT-H (IPAdapter)"},
]
IPA_NAME = re.compile(r"ip[-_ ]?adapter|(?<![a-z])ipa(?![a-z])", re.I)


def ipa_module_for(name: str) -> str:
    """モデル名から、組み合わせるエンコーダを決める（vit-h と書かれたもの以外の SDXL 用は bigG）"""
    n = name.lower()
    for p in IPA_PRESETS:
        if Path(p["file"]).stem.lower() in n:
            return p["module"]
    if "noob" in n:
        return "CLIP-ViT-bigG (IPAdapter)"
    if "vit-h" in n or "vit_h" in n or "sd15" in n or "sd_15" in n:
        return "CLIP-ViT-H (IPAdapter)"
    return "CLIP-ViT-bigG (IPAdapter)"


class Ipa:
    def __init__(self, cfg: Config, forge: Forge):
        self.cfg = cfg
        self.forge = forge
        self.dl = {"running": False, "id": None, "progress": 0.0, "stage": "", "error": None, "done": None}

    # ── Forge の場所 ──
    def forge_is_local(self) -> bool:
        host = (urllib.parse.urlsplit(self.forge.url).hostname or "").lower()
        return host in ("127.0.0.1", "localhost", "::1", "0.0.0.0") or host in local_addresses()

    def models_dir(self) -> Path | None:
        """Forge の models フォルダ。設定に無ければ、LoRA とモデルの置き場所からたどる"""
        if self.cfg.data.get("forge_models_dir"):
            p = Path(self.cfg.data["forge_models_dir"]).expanduser()
            return p if p.is_dir() else None
        if not self.forge_is_local():
            return None
        paths = []
        try:
            paths += [m.get("filename") for m in self.forge.models_raw()]
        except ForgeError:
            pass
        try:
            paths += [l.get("path") for l in self.forge.loras_raw()]
        except ForgeError:
            pass
        for s in paths:
            if not s:
                continue
            for d in Path(s).parents:
                if d.name.lower() == "models" and (d / "ControlNet").is_dir():
                    return d
        return None

    # ── 状態 ──
    def _forge_lists(self) -> tuple[list, list] | None:
        try:
            models = (self.forge.call("/controlnet/model_list", timeout=10) or {}).get("model_list") or []
            modules = (self.forge.call("/controlnet/module_list", timeout=10) or {}).get("module_list") or []
            return models, modules
        except ForgeError:
            return None

    def lists(self, fresh=False):
        if fresh:
            self.forge._cache.pop("ipa_lists", None)
        return self.forge.cached("ipa_lists", self._forge_lists, ttl=30)

    def choose(self, fresh=False) -> tuple[str, str] | None:
        """Forge に入っている IP-Adapter から、使うものを選ぶ（NoobAI 用 → SDXL 用 → その他）"""
        got = self.lists(fresh)
        if not got:
            return None
        models, modules = got
        cands = [m for m in models if m != "None" and IPA_NAME.search(m)]
        if not cands:
            return None

        def rank(m):
            n = m.lower()
            return (0 if "noob" in n else 1 if "sdxl" in n else 2 if "sd15" not in n else 3, n)
        for m in sorted(cands, key=rank):
            mod = ipa_module_for(m)
            if not modules or mod in modules:
                return mod, m
        return None

    def status(self) -> dict:
        got = self.lists(fresh=not self.dl["running"])
        d = self.models_dir()
        presets = []
        names = [m.lower() for m in (got[0] if got else [])]
        for p in IPA_PRESETS:
            stem = Path(p["file"]).stem.lower()
            enc = IPA_ENCODERS[p["module"]]
            on_disk = bool(d and (d / "ControlNet" / p["file"]).is_file())
            enc_disk = bool(d and (d / "ControlNetPreprocessor" / enc["file"]).is_file())
            need = (0 if on_disk else p["size"]) + (0 if enc_disk else enc["size"])
            presets.append({"id": p["id"], "label": p["label"], "in_forge": any(stem in n for n in names),
                            "on_disk": on_disk, "download_mb": round(need / 1e6)})
        ch = self.choose()
        restart = (not ch) and any(p["on_disk"] for p in presets)
        reason = ""
        if not got:
            reason = "Forge の ControlNet が見つかりません（Forge を起動してください）"
        elif not d:
            reason = ("Forge が別の PC で動いているため、このアプリからは入れられません" if not self.forge_is_local()
                      else "Forge の models フォルダが見つかりません")
        return {"controlnet": bool(got), "ready": bool(ch), "model": ch[1] if ch else None, "module": ch[0] if ch else None,
                "presets": presets, "can_install": bool(got and d), "reason": reason, "restart_needed": restart,
                "dir": str(d) if d else None, "download": dict(self.dl)}

    # ── 導入 ──
    def install(self, pid: str) -> dict:
        p = next((x for x in IPA_PRESETS if x["id"] == pid), None)
        if not p:
            raise ValueError("対応していないモデルです")
        if self.dl["running"]:
            return self.status()
        d = self.models_dir()
        if not d:
            raise ValueError("Forge の models フォルダが見つからないため、入れられません")
        enc = IPA_ENCODERS[p["module"]]
        todo = [(p["url"], d / "ControlNet" / p["file"], p["size"], p["sha256"], "IP-Adapter 本体"),
                (enc["url"], d / "ControlNetPreprocessor" / enc["file"], enc["size"], enc["sha256"], "画像を読むエンコーダ")]
        todo = [t for t in todo if not t[1].is_file()]
        self.dl = {"running": True, "id": pid, "progress": 0.0, "stage": "", "error": None, "done": None}
        threading.Thread(target=self._download, args=(todo,), daemon=True).start()
        return self.status()

    def _download(self, todo: list):
        total = sum(t[2] for t in todo) or 1
        base = 0
        try:
            for url, dest, size, sha, stage in todo:
                self.dl["stage"] = stage
                dest.parent.mkdir(parents=True, exist_ok=True)
                part = dest.with_name(dest.name + ".part")
                h = hashlib.sha256()
                req = urllib.request.Request(url, headers={"User-Agent": f"{APP_NAME}/{VERSION}"})
                with urllib.request.urlopen(req, timeout=60) as r, part.open("wb") as f:
                    got = 0
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        f.write(chunk)
                        h.update(chunk)
                        got += len(chunk)
                        self.dl["progress"] = min(0.999, (base + got) / total)
                if h.hexdigest() != sha:
                    part.unlink(missing_ok=True)
                    raise ValueError(f"ダウンロードした{stage}が公開元のものと一致しません（破損しているか、差し替えられています）")
                part.replace(dest)
                base += size
            self.forge._cache.pop("ipa_lists", None)
            self.dl = {"running": False, "id": self.dl["id"], "progress": 1.0, "stage": "", "error": None, "done": time.time()}
        except Exception as e:  # noqa: BLE001
            log.exception("IP-Adapter をダウンロードできませんでした")
            self.dl = {"running": False, "id": self.dl["id"], "progress": 0.0, "stage": "", "error": f"ダウンロードできませんでした: {e}", "done": None}

    # ── 生成 ──
    def save_ref(self, data_url: str) -> str:
        """参照画像を保存して、出力フォルダからの相対パスを返す（同じ画像は同じ名前）"""
        raw = base64.b64decode(data_url.split(",", 1)[-1])
        if len(raw) > 40_000_000:
            raise ValueError("参照画像が大きすぎます")
        name = hashlib.sha1(raw).hexdigest()[:16]
        d = self.cfg.output_dir / "refs"
        d.mkdir(parents=True, exist_ok=True)
        if Image is not None:
            out = d / (name + ".jpg")
            if not out.exists():
                with Image.open(io.BytesIO(raw)) as im:
                    im = im.convert("RGB")
                    im.thumbnail((1024, 1024))
                    im.save(out, "JPEG", quality=92)
        else:
            out = d / (name + (".png" if raw[:4] == b"\x89PNG" else ".jpg"))
            if not out.exists():
                out.write_bytes(raw)
        return "refs/" + out.name

    def unit(self, src: Path, weight: float) -> dict:
        ch = self.choose(fresh=True)
        if not ch:
            st = self.status()
            if st["restart_needed"]:
                raise ValueError("IP-Adapter は入っていますが、Forge がまだ読み込んでいません。Forge を再起動してください")
            raise ValueError("Forge に IP-Adapter が入っていません（プロンプトの先頭の「画風」を押すと入れられます）")
        module, model = ch
        return {"enabled": True, "module": module, "model": model, "weight": max(0.0, min(1.5, weight)),
                "image": base64.b64encode(src.read_bytes()).decode("ascii"),
                "resize_mode": "Crop and Resize", "control_mode": "Balanced",
                "guidance_start": 0.0, "guidance_end": 1.0, "pixel_perfect": False, "processor_res": 512}


# ─────────────────────────── タグ辞書の配信 ───────────────────────────

DICT_URL = "https://github.com/sirokuma2004-lgtm/Stable-Diffusion/releases/latest/download/{name}.json"
DICT_NAMES = ("dict",)


class Dicts:
    """タグ辞書（dict.json）を配る。

    アプリに同梱した辞書に加えて、GitHub の最新リリースから新しい辞書を取り込める。
    取り込んだ辞書は、同梱の辞書が変わる（アプリを入れ替える）まで優先する。
    """

    def __init__(self):
        self.dir = data_dir() / "dict"
        self.dir.mkdir(exist_ok=True)
        self.lock = threading.Lock()
        self.last_check = 0.0

    @staticmethod
    def _hash(b: bytes) -> str:
        return hashlib.sha1(b).hexdigest()[:12]

    def _meta(self) -> dict:
        try:
            return json.loads((self.dir / "meta.json").read_text("utf-8"))
        except Exception:
            return {}

    def bundled(self, name: str) -> Path:
        return web_dir() / "data" / f"{name}.json"

    def path(self, name: str) -> Path | None:
        """いま使う辞書のファイル"""
        b = self.bundled(name)
        d = self.dir / f"{name}.json"
        m = self._meta().get(name) or {}
        if d.exists() and b.exists() and m.get("bundled") == self._hash(b.read_bytes()):
            return d
        if d.exists() and not b.exists():
            return d
        return b if b.exists() else None

    def version(self, name: str) -> str:
        p = self.path(name)
        return self._hash(p.read_bytes()) if p else ""

    def serve(self, h, name: str, have: str):
        if name not in DICT_NAMES:
            return h.error(404, "見つかりません")
        p = self.path(name)
        if not p:
            return h.error(404, "辞書がありません")
        raw = p.read_bytes()
        v = self._hash(raw)
        body = json.dumps({"v": v, "same": True}).encode() if have == v else b'{"v":"' + v.encode() + b'","data":' + raw + b"}"
        h.send_body(body, "application/json; charset=utf-8", "no-cache")

    def update(self) -> dict:
        """GitHub の最新リリースから辞書を取り込む"""
        with self.lock:
            self.last_check = time.time()
            meta = self._meta()
            changed = []
            for name in DICT_NAMES:
                try:
                    req = urllib.request.Request(DICT_URL.format(name=name), headers={"User-Agent": f"{APP_NAME}/{VERSION}"})
                    with urllib.request.urlopen(req, timeout=60) as r:
                        raw = r.read()
                    json.loads(raw.decode("utf-8"))
                except Exception as e:  # noqa: BLE001
                    log.warning("辞書 %s を取得できませんでした: %s", name, e)
                    if name == "dict":
                        return {"ok": False, "error": "辞書を取得できませんでした（インターネット接続を確認してください）"}
                    continue
                before = self.version(name)
                (self.dir / f"{name}.json").write_bytes(raw)
                b = self.bundled(name)
                meta[name] = {"bundled": self._hash(b.read_bytes()) if b.exists() else "", "at": int(time.time())}
                (self.dir / "meta.json").write_text(json.dumps(meta), "utf-8")
                if self.version(name) != before:
                    changed.append(name)
            return {"ok": True, "changed": changed, "version": self.version("dict")}

    def auto_update(self):
        """起動時に1日1回、裏で新しい辞書を確認する"""
        at = (self._meta().get("dict") or {}).get("at", 0)
        if time.time() - at > 86400:
            threading.Thread(target=self.update, daemon=True).start()


# ─────────────────────────── Civitai ───────────────────────────

CIVITAI_HOSTS = ("civitai.com", "civitai.red")


class Civitai:
    """Civitai の公開 API で LoRA を探す。civitai.com がだめなら civitai.red に聞く"""

    def __init__(self):
        self.cache: dict[str, tuple[float, object]] = {}

    def _get(self, path: str):
        hit = self.cache.get(path)
        if hit and time.time() - hit[0] < 600:
            return hit[1]
        err = None
        for host in CIVITAI_HOSTS:
            try:
                req = urllib.request.Request(f"https://{host}{path}", headers={"User-Agent": f"{APP_NAME}/{VERSION}", "Accept": "application/json"})
                with urllib.request.urlopen(req, timeout=25) as r:
                    v = json.loads(r.read().decode("utf-8"))
                self.cache[path] = (time.time(), v)
                return v
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return None
                err = e
            except Exception as e:  # noqa: BLE001
                err = e
        raise RuntimeError(f"Civitai に接続できませんでした（{err}）")

    @staticmethod
    def _thumb(images: list) -> tuple[str, int]:
        imgs = [i for i in images or [] if i.get("type", "image") == "image" and i.get("url")]
        if not imgs:
            return "", 0
        i = min(imgs, key=lambda x: x.get("nsfwLevel") or 0)
        return re.sub(r"/original=true/|/width=\d+/", "/width=360/", i["url"]), int(i.get("nsfwLevel") or 0)

    def _item(self, m: dict, v: dict, via: str) -> dict:
        thumb, lvl = self._thumb(v.get("images"))
        return {
            "id": m.get("id") or v.get("modelId"), "name": m.get("name") or "", "version": v.get("name") or "",
            "version_id": v.get("id"), "base": v.get("baseModel") or "", "words": (v.get("trainedWords") or [])[:16],
            "nsfw": bool(m.get("nsfw")) or (m.get("nsfwLevel") or 0) >= 4, "thumb": thumb, "thumb_nsfw": lvl >= 4,
            "downloads": ((m.get("stats") or {}).get("downloadCount")) or ((v.get("stats") or {}).get("downloadCount")) or 0,
            "creator": ((m.get("creator") or {}).get("username")) or "", "via": via,
        }

    def search(self, queries: list[str], hashes: list[dict]) -> dict:
        items, seen, errors = [], set(), []
        # 画像の生成情報に書かれた LoRA は、ハッシュで正確に特定できる
        for h in hashes[:10]:
            hv = re.sub(r"[^0-9A-Fa-f]", "", str(h.get("hash") or ""))
            if not hv:
                continue
            try:
                v = self._get(f"/api/v1/model-versions/by-hash/{hv}")
            except RuntimeError as e:
                errors.append(str(e))
                continue
            if not v:
                continue
            m = dict(v.get("model") or {}, id=v.get("modelId"))
            it = self._item(m, v, f"生成情報の LoRA（{h.get('name') or hv}）")
            it["exact"] = True
            if it["id"] not in seen:
                seen.add(it["id"])
                items.append(it)
        for q in [q.strip() for q in queries if q and q.strip()][:6]:
            path = "/api/v1/models?" + urllib.parse.urlencode({"query": q, "types": "LORA", "limit": 12, "nsfw": "true"})
            try:
                d = self._get(path) or {}
            except RuntimeError as e:
                errors.append(str(e))
                continue
            for m in d.get("items") or []:
                if m.get("id") in seen or not m.get("modelVersions"):
                    continue
                seen.add(m["id"])
                items.append(self._item(m, m["modelVersions"][0], q))
        if not items and errors:
            raise RuntimeError(errors[0])
        return {"items": items}



# ─────────────────────────── Danbooru ───────────────────────────

# 未成年に関わるタグは見つけても返さない（辞書と同じ基準）
MINOR_TAG = re.compile(r"(^|[_ -])(loli|lolicon|shota|shotacon|child|children|toddler|infant|baby|kindergarten|kindergartener|"
                       r"elementary|grade_school|underage|cub|randoseru|aged_down|age_difference|oppai_loli|young)([_ -]|$)")
JA_CHARS = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
KANA = re.compile(r"[\u3040-\u30ff]")
DAN_CATS = {0: "other", 1: "style", 3: "series", 4: "character"}


def compact(s: str) -> str:
    """英数字だけにする（空白・記号の有無を気にせず比べるため）"""
    return re.sub(r"[^0-9a-z]", "", s.lower())


class Danbooru:
    """辞書に無いタグ（キャラ・作品・絵師など）を Danbooru で探す。日本語でも探せる"""

    API = "https://danbooru.donmai.us"

    def __init__(self):
        self.cache: dict[str, tuple[float, object]] = {}

    def _get(self, path: str, params: dict):
        url = self.API + path + "?" + urllib.parse.urlencode(params)
        hit = self.cache.get(url)
        if hit and time.time() - hit[0] < 600:
            return hit[1]
        req = urllib.request.Request(url, headers={"User-Agent": f"{APP_NAME}/{VERSION}", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                v = json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            raise RuntimeError(f"Danbooru に接続できませんでした（{e}）") from e
        self.cache[url] = (time.time(), v)
        return v

    @staticmethod
    def _ja(names: list, proper: bool) -> str:
        """Wiki の別名から日本語の名前を1つ選ぶ。かなを含むものを優先し、
        漢字だけの名前（中国語の訳と区別しにくい）はキャラ・作品・絵師のときだけ使う"""
        names = [str(n) for n in names or []]
        return next((n for n in names if KANA.search(n)), "") or (next((n for n in names if JA_CHARS.search(n)), "") if proper else "")

    def search(self, q: str) -> dict:
        q = q.strip()
        if not q:
            return {"items": []}
        tags: dict[str, dict] = {}
        tier: dict[str, int] = {}   # 0 完全一致、1 前方一致、2 語の頭、3 部分一致
        if JA_CHARS.search(q):
            # 日本語：Wiki の別名（other_names）から探す
            titles: list[str] = []
            for n, pat in enumerate((q, f"{q}*", f"*{q}*")):
                for w in self._get("/wiki_pages.json", {"search[other_names_match]": pat, "limit": 60, "only": "title"}) or []:
                    t = w.get("title")
                    if t and t not in tier:
                        tier[t] = (0, 1, 3)[n]
                        titles.append(t)
            for i in range(0, len(titles[:120]), 60):
                for t in self._get("/tags.json", {"search[name_comma]": ",".join(titles[i:i + 60]), "limit": 60}) or []:
                    tags[t["name"]] = t
        else:
            key = re.sub(r"\s+", "_", q.lower())
            for pat in (f"{key}*", f"*{key}*"):
                for t in self._get("/tags.json", {"search[name_or_alias_matches]": pat, "search[hide_empty]": "true",
                                                  "search[order]": "count", "limit": 60}) or []:
                    tags[t["name"]] = t
            # 空白なしで打っても見つかるように（hutao → hu_tao_(genshin_impact)）。記号を除いた名前で比べる
            ck = compact(key)
            if "_" not in key and 3 <= len(ck) <= 24:
                for t in self._get("/tags.json", {"search[name_matches]": "*".join(ck) + "*", "search[hide_empty]": "true",
                                                  "search[order]": "count", "limit": 100}) or []:
                    if ck in compact(t["name"]):
                        tags.setdefault(t["name"], t)
            for name in tags:
                base = name.split("_(")[0]
                tier[name] = (0 if name == key or base == key or compact(base) == ck else
                              1 if name.startswith(key) or compact(name).startswith(ck) else
                              2 if re.search(r"[_(]" + re.escape(key), name) else 3)
        found = [t for t in tags.values() if t.get("category") in DAN_CATS and (t.get("post_count") or 0) > 0
                 and not t.get("is_deprecated") and not MINOR_TAG.search(t["name"])]
        found.sort(key=lambda t: (tier.get(t["name"], 3), -(t.get("post_count") or 0)))
        found = found[:40]
        ja: dict[str, str] = {}
        if found:
            proper = {t["name"]: t["category"] != 0 for t in found}
            for w in self._get("/wiki_pages.json", {"search[title_comma]": ",".join(t["name"] for t in found),
                                                    "limit": 60, "only": "title,other_names"}) or []:
                ja[w.get("title")] = self._ja(w.get("other_names"), proper.get(w.get("title"), False))
        return {"items": [{"t": t["name"].replace("_", " "), "count": t.get("post_count") or 0,
                           "cat": DAN_CATS[t["category"]], "ja": ja.get(t["name"], "")} for t in found]}

    def lookup(self, tags: list) -> dict:
        """登録したいタグをまとめて調べ、種別・日本語名・キャラの作品を返す。見つからないタグは結果に入れない"""
        want: dict[str, str] = {}
        for t in tags[:60]:
            name = re.sub(r"\s+", "_", str(t).strip().lower())
            if name and "," not in name and len(name) <= 120 and not MINOR_TAG.search(name):
                want[name] = str(t)
        if not want:
            return {"items": []}
        # キャラ名の括弧書き「名前_(作品)」は、作品のタグとしても一緒に調べる
        quals = {n: m.group(1) for n in want if (m := re.search(r"_\(([^()]+)\)$", n))}
        info: dict[str, dict] = {}
        self._tags(list(dict.fromkeys([*want, *quals.values()])), info)
        series: dict[str, str] = {}
        for n in want:
            if (info.get(n) or {}).get("category") != 4:
                continue
            q = quals.get(n, "")
            if (info.get(q) or {}).get("category") == 3:
                series[n] = q
            elif len(series) < 12:
                try:
                    rel = (self._get("/related_tag.json", {"query": n, "category": "copyright", "limit": 3}) or {}).get("related_tags") or []
                except RuntimeError:
                    rel = []
                best = max(rel, key=lambda x: x.get("frequency") or 0, default=None)
                if best and (best.get("frequency") or 0) >= 0.3:
                    series[n] = best["tag"]["name"]
        names = [n for n in dict.fromkeys([*want, *series.values()]) if n in info or n in series.values()]
        proper = {n for n in names if n in series.values() or (info.get(n) or {}).get("category") in (1, 3, 4)}
        ja: dict[str, str] = {}
        for i in range(0, len(names), 60):
            for w in self._get("/wiki_pages.json", {"search[title_comma]": ",".join(names[i:i + 60]), "limit": 60, "only": "title,other_names"}) or []:
                ja[w.get("title")] = self._ja(w.get("other_names"), w.get("title") in proper)
        out = []
        for n, t in want.items():
            if n not in info or info[n].get("category") not in DAN_CATS:
                continue
            label, sr = ja.get(n, ""), series.get(n, "")
            if sr:
                label = re.sub(r"\s*[(（][^()（）]*[)）]$", "", label) or label  # 猫猫(薬屋のひとりごと) → 猫猫
            out.append({"t": t, "cat": DAN_CATS[info[n]["category"]], "count": info[n].get("post_count") or 0, "ja": label,
                        "series": sr.replace("_", " "), "series_ja": ja.get(sr, "") if sr else ""})
        return {"items": out}

    def _tags(self, names: list, info: dict) -> None:
        for i in range(0, len(names), 60):
            for t in self._get("/tags.json", {"search[name_comma]": ",".join(names[i:i + 60]), "limit": 60}) or []:
                if (t.get("post_count") or 0) > 0 and not t.get("is_deprecated"):
                    info[t["name"]] = t

    def samples(self, tag: str, n: int = 3) -> dict:
        """絵師などのタグの作例（全年齢・評価の高い順）。小さいサムネの URL だけ返す"""
        name = re.sub(r"\s+", "_", tag.strip().lower())
        if not name or MINOR_TAG.search(name):
            return {"items": []}
        posts = self._get("/posts.json", {"tags": f"{name} rating:g order:score", "limit": 12,
                                          "only": "id,rating,tag_string,media_asset"}) or []
        out = []
        for p in posts if isinstance(posts, list) else []:
            if p.get("rating") != "g" or MINOR_TAG.search(p.get("tag_string") or ""):
                continue
            v = {x.get("type"): x.get("url") for x in (p.get("media_asset") or {}).get("variants") or []}
            u = v.get("360x360") or v.get("180x180")
            if u and u.startswith("https://cdn.donmai.us/"):
                out.append({"id": p["id"], "thumb": u})
            if len(out) >= n:
                break
        return {"items": out}

    THUMB_URL = re.compile(r"^https://cdn\.donmai\.us/(180x180|360x360)/[0-9a-f]{2}/[0-9a-f]{2}/([0-9a-f]{32})\.(jpg|png|webp)$")

    def thumb(self, url: str) -> Path | None:
        """作例のサムネを取ってきて手元に置く（端末からは Danbooru に直接つながなくてよい）"""
        m = self.THUMB_URL.match(url)
        if not m:
            return None
        d = data_dir() / "danbooru"
        d.mkdir(parents=True, exist_ok=True)
        p = d / f"{m.group(2)}_{m.group(1)}.{m.group(3)}"
        if not p.exists():
            req = urllib.request.Request(url, headers={"User-Agent": f"{APP_NAME}/{VERSION}"})
            try:
                with urllib.request.urlopen(req, timeout=20) as r:
                    data = r.read(3_000_000)
            except Exception as e:  # noqa: BLE001
                raise RuntimeError(f"作例を取得できませんでした（{e}）") from e
            tmp = p.with_name(p.name + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(p)
        return p

# ─────────────────────────── モデル・LoRA の作例と特徴 ───────────────────────────

def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def strip_hash(title: str) -> str:
    return re.sub(r"\s*\[[0-9a-fA-F]+\]$", "", title or "")


class Catalog:
    """モデルと LoRA ごとに、作例のサムネイルと、特徴を短く言うための材料を集める。
    モデルの作例は自分で生成した画像（お気に入り優先）、無ければ Civitai の作例。LoRA は Civitai の作例だけ。
    材料は Civitai のタグ・ベースモデルと、LoRA の学習タグ（ファイルのメタデータ）"""

    RETRY = 6 * 3600

    def __init__(self, forge: Forge, history: History, civitai: Civitai):
        self.forge, self.history, self.civitai = forge, history, civitai
        self.dir = data_dir() / "catalog"
        self.dir.mkdir(exist_ok=True)
        self.path = data_dir() / "catalog.json"
        self.lock = threading.Lock()
        self.busy = False
        self._own: tuple[float, dict] = (-1, {})
        try:
            self.data = json.loads(self.path.read_text("utf-8"))
        except Exception:
            self.data = {}
        for k in ("models", "loras", "hashes"):
            self.data.setdefault(k, {})

    def _save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False), "utf-8")
        tmp.replace(self.path)

    # ── 自分で生成した画像（モデルごと） ──
    def own_images(self) -> dict:
        try:
            mt = self.history.index.stat().st_mtime
        except OSError:
            return {}
        if self._own[0] == mt:
            return self._own[1]
        with self.history.lock:
            recs = self.history._read()
        out: dict[str, str] = {}
        for fav in (True, False):
            for r in reversed(recs):
                if bool(r.get("fav")) != fav or not r.get("file"):
                    continue
                k = "m:" + strip_hash(r.get("model") or "")
                if k not in out and (self.history.cfg.output_dir / r["file"]).exists():
                    out[k] = r["file"]
        self._own = (mt, out)
        return out

    # ── 一覧 ──
    def snapshot(self) -> dict:
        try:
            models = [m for m in self.forge.models_raw() if m.get("title")]
            loras = [l for l in self.forge.loras_raw() if l.get("name")]
        except ForgeError:
            models, loras = [], []
        own = self.own_images()
        now = time.time()
        todo = []
        for kind, items, key in (("models", models, "title"), ("loras", loras, "name")):
            for it in items:
                e = self.data[kind].get(it[key])
                if not e or (not e.get("ok") and now - e.get("tried", 0) > self.RETRY):
                    todo.append((kind, it))
        if todo and not self.busy:
            self.busy = True
            threading.Thread(target=self._work, args=(todo,), daemon=True).start()

        def view(kind, name, own_key=None):
            e = dict(self.data[kind].get(name) or {})
            e.pop("ok", None), e.pop("tried", None)
            if own_key and own.get(own_key):
                e["own"] = own[own_key]
            return e
        return {
            "models": {m["title"]: view("models", m["title"], "m:" + strip_hash(m["title"])) for m in models},
            "loras": {l["name"]: view("loras", l["name"]) for l in loras},
            "busy": self.busy,
        }

    def image(self, name: str) -> Path | None:
        if not re.fullmatch(r"[0-9a-f]{16}\.(jpg|webp|png)", name):
            return None
        p = self.dir / name
        return p if p.is_file() else None

    # ── 裏で調べる ──
    def _work(self, todo: list):
        try:
            for kind, it in todo:
                name = it["title"] if kind == "models" else it["name"]
                try:
                    e = self._lookup(kind, it)
                except Exception:  # noqa: BLE001
                    log.exception("カタログを作れませんでした: %s", name)
                    e = {"ok": False}
                e["tried"] = time.time()
                with self.lock:
                    self.data[kind][name] = e
                    self._save()
        finally:
            self.busy = False

    def _hash(self, it: dict) -> str:
        if it.get("sha256"):
            return it["sha256"]
        p = Path(it.get("filename") or it.get("path") or "")
        if not p.is_file():
            return it.get("hash") or ""
        st = p.stat()
        sig = [st.st_size, int(st.st_mtime)]
        hit = self.data["hashes"].get(str(p))
        if hit and hit[:2] == sig:
            return hit[2]
        h = file_sha256(p)
        with self.lock:
            self.data["hashes"][str(p)] = sig + [h]
        return h

    @staticmethod
    def _local(it: dict) -> dict:
        """LoRA ファイルのメタデータから、ベースモデルと、よく学習されたタグ"""
        md = it.get("metadata") or {}
        out: dict = {}
        arch = str(md.get("ss_base_model_version") or md.get("modelspec.architecture") or "").lower()
        if "flux" in arch:
            out["base"] = "Flux"
        elif "xl" in arch:
            out["base"] = "SDXL"
        elif re.search(r"v1|sd1|sd_1", arch):
            out["base"] = "SD 1.5"
        freq = md.get("ss_tag_frequency")
        if isinstance(freq, str):
            try:
                freq = json.loads(freq)
            except json.JSONDecodeError:
                freq = None
        if isinstance(freq, dict):
            total: dict[str, int] = {}
            for d in freq.values():
                if isinstance(d, dict):
                    for t, n in d.items():
                        t = str(t).strip().lower().replace("_", " ")
                        if t and isinstance(n, (int, float)):
                            total[t] = total.get(t, 0) + int(n)
            out["ttags"] = [t for t, _ in sorted(total.items(), key=lambda x: -x[1])[:16]]
        return out

    def _lookup(self, kind: str, it: dict) -> dict:
        e = self._local(it) if kind == "loras" else {}
        e["ok"] = True
        h = re.sub(r"[^0-9A-Fa-f]", "", self._hash(it))
        if not h:
            return e
        try:
            v = self.civitai._get(f"/api/v1/model-versions/by-hash/{h}")
        except RuntimeError:
            e["ok"] = False
            return e
        if not v:
            return e
        if v.get("baseModel"):
            e["base"] = v["baseModel"]
        words = [w.strip() for w in (v.get("trainedWords") or []) if w and len(w.strip()) <= 40]
        if words and kind == "loras":
            e["trig"] = words[0].strip(" ,")
        try:
            m = self.civitai._get(f"/api/v1/models/{v.get('modelId')}") or {}
            e["ctags"] = [str(t).lower() for t in (m.get("tags") or [])][:12]
        except RuntimeError:
            pass
        url, lvl = self.civitai._thumb(v.get("images"))
        if url:
            try:
                e["img"] = self._download(url, h)
                e["nsfw"] = lvl >= 4
            except Exception:  # noqa: BLE001
                log.warning("作例を取得できませんでした: %s", url)
        return e

    def _download(self, url: str, h: str) -> str:
        url = re.sub(r"/width=\d+/", "/width=240/", url)
        req = urllib.request.Request(url, headers={"User-Agent": f"{APP_NAME}/{VERSION}"})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read(8_000_000)
        name = h.lower()[:16] + ".jpg"
        if Image is not None:
            with Image.open(io.BytesIO(data)) as im:
                im = im.convert("RGB")
                im.thumbnail((240, 240))
                im.save(self.dir / name, "JPEG", quality=82)
        else:
            (self.dir / name).write_bytes(data)
        return name

# ─────────────────────────── ネットワーク情報 ───────────────────────────

TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")


def local_addresses() -> list[str]:
    found: list[str] = []

    def add(ip):
        try:
            a = ipaddress.ip_address(ip)
        except ValueError:
            return
        if a.version == 4 and not a.is_loopback and not a.is_link_local and ip not in found:
            found.append(ip)

    for probe in ("100.100.100.100", "192.168.0.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((probe, 80))
                add(s.getsockname()[0])
        except OSError:
            pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    return found


def is_tailscale(ip: str) -> bool:
    try:
        return ipaddress.ip_address(ip) in TAILSCALE_NET
    except ValueError:
        return False


# ─────────────────────────── HTTP ───────────────────────────

MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon",
        ".webmanifest": "application/manifest+json"}


class App:
    def __init__(self):
        self.cfg = Config(data_dir() / "config.json")
        self.forge = Forge(self.cfg)
        self.history = History(self.cfg)
        self.jobs = Jobs(self.forge, self.history)
        self.library_path = data_dir() / "library.json"
        self.lib_lock = threading.Lock()
        self.dicts = Dicts()
        self.tagger = tagger.Tagger(data_dir())
        self.civitai = Civitai()
        self.danbooru = Danbooru()
        self.catalog = Catalog(self.forge, self.history, self.civitai)
        self.ipa = Ipa(self.cfg, self.forge)
        self.jobs.ipa = self.ipa


class Handler(BaseHTTPRequestHandler):
    app: App
    server_version = f"PromptAtelier/{VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        log.debug("%s - %s", self.client_address[0], fmt % args)

    # ── 共通 ──
    @property
    def is_local(self) -> bool:
        try:
            return ipaddress.ip_address(self.client_address[0].replace("::ffff:", "")).is_loopback
        except ValueError:
            return False

    def authorized(self, query: dict) -> bool:
        if self.is_local:
            return True
        key = self.headers.get("X-Access-Key") or (query.get("k") or [""])[0]
        expect = self.app.cfg["access_key"]
        return secrets.compare_digest(key.strip().upper().encode(), expect.encode())

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Access-Key")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def send_json(self, obj, status=200):
        self.send_body(json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", "no-store", status)

    def send_body(self, data: bytes, ctype: str, cache: str, status=200):
        """応答を返す。文字のデータは、ほかの端末へ送るときだけ圧縮する（同じPCの中では手間のほうが大きい）"""
        text = not ctype.startswith("image/")
        zipped = text and len(data) > 1024 and not self.is_local and "gzip" in (self.headers.get("Accept-Encoding") or "")
        if zipped:
            data = gzip.compress(data, 5)
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        if text:
            self.send_header("Vary", "Accept-Encoding")
        if zipped:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(data)

    def error(self, status, msg, kind="http"):
        self.send_json({"error": msg, "kind": kind}, status)

    def send_file(self, path: Path, cache="no-cache"):
        self.send_body(path.read_bytes(), MIME.get(path.suffix.lower(), "application/octet-stream"), cache)

    @staticmethod
    def gallery_q(q: dict) -> list:
        """ギャラリーの絞り込み。q=[["tag", "blonde hair"], …] の形"""
        try:
            v = json.loads((q.get("q") or ["[]"])[0])
        except ValueError:
            return []
        return [(str(x[0]), str(x[1])) for x in v if isinstance(x, list) and len(x) == 2] if isinstance(v, list) else []

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 60_000_000:
            raise ValueError("too large")
        raw = self.rfile.read(n) if n else b""
        return json.loads(raw.decode("utf-8") or "{}")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PUT(self):
        self.route("PUT")

    def do_DELETE(self):
        self.route("DELETE")

    # ── ルーティング ──
    def route(self, method: str):
        u = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(u.path)
        q = urllib.parse.parse_qs(u.query)
        try:
            if path == "/api/ping":
                return self.send_json({"app": APP_NAME, "version": VERSION, "local": self.is_local})
            if path.startswith("/api/") or path.startswith("/img/"):
                if not self.authorized(q):
                    return self.error(401, "アクセスキーが違います", "auth")
                if path.startswith("/img/"):
                    return self.serve_image(path[5:], q)
                return self.api(method, path, q)
            if method != "GET":
                return self.error(405, "許可されていない操作です")
            return self.serve_static(path)
        except ForgeError as e:
            return self.error(502, str(e), "forge")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # noqa: BLE001
            log.exception("処理中にエラー")
            try:
                self.error(500, f"ホストでエラーが起きました: {e}")
            except Exception:
                pass

    def serve_static(self, path: str):
        name = path.strip("/")
        if name == "data/dict.json":
            p = self.app.dicts.path(name[5:-5])
            return self.send_file(p) if p else self.error(404, "見つかりません")
        root = web_dir().resolve()
        rel = path.lstrip("/") or "index.html"
        p = (root / rel).resolve()
        if root not in p.parents and p != root:
            return self.error(404, "見つかりません")
        if p.is_dir():
            p = p / "index.html"
        if not p.is_file():
            return self.error(404, "見つかりません")
        self.send_file(p)

    def serve_image(self, rel: str, q: dict):
        p = self.app.history.resolve(rel)
        if not p:
            return self.error(404, "画像が見つかりません")
        # 同じ名前の画像は中身が変わらないので、端末に長く残してよい
        cache = "private, max-age=31536000, immutable"
        size = "thumb" if q.get("thumb") else "view" if q.get("view") else None
        if size:
            t = self.app.history.thumb(p, size)
            if t:
                return self.send_file(t, cache)
        self.send_file(p, cache)

    def api(self, method: str, path: str, q: dict):
        app = self.app
        if path == "/api/info" and method == "GET":
            forge = app.forge.info()
            return self.send_json({
                "version": VERSION, "host_local": self.is_local,
                "forge": {"ok": forge["ok"], "url": forge["url"], "error": forge["error"]},
                "models": forge.get("models", []), "samplers": forge.get("samplers", []),
                "schedulers": forge.get("schedulers", []), "current_model": forge.get("current_model", ""),
                "upscalers": forge.get("upscalers", []), "ad_models": forge.get("ad_models", []),
                "features": ["queue", "hires", "adetailer", "img2img", "wildcard", "fav", "dict", "inspect", "civitai", "catalog", "ipa"],
            })
        if path == "/api/loras" and method == "GET":
            return self.send_json({"items": app.forge.loras(bool(q.get("refresh")))})
        if path == "/api/catalog" and method == "GET":
            return self.send_json(app.catalog.snapshot())
        if path.startswith("/api/catalog/img/") and method == "GET":
            p = app.catalog.image(path.rsplit("/", 1)[-1])
            return self.send_file(p, "private, max-age=604800") if p else self.error(404, "見つかりません")
        if path == "/api/generate" and method == "POST":
            body = self.read_json()
            if not str(body.get("prompt", "")).strip():
                return self.error(400, "プロンプトが空です")
            try:
                return self.send_json({"job_id": app.jobs.submit(body)})
            except ValueError as e:
                return self.error(400, str(e))
        if path == "/api/jobs" and method == "GET":
            items = app.jobs.list()
            for j in items:  # 端末がもう持っている途中経過の絵は送り直さない
                if j.get("preview") and j.get("preview_id") == (q.get("pv") or [""])[0]:
                    del j["preview"]
            return self.send_json({"items": items})
        if path.startswith("/api/jobs/") and method == "GET":
            j = app.jobs.get(path.rsplit("/", 1)[-1])
            return self.send_json(j) if j else self.error(404, "ジョブが見つかりません")
        if path.startswith("/api/jobs/") and method == "DELETE":
            ok = app.jobs.cancel(path.rsplit("/", 1)[-1])
            return self.send_json({"ok": True}) if ok else self.error(404, "取り消せるジョブがありません")
        if path == "/api/interrupt" and method == "POST":
            body = self.read_json()
            app.jobs.interrupt(bool(body.get("all")))
            return self.send_json({"ok": True})
        if path == "/api/history" and method == "GET":
            offset = max(0, int((q.get("offset") or ["0"])[0]))
            limit = max(1, min(200, int((q.get("limit") or ["60"])[0])))
            return self.send_json(app.history.list(offset, limit, bool(q.get("fav")), self.gallery_q(q)))
        if path == "/api/history/ids" and method == "GET":
            return self.send_json({"ids": [r["id"] for r, *_ in app.history.find(bool(q.get("fav")), self.gallery_q(q))]})
        if path == "/api/history/facets" and method == "GET":
            return self.send_json(app.history.facets(bool(q.get("fav")), self.gallery_q(q)))
        if path == "/api/danbooru/search" and method == "GET":
            try:
                return self.send_json(app.danbooru.search((q.get("q") or [""])[0][:80]))
            except RuntimeError as e:
                return self.error(502, str(e))
        if path == "/api/danbooru/lookup" and method == "POST":
            tags = (self.read_json() or {}).get("tags")
            try:
                return self.send_json(app.danbooru.lookup(tags if isinstance(tags, list) else []))
            except RuntimeError as e:
                return self.error(502, str(e))
        if path == "/api/danbooru/samples" and method == "GET":
            try:
                return self.send_json(app.danbooru.samples((q.get("tag") or [""])[0][:120]))
            except RuntimeError as e:
                return self.error(502, str(e))
        if path == "/api/danbooru/img" and method == "GET":
            try:
                p = app.danbooru.thumb((q.get("u") or [""])[0])
            except RuntimeError as e:
                return self.error(502, str(e))
            return self.send_file(p, "private, max-age=2592000") if p else self.error(404, "見つかりません")
        if path == "/api/ipa" and method == "GET":
            return self.send_json(app.ipa.status())
        if path == "/api/ipa/install" and method == "POST":
            try:
                return self.send_json(app.ipa.install(str(self.read_json().get("id") or "")))
            except ValueError as e:
                return self.error(400, str(e))
        if path == "/api/usage" and method == "GET":
            return self.send_json({"tags": app.history.usage(), "loras": app.history.lora_usage()})
        if path == "/api/history/delete" and method == "POST":
            ids = [str(x) for x in (self.read_json().get("ids") or [])][:1000]
            return self.send_json({"ok": True, "deleted": app.history.delete(ids)})
        if path.startswith("/api/history/") and path.endswith("/fav") and method == "POST":
            ok = app.history.set_fav(path.split("/")[3], bool(self.read_json().get("fav")))
            return self.send_json({"ok": True}) if ok else self.error(404, "画像が見つかりません")
        if path.startswith("/api/history/") and method == "DELETE":
            n = app.history.delete([path.rsplit("/", 1)[-1]])
            return self.send_json({"ok": True}) if n else self.error(404, "画像が見つかりません")
        if path == "/api/tagger" and method == "GET":
            return self.send_json(app.tagger.status())
        if path == "/api/tagger/download" and method == "POST":
            return self.send_json(app.tagger.download())
        if path == "/api/image/inspect" and method == "POST":
            return self.inspect(self.read_json())
        if path == "/api/civitai/search" and method == "POST":
            body = self.read_json()
            try:
                return self.send_json(app.civitai.search(list(body.get("queries") or []), list(body.get("hashes") or [])))
            except RuntimeError as e:
                return self.error(502, str(e))
        if path == "/api/dict" and method == "GET":
            return app.dicts.serve(self, (q.get("name") or ["dict"])[0], (q.get("v") or [""])[0])
        if path == "/api/dict/update" and method == "POST":
            return self.send_json(app.dicts.update())
        if path == "/api/library":
            with app.lib_lock:
                if method == "GET":
                    lib = json.loads(app.library_path.read_text("utf-8")) if app.library_path.exists() else {"updated": 0}
                    return self.send_json(lib)
                if method == "PUT":
                    lib = self.read_json()
                    app.library_path.write_text(json.dumps(lib, ensure_ascii=False), "utf-8")
                    return self.send_json({"ok": True})
        if path.startswith("/api/host"):
            if not self.is_local:
                return self.error(403, "この操作はホストPCでのみ行えます")
            return self.host_api(method, path)
        return self.error(404, "見つかりません")

    def inspect(self, body: dict):
        """画像から、埋め込まれた生成情報と、推定したタグを返す"""
        app = self.app
        if body.get("file"):
            p = app.history.resolve(str(body["file"]))
            if not p:
                return self.error(404, "画像が見つかりません")
            data = p.read_bytes()
        elif body.get("image"):
            try:
                data = base64.b64decode(str(body["image"]).split(",", 1)[-1])
            except Exception:  # noqa: BLE001
                return self.error(400, "画像を読み取れません")
        else:
            return self.error(400, "画像がありません")
        out: dict = {"meta": None, "tags": None, "tagger": app.tagger.status()}
        raw = tagger.read_meta(data)
        if raw:
            out["meta"] = dict(tagger.parse_meta(raw), raw=raw)
        if body.get("tags", True):
            st = out["tagger"]
            try:
                if st["builtin"] and st["ready"]:
                    try:
                        out["tags"] = app.tagger.tag(data)
                    except tagger.Unavailable:
                        log.exception("内蔵の推定を使えません。Forge の推定に切り替えます")
                        out["tagger"] = app.tagger.status()
                        out["tags"] = tagger.forge_tags(app.forge, data)
                elif not st["builtin"]:
                    out["tags"] = tagger.forge_tags(app.forge, data)
            except Exception as e:  # noqa: BLE001
                log.exception("タグを推定できませんでした")
                out["tags_error"] = str(e)
        return self.send_json(out)

    def host_api(self, method: str, path: str):
        cfg = self.app.cfg
        if path == "/api/host" and method == "GET":
            port = cfg["port"]
            addrs = [{"url": f"http://{ip}:{port}", "kind": "tailscale" if is_tailscale(ip) else "lan"} for ip in local_addresses()]
            addrs.sort(key=lambda a: a["kind"] != "tailscale")
            return self.send_json({"access_key": cfg["access_key"], "forge_url": cfg["forge_url"],
                                   "output_dir": str(cfg.output_dir), "port": port, "addresses": addrs})
        if path == "/api/host" and method == "PUT":
            body = self.read_json()
            if body.get("regenerate_key"):
                cfg.update(access_key=new_access_key())
            if body.get("forge_url"):
                u = body["forge_url"].strip()
                if not u.startswith(("http://", "https://")):
                    u = "http://" + u
                cfg.update(forge_url=u.rstrip("/"))
                self.app.forge.clear_cache()
            return self.send_json({"ok": True, "access_key": cfg["access_key"]})
        if path == "/api/host/open-url" and method == "POST":
            u = str(self.read_json().get("url") or "")
            if not re.match(r"^https://(civitai\.com|civitai\.red|huggingface\.co)/", u):
                return self.error(400, "開けないアドレスです")
            import webbrowser
            webbrowser.open(u)
            return self.send_json({"ok": True})
        if path == "/api/host/open-folder" and method == "POST":
            d = str(cfg.output_dir)
            if os.name == "nt":
                os.startfile(d)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", d])
            return self.send_json({"ok": True})
        return self.error(404, "見つかりません")


def make_server(app: App, host: str = "0.0.0.0", port: int | None = None) -> ThreadingHTTPServer:
    handler = type("BoundHandler", (Handler,), {"app": app})
    srv = ThreadingHTTPServer((host, port or app.cfg["port"]), handler)
    srv.daemon_threads = True
    return srv


def setup_logging():
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[logging.FileHandler(data_dir() / "host.log", encoding="utf-8")]
        + ([logging.StreamHandler()] if sys.stderr else []),
    )


if __name__ == "__main__":
    setup_logging()
    a = App()
    s = make_server(a)
    print(f"Prompt Atelier: http://127.0.0.1:{a.cfg['port']}/  アクセスキー: {a.cfg['access_key']}")
    s.serve_forever()
