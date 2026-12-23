"""できあがった exe を Windows で動かして確かめる（ビルドのたびに実行。失敗したらリリースしない）

    python tools/check_exe.py dist/PromptAtelier.exe

常駐・操作画面・タグの推定（別プロセス）・自動起動の登録を見る。推定には、色の平均を返すだけの小さなモデルを使う。
"""
import base64
import ctypes
import ctypes.wintypes
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import psutil
from PIL import Image, ImageGrab

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "host"))
TINY = "CAg6iAEKMgoBeBIBbSIKUmVkdWNlTWVhbioNCgRheGVzQAFAAqABByoPCghrZWVwZGltcxgAoAECCg4KAW0KAWsSAXkiA0RpdhIBZyoNCAEQASIEAAB/Q0IBa1obCgF4EhYKFAgBEhAKAggBCgIIIAoCCCAKAggDYhMKAXkSDgoMCAESCAoCCAEKAggDQgQKABAN"
URL = "http://127.0.0.1:7870"


def call(path, body=None):
    req = urllib.request.Request(URL + path, json.dumps(body).encode() if body else None, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def until(fn, sec, what):
    end = time.time() + sec
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.3)
    raise SystemExit(f"FAIL {what}")


def tree(p):
    return [p] + p.children(recursive=True)


def mb(ps):
    return round(sum(x.memory_info().rss for x in ps if x.is_running()) / 2**20)


def window():
    f = ctypes.windll.user32.FindWindowW
    f.restype = ctypes.c_void_p
    return f(None, "Prompt Atelier")


def drawn():
    """操作画面の写真。まだ中身が描かれていない（ほぼ1色の）あいだは None"""
    h, r = ctypes.c_void_p(window()), ctypes.wintypes.RECT()
    ctypes.windll.user32.SetForegroundWindow(h)
    ctypes.windll.user32.GetWindowRect(h, ctypes.byref(r))
    im = ImageGrab.grab((max(r.left, 0) + 10, max(r.top, 0) + 40, r.right - 10, min(r.bottom, ctypes.windll.user32.GetSystemMetrics(1) - 70)), all_screens=True).convert("RGB")   # タスクバーは除く
    im.save("window.png")
    return len(set(im.resize((200, 125)).getdata())) > 60 and im


def main():
    exe = str(Path(sys.argv[1]).resolve())
    home = Path(tempfile.mkdtemp())
    env = dict(os.environ, APPDATA=str(home), ATELIER_TAGGER_IDLE="5")
    os.environ["APPDATA"] = str(home)
    import app
    import tagger
    data = home / "PromptAtelier"
    model = data / "tagger" / tagger.MODEL
    model.mkdir(parents=True)
    (model / "model.onnx").write_bytes(base64.b64decode(TINY))
    (model / "selected_tags.csv").write_text("tag_id,name,category,count\n1,general,9,1\n2,green_tag,0,1\n3,red_tag,0,1\n", "utf-8")
    log = lambda: (data / "host.log").read_text("utf-8")  # noqa: E731

    t = time.time()
    host = psutil.Process(subprocess.Popen([exe, "--startup"], env=env).pid)
    try:
        until(lambda: call("/api/ping")["app"] == "PromptAtelier", 60, "起動しない")
        print(f"ok   起動 {time.time() - t:.1f} 秒")
        until(lambda: "通知領域にアイコンを出しました" in log(), 40, "アイコンが出ない")
        time.sleep(3)
        idle = tree(host)
        print(f"ok   アイコンを出して待機 {mb(idle)} MB、プロセス {len(idle)}、窓 {'あり' if window() else 'なし'}")
        if window():
            raise SystemExit("FAIL 窓が開いている")

        buf = io.BytesIO()
        Image.new("RGB", (40, 60), (255, 0, 0)).save(buf, "PNG")
        img = base64.b64encode(buf.getvalue()).decode()
        r = call("/api/image/inspect", {"image": img})
        names = [n for n, _ in (r["tags"] or {}).get("general", [])]
        if names != ["red tag"]:
            raise SystemExit(f"FAIL 推定 {r}")
        now = tree(host)
        print(f"ok   タグの推定（別プロセス {len(now) - len(idle)}、合計 {mb(now)} MB）")
        until(lambda: len(tree(host)) == len(idle), 30, "推定用のプロセスが終わらない")
        print(f"ok   休むと推定用のプロセスが終わる（{mb(tree(host))} MB）")

        win = psutil.Process(subprocess.Popen([exe], env=env).pid)
        until(window, 60, "もう一度起動しても操作画面が開かない")
        t = time.time()
        time.sleep(4)   # 開く途中は、後ろの画面が透けて写る
        until(lambda: drawn() and (time.sleep(1) or drawn()), 90, "操作画面の中身が出ない")
        print(f"     中身が出るまで {time.time() - t:.1f} 秒")
        ps = tree(win)
        print(f"ok   もう一度起動すると操作画面が開く（窓の側 {mb(ps)} MB、プロセス {len(ps)}）")
        ctypes.windll.user32.PostMessageW(ctypes.c_void_p(window()), 0x10, 0, 0)
        until(lambda: not window() and not win.is_running(), 30, "窓を閉じても操作画面が残る")
        call("/api/ping")
        print("ok   窓を閉じてもホストは動き続ける")
    finally:
        for p in reversed(tree(host)):
            p.kill()
        print("---- host.log\n" + log())

    app.set_autostart(True)
    assert "--startup" in app.autostart()
    app.set_autostart(False)
    assert not app.autostart()
    print("ok   自動起動の登録と解除")


main()
