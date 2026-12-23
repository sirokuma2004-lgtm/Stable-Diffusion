"""画像からタグを推定する（WD14 Tagger）と、画像に埋め込まれた生成情報を読む

- WD14 Tagger（SmilingWolf/wd-vit-tagger-v3）を onnxruntime で動かす。Forge の拡張は要らない。
  判定モデル（約380MB）は初めて使うときにホストPCへダウンロードする。
- onnxruntime が無い環境（ソースから動かしている場合など）では、Forge の Tagger 拡張か、
  Forge 標準の推定（deepdanbooru / CLIP）を使う。
- 画像に埋め込まれた生成情報（A1111/Forge の parameters、NovelAI の Comment）を読み、
  プロンプト・設定・使った LoRA に分ける。
"""
from __future__ import annotations

import base64
import csv
import importlib.util
import io
import json
import logging
import multiprocessing
import os
import re
import threading
import urllib.request
from pathlib import Path

try:
    from PIL import Image  # type: ignore
except Exception:  # Pillow は任意
    Image = None

log = logging.getLogger("atelier")

MODEL = "wd-vit-tagger-v3"
REPO = f"https://huggingface.co/SmilingWolf/{MODEL}/resolve/main/"
FILES = ("selected_tags.csv", "model.onnx")
IDLE = float(os.environ.get("ATELIER_TAGGER_IDLE") or 600)   # 推定用のプロセスを残しておく秒数
GENERAL_THRESHOLD = 0.35
CHARACTER_THRESHOLD = 0.5   # キャラクターは候補として広めに拾う（0.75 未満は画面で未選択にする）
# 顔文字のタグはアンダースコアがそのまま意味を持つので、空白にしない
KAOMOJI = {"0_0", "(o)_(o)", "+_+", "+_-", "._.", "<o>_<o>", "<|>_<|>", "=_=", ">_<", "3_3", "6_9", ">_o", "@_@", "^_^", "o_o",
           "u_u", "x_x", "|_|", "||_||"}
RATING_JA = {"general": "全年齢", "sensitive": "センシティブ", "questionable": "やや成人向け", "explicit": "成人向け"}


def ort_available() -> bool:
    """内蔵の推定に要る部品が入っているか。読み込むと重いので、あるかどうかだけを見る"""
    return Image is not None and all(importlib.util.find_spec(m) for m in ("numpy", "onnxruntime"))


class Unavailable(RuntimeError):
    """部品はあるのに読み込めない（このPCでは内蔵の推定が動かない）"""


class Tagger:
    def __init__(self, root: Path):
        self.dir = root / "tagger" / MODEL
        self.lock = threading.Lock()
        self.proc = None    # 推定用のプロセスと、その通信路
        self.conn = None
        self.broken = False
        self.dl = {"running": False, "progress": 0.0, "error": None}

    # ── 判定モデルの用意 ──
    @property
    def ready(self) -> bool:
        return all((self.dir / f).exists() for f in FILES)

    def status(self) -> dict:
        return {"builtin": ort_available() and not self.broken, "ready": self.ready, "model": MODEL, "size_mb": 380,
                "downloading": self.dl["running"], "progress": round(self.dl["progress"], 3), "error": self.dl["error"]}

    def download(self) -> dict:
        if self.ready or self.dl["running"]:
            return self.status()
        self.dl = {"running": True, "progress": 0.0, "error": None}
        threading.Thread(target=self._download, daemon=True).start()
        return self.status()

    def _download(self):
        try:
            self.dir.mkdir(parents=True, exist_ok=True)
            for name in FILES:
                dest = self.dir / name
                if dest.exists():
                    continue
                part = dest.with_suffix(dest.suffix + ".part")
                req = urllib.request.Request(REPO + name, headers={"User-Agent": "PromptAtelier"})
                with urllib.request.urlopen(req, timeout=60) as r, part.open("wb") as f:
                    total = int(r.headers.get("Content-Length") or 0)
                    got = 0
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        f.write(chunk)
                        got += len(chunk)
                        if name == "model.onnx" and total:
                            self.dl["progress"] = got / total
                part.replace(dest)
            self.dl = {"running": False, "progress": 1.0, "error": None}
        except Exception as e:  # noqa: BLE001
            log.exception("判定モデルをダウンロードできませんでした")
            self.dl = {"running": False, "progress": 0.0, "error": f"ダウンロードできませんでした: {e}"}

    # ── 推定 ──
    # モデルを読むと 700MB ほど使い、同じプロセスの中では手放しても減りきらない。
    # 別のプロセスで動かし、IDLE 秒使わなければそのプロセスごと終わらせる。
    def _start(self):
        ctx = multiprocessing.get_context("spawn")
        self.conn, child = ctx.Pipe()
        self.proc = ctx.Process(target=_worker, args=(child, str(self.dir), IDLE), name="tagger", daemon=True)
        self.proc.start()
        child.close()   # こちら側にも残すと、相手が終わったことに気づけない

    def _stop(self):
        if self.conn:
            self.conn.close()
        if self.proc:
            self.proc.join(3)
            if self.proc.is_alive():
                self.proc.terminate()
                self.proc.join(3)
        self.proc = self.conn = None

    def close(self):
        with self.lock:
            self._stop()

    def tag(self, data: bytes) -> dict:
        with self.lock:
            for last in (False, True):
                if not (self.proc and self.proc.is_alive()):
                    self._stop()
                    self._start()
                try:
                    self.conn.send_bytes(data)
                    if not self.conn.poll(180):
                        self._stop()
                        raise RuntimeError("タグの推定が終わりませんでした")
                    kind, res = self.conn.recv()
                    break
                except (EOFError, OSError):   # ちょうど終わるところだった、または落ちた
                    self._stop()
                    if last:
                        raise RuntimeError("タグの推定が途中で止まりました") from None
            if kind == "unavailable":
                self.broken = True
                self._stop()
                raise Unavailable(res)
        if kind == "error":
            raise RuntimeError(res)
        return res


def _worker(conn, folder: str, idle: float):
    """推定用のプロセス。画像を受け取って結果を返し、しばらく頼まれなければ終わる"""
    try:
        model = _Model(Path(folder))
    except ImportError as e:
        model, fail = None, ("unavailable", str(e))
    except Exception as e:  # noqa: BLE001
        model, fail = None, ("error", f"判定モデルを読み込めませんでした: {e}")
    try:
        while conn.poll(idle):
            data = conn.recv_bytes()
            if model is None:
                conn.send(fail)
                return
            try:
                res = ("ok", model.tag(data))
            except Exception as e:  # noqa: BLE001
                res = ("error", str(e))
            conn.send(res)
    except (EOFError, OSError):   # ホストが終わった
        pass


class _Model:
    def __init__(self, folder: Path):
        import numpy  # noqa: F401
        import onnxruntime as ort
        with (folder / "selected_tags.csv").open(encoding="utf-8") as f:
            self.labels = [(r["name"], int(r["category"])) for r in csv.DictReader(f)]
        self.session = ort.InferenceSession(str(folder / "model.onnx"), providers=["CPUExecutionProvider"])

    def tag(self, data: bytes) -> dict:
        import numpy as np
        inp = self.session.get_inputs()[0]
        size = int(inp.shape[1])
        with Image.open(io.BytesIO(data)) as im:
            im = im.convert("RGBA")
            bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
            bg.alpha_composite(im)
            im = bg.convert("RGB")
            side = max(im.size)
            sq = Image.new("RGB", (side, side), (255, 255, 255))
            sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
            sq = sq.resize((size, size), Image.BICUBIC)
        arr = np.asarray(sq, dtype=np.float32)[:, :, ::-1]  # RGB → BGR
        arr = np.ascontiguousarray(np.expand_dims(arr, 0))
        probs = self.session.run(None, {inp.name: arr})[0][0]
        name = lambda n: n if n in KAOMOJI else n.replace("_", " ")  # noqa: E731
        rating, general, character = {}, [], []
        for (n, cat), p in zip(self.labels, probs):
            p = float(p)
            if cat == 9:
                rating[n] = round(p, 3)
            elif cat == 4 and p >= CHARACTER_THRESHOLD:
                character.append([name(n), round(p, 3)])
            elif cat == 0 and p >= GENERAL_THRESHOLD:
                general.append([name(n), round(p, 3)])
        general.sort(key=lambda x: -x[1])
        character.sort(key=lambda x: -x[1])
        top = max(rating, key=rating.get) if rating else ""
        return {"source": "wd14", "general": general, "character": character,
                "rating": {"name": top, "ja": RATING_JA.get(top, top), "scores": rating}}


def forge_tags(forge, data: bytes) -> dict:
    """内蔵の判定が使えないとき：Forge の Tagger 拡張、無ければ Forge 標準の推定"""
    b64 = base64.b64encode(data).decode("ascii")
    try:
        r = forge.call("/tagger/v1/interrogate", {"image": b64, "model": "wd-v1-4-moat-tagger.v2", "threshold": GENERAL_THRESHOLD}, timeout=120) or {}
        cap = (r.get("caption") or {}) if isinstance(r.get("caption"), dict) else {}
        tags = cap.get("tag") or r.get("caption") or {}
        if isinstance(tags, dict) and tags:
            general = sorted([[k.replace("_", " "), round(float(v), 3)] for k, v in tags.items()], key=lambda x: -x[1])
            return {"source": "forge-tagger", "general": general, "character": [], "rating": None}
    except Exception:  # noqa: BLE001
        pass
    for model in ("deepdanbooru", "clip"):
        try:
            r = forge.call("/sdapi/v1/interrogate", {"image": b64, "model": model}, timeout=180) or {}
            cap = r.get("caption") or ""
            if cap:
                parts = [p.strip() for p in re.split(r",\s*", cap) if p.strip()]
                return {"source": f"forge-{model}", "general": [[p.replace("_", " "), None] for p in parts], "character": [], "rating": None}
        except Exception:  # noqa: BLE001
            continue
    raise RuntimeError("画像からタグを推定できませんでした（Forge の推定機能が使えません）")


# ─────────────────────────── 埋め込まれた生成情報 ───────────────────────────

def read_meta(data: bytes) -> str | None:
    """画像に埋め込まれた生成情報の文字列（A1111/Forge の形式）"""
    if Image is None:
        return None
    try:
        with Image.open(io.BytesIO(data)) as im:
            info = dict(im.info or {})
            if info.get("parameters"):
                return str(info["parameters"])
            # NovelAI
            if info.get("Comment"):
                try:
                    c = json.loads(info["Comment"])
                    s = c.get("prompt", "")
                    if c.get("uc"):
                        s += "\nNegative prompt: " + c["uc"]
                    extra = [f"Steps: {c['steps']}" if c.get("steps") else "", f"CFG scale: {c['scale']}" if c.get("scale") else "",
                             f"Seed: {c['seed']}" if c.get("seed") else "", f"Sampler: {c['sampler']}" if c.get("sampler") else ""]
                    extra = [e for e in extra if e]
                    if extra:
                        s += "\n" + ", ".join(extra)
                    return s
                except Exception:  # noqa: BLE001
                    pass
            # JPEG / WebP の EXIF（UserComment）
            exif = im.getexif()
            uc = None
            try:
                uc = exif.get_ifd(0x8769).get(0x9286)
            except Exception:  # noqa: BLE001
                uc = None
            if isinstance(uc, bytes):
                head, body = uc[:8], uc[8:]
                if head.startswith(b"UNICODE"):
                    for enc in ("utf-16-be", "utf-16-le"):
                        try:
                            t = body.decode(enc).strip("\x00")
                            if t.isprintable() or "\n" in t:
                                return t
                        except UnicodeDecodeError:
                            continue
                return body.decode("utf-8", "ignore").strip("\x00") or None
            if isinstance(uc, str) and uc.strip():
                return uc
    except Exception:  # noqa: BLE001
        log.exception("画像の情報を読めませんでした")
    return None


def parse_meta(text: str) -> dict:
    """A1111/Forge の生成情報を、プロンプト・ネガティブ・設定・LoRA に分ける"""
    lines = text.strip().split("\n")
    settings_line = ""
    if lines and re.search(r"(^|, )Steps: \d", lines[-1]):
        settings_line = lines.pop()
    body = "\n".join(lines)
    neg = ""
    m = re.search(r"\n?Negative prompt:\s*", body)
    if m:
        neg = body[m.end():].strip()
        body = body[:m.start()]
    settings: dict[str, str] = {}
    for k, v in re.findall(r'\s*([^:,]+):\s*("(?:\\.|[^"\\])*"|[^,]*)(?:,|$)', settings_line):
        v = v.strip()
        if v.startswith('"') and v.endswith('"'):
            try:
                v = json.loads(v)
            except json.JSONDecodeError:
                v = v[1:-1]
        settings[k.strip()] = v
    loras = []
    for name in re.findall(r"<lora:([^:>]+)", body):
        if name not in [x["name"] for x in loras]:
            loras.append({"name": name, "hash": ""})
    for part in re.split(r",\s*", settings.get("Lora hashes", "")):
        if ":" in part:
            n, h = (x.strip() for x in part.split(":", 1))
            hit = next((x for x in loras if x["name"] == n), None)
            if hit:
                hit["hash"] = h
            else:
                loras.append({"name": n, "hash": h})
    return {"prompt": body.strip(), "negative_prompt": neg, "settings": settings, "loras": loras}
