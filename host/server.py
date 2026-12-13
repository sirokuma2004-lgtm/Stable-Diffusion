"""Prompt Atelier ホストサーバー

- web/ の画面を配信する
- Forge (Stable Diffusion WebUI Forge) の API を中継して画像を生成する
- 生成した画像を履歴として保存し、スマホからも閲覧できるようにする

標準ライブラリだけで動く（サムネイルは Pillow があれば作る）。
"""
from __future__ import annotations

import base64
import ipaddress
import json
import logging
import os
import queue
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
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from PIL import Image  # type: ignore
except Exception:  # Pillow は任意
    Image = None

APP_NAME = "PromptAtelier"
VERSION = "1.0.0"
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
            out["ok"] = True
        except ForgeError as e:
            out["error"] = str(e)
        return out

    def loras(self, refresh=False) -> list:
        if refresh:
            try:
                self.call("/sdapi/v1/refresh-loras", {}, timeout=60)
            except ForgeError:
                pass
            self._cache.pop("loras", None)

        def fetch():
            items = self.call("/sdapi/v1/loras", timeout=30) or []
            res = [{"name": i.get("name"), "alias": i.get("alias") or ""} for i in items if i.get("name")]
            return sorted(res, key=lambda x: x["name"].lower())
        return self.cached("loras", fetch, ttl=300)


# ─────────────────────────── 履歴 ───────────────────────────

class History:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.lock = threading.Lock()
        self.thumbs = data_dir() / "thumbs"
        self.thumbs.mkdir(exist_ok=True)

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

    def list(self, offset: int, limit: int) -> tuple[list[dict], int]:
        with self.lock:
            items = [r for r in self._read() if (self.cfg.output_dir / r["file"]).exists()]
        items.reverse()
        return items[offset:offset + limit], len(items)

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
        return rec

    def delete(self, rid: str) -> bool:
        with self.lock:
            items = self._read()
            keep = [r for r in items if r.get("id") != rid]
            if len(keep) == len(items):
                return False
            for r in items:
                if r.get("id") == rid:
                    for p in (self.cfg.output_dir / r["file"], self.thumbs / f"{rid}.jpg"):
                        try:
                            p.unlink()
                        except FileNotFoundError:
                            pass
            tmp = self.index.with_suffix(".tmp")
            tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in keep), "utf-8")
            tmp.replace(self.index)
            return True

    def resolve(self, rel: str) -> Path | None:
        root = self.cfg.output_dir.resolve()
        p = (root / rel).resolve()
        if root not in p.parents or not p.is_file():
            return None
        return p

    def thumb(self, path: Path) -> Path | None:
        if Image is None:
            return None
        t = self.thumbs / (path.stem + ".jpg")
        if t.exists() and t.stat().st_mtime >= path.stat().st_mtime:
            return t
        try:
            with Image.open(path) as im:
                im = im.convert("RGB")
                im.thumbnail((384, 384))
                im.save(t, "JPEG", quality=82)
            return t
        except Exception:
            log.exception("サムネイルを作れませんでした")
            return None


# ─────────────────────────── 生成ジョブ ───────────────────────────

class Jobs:
    """Forge は1件ずつしか生成できないので、ここで順番に処理する。"""

    def __init__(self, forge: Forge, history: History):
        self.forge = forge
        self.history = history
        self.q: queue.Queue[str] = queue.Queue()
        self.jobs: dict[str, dict] = {}
        self.order: list[str] = []
        self.lock = threading.Lock()
        self._progress_cache = (0.0, None)
        threading.Thread(target=self._worker, daemon=True).start()

    def submit(self, params: dict) -> str:
        jid = uuid.uuid4().hex[:12]
        with self.lock:
            self.jobs[jid] = {"id": jid, "state": "queued", "params": params, "results": [], "error": None, "created": time.time()}
            self.order.append(jid)
            self._gc()
        self.q.put(jid)
        return jid

    def _gc(self):
        cutoff = time.time() - 3600
        for jid in list(self.order):
            j = self.jobs[jid]
            if j["state"] in ("done", "error", "interrupted") and j["created"] < cutoff:
                self.order.remove(jid)
                del self.jobs[jid]

    def get(self, jid: str) -> dict | None:
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return None
            out = {k: j[k] for k in ("id", "state", "results", "error")}
            if j["state"] == "queued":
                out["queue_pos"] = sum(1 for o in self.order if self.jobs[o]["state"] in ("queued", "running") and o != jid
                                       and self.order.index(o) < self.order.index(jid))
        if out["state"] == "running":
            out.update(self._progress())
        return out

    def _progress(self) -> dict:
        t, v = self._progress_cache
        if v is not None and time.time() - t < 0.6:
            return v
        try:
            p = self.forge.call("/sdapi/v1/progress?skip_current_image=false", timeout=5) or {}
        except ForgeError:
            return {"progress": 0}
        st = p.get("state") or {}
        v = {"progress": p.get("progress") or 0, "eta": p.get("eta_relative") or 0}
        if st.get("sampling_steps"):
            v["step_text"] = f"{st.get('sampling_step', 0)}/{st['sampling_steps']} ステップ"
            if (st.get("job_count") or 0) > 1:
                v["step_text"] += f"・{(st.get('job_no') or 0) + 1}/{st['job_count']} 枚目"
        if p.get("current_image"):
            v["preview"] = "data:image/png;base64," + p["current_image"]
        self._progress_cache = (time.time(), v)
        return v

    def interrupt(self):
        with self.lock:
            for j in self.jobs.values():
                if j["state"] == "queued":
                    j["state"] = "interrupted"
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

    def _run(self, j: dict):
        p = j["params"]
        model = p.get("model") or ""
        if model:
            cur = (self.forge.call("/sdapi/v1/options", timeout=10) or {}).get("sd_model_checkpoint")
            if cur != model:
                self.forge.call("/sdapi/v1/options", {"sd_model_checkpoint": model}, timeout=600)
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
            "n_iter": max(1, min(16, int(p.get("batch_size", 1)))),
            "send_images": True,
            "save_images": False,
        }
        if p.get("scheduler"):
            payload["scheduler"] = p["scheduler"]
        res = self.forge.call("/sdapi/v1/txt2img", payload, timeout=3600) or {}
        try:
            info = json.loads(res.get("info") or "{}")
        except json.JSONDecodeError:
            info = {}
        seeds = info.get("all_seeds") or []
        images = res.get("images") or []
        count = payload["n_iter"]
        results = []
        for i, b64 in enumerate(images[:count]):
            png = base64.b64decode(b64.split(",", 1)[-1])
            rec = {
                "prompt": payload["prompt"], "negative_prompt": payload["negative_prompt"],
                "width": payload["width"], "height": payload["height"], "steps": payload["steps"],
                "cfg_scale": payload["cfg_scale"], "sampler_name": payload["sampler_name"],
                "scheduler": payload.get("scheduler", ""), "model": model or info.get("sd_model_name") or "",
                "seed": seeds[i] if i < len(seeds) else info.get("seed"),
                "items": p.get("items"),
            }
            results.append(self.history.add(png, rec))
        with self.lock:
            j["results"] = results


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
        ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon",
        ".webmanifest": "application/manifest+json"}


class App:
    def __init__(self):
        self.cfg = Config(data_dir() / "config.json")
        self.forge = Forge(self.cfg)
        self.history = History(self.cfg)
        self.jobs = Jobs(self.forge, self.history)
        self.library_path = data_dir() / "library.json"
        self.lib_lock = threading.Lock()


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
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def error(self, status, msg, kind="http"):
        self.send_json({"error": msg, "kind": kind}, status)

    def send_file(self, path: Path, cache="no-cache"):
        data = path.read_bytes()
        self.send_response(200)
        self.cors()
        self.send_header("Content-Type", MIME.get(path.suffix.lower(), "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(data)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 5_000_000:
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
        if q.get("thumb"):
            t = self.app.history.thumb(p)
            if t:
                return self.send_file(t, "private, max-age=86400")
        self.send_file(p, "private, max-age=86400")

    def api(self, method: str, path: str, q: dict):
        app = self.app
        if path == "/api/info" and method == "GET":
            forge = app.forge.info()
            return self.send_json({
                "version": VERSION, "host_local": self.is_local,
                "forge": {"ok": forge["ok"], "url": forge["url"], "error": forge["error"]},
                "models": forge.get("models", []), "samplers": forge.get("samplers", []),
                "schedulers": forge.get("schedulers", []), "current_model": forge.get("current_model", ""),
            })
        if path == "/api/loras" and method == "GET":
            return self.send_json({"items": app.forge.loras(bool(q.get("refresh")))})
        if path == "/api/generate" and method == "POST":
            body = self.read_json()
            if not str(body.get("prompt", "")).strip():
                return self.error(400, "プロンプトが空です")
            return self.send_json({"job_id": app.jobs.submit(body)})
        if path.startswith("/api/jobs/") and method == "GET":
            j = app.jobs.get(path.rsplit("/", 1)[-1])
            return self.send_json(j) if j else self.error(404, "ジョブが見つかりません")
        if path == "/api/interrupt" and method == "POST":
            app.jobs.interrupt()
            return self.send_json({"ok": True})
        if path == "/api/history" and method == "GET":
            offset = max(0, int((q.get("offset") or ["0"])[0]))
            limit = max(1, min(200, int((q.get("limit") or ["60"])[0])))
            items, total = app.history.list(offset, limit)
            return self.send_json({"items": items, "total": total})
        if path.startswith("/api/history/") and method == "DELETE":
            ok = app.history.delete(path.rsplit("/", 1)[-1])
            return self.send_json({"ok": True}) if ok else self.error(404, "画像が見つかりません")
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
