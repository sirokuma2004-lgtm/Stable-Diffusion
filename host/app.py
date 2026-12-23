"""Prompt Atelier (Windows 版) の起動用

サーバーを起動し、通知領域（時計の横）のアイコンだけを出して動き続ける。
操作画面（pywebview / Edge WebView2）は、開くときだけ別のプロセスで動かす。閉じてもサーバーは止まらず、メモリも空く。
もう一度起動すると、動いているサーバーの操作画面を開く。
  --startup   Windows の起動時に自動で立ち上げるとき。お知らせを出さない
  --window    操作画面だけを開く（内部で使う）
  --headless  アイコンも出さず、サーバーだけ動かす
"""
from __future__ import annotations

import json
import logging
import multiprocessing
import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

import server

log = logging.getLogger("atelier")
TITLE = "Prompt Atelier"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def already_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
            return json.loads(r.read().decode("utf-8")).get("app") == server.APP_NAME
    except Exception:
        return False


def command(*args: str) -> list[str]:
    """自分自身を起動するコマンド"""
    return [sys.executable, *([] if getattr(sys, "frozen", False) else [str(Path(__file__).resolve())]), *args]


def message(text: str, flags: int = 0x40) -> int:
    """Windows のメッセージ。押されたボタンの番号を返す"""
    try:
        import ctypes
        return ctypes.windll.user32.MessageBoxW(0, text, TITLE, flags | 0x10000)  # type: ignore[attr-defined]
    except Exception:
        print(text, file=sys.stderr)
        return 0


# ─────────────────────────── 操作画面 ───────────────────────────

def focus_window() -> bool:
    """もう開いている操作画面があれば、手前に出す"""
    try:
        import ctypes
        u = ctypes.windll.user32  # type: ignore[attr-defined]
        u.FindWindowW.restype = ctypes.c_void_p
        h = u.FindWindowW(None, TITLE)
        if not h:
            return False
        h = ctypes.c_void_p(h)
        if u.IsIconic(h):
            u.ShowWindow(h, 9)
        u.SetForegroundWindow(h)
        return True
    except Exception:
        return False


def open_window(url: str) -> bool:
    try:
        import webview  # type: ignore
    except Exception:
        log.exception("pywebview を読み込めませんでした")
        return False
    storage = server.data_dir() / "webview"
    storage.mkdir(exist_ok=True)
    webview.create_window(TITLE, url, width=1440, height=900, min_size=(900, 600), background_color="#141414")
    try:
        # private_mode=False にしないと、タグの並びや設定が保存されない
        webview.start(private_mode=False, storage_path=str(storage))
        return True
    except Exception:
        log.exception("ウインドウを開けませんでした")
        return False


def show(url: str):
    if not focus_window() and not open_window(url):
        webbrowser.open(url)


# ─────────────────────────── 自動で立ち上げる ───────────────────────────

def autostart() -> str:
    """登録してあるコマンド。無ければ空"""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            return str(winreg.QueryValueEx(k, server.APP_NAME)[0])
    except (ImportError, OSError):
        return ""


def set_autostart(on: bool):
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
        if on:
            winreg.SetValueEx(k, server.APP_NAME, 0, winreg.REG_SZ, subprocess.list2cmdline(command("--startup")))
        elif autostart():
            winreg.DeleteValue(k, server.APP_NAME)


# ─────────────────────────── 通知領域のアイコン ───────────────────────────

class Tray:
    def __init__(self, app: server.App, url: str, quiet: bool):
        import pystray  # type: ignore
        from PIL import Image  # type: ignore
        self.app, self.url, self.quiet = app, url, quiet
        self.window: subprocess.Popen | None = None
        item = pystray.MenuItem
        self.icon = pystray.Icon(server.APP_NAME, Image.open(server.web_dir() / "icon.png").convert("RGBA").resize((64, 64)), TITLE, pystray.Menu(
            item("操作画面を開く", self.open, default=True),
            item("スマホの接続情報", self.info),
            item("画像のフォルダを開く", self.folder),
            pystray.Menu.SEPARATOR,
            item("Windows の起動時に自動で立ち上げる", self.toggle, checked=lambda _: bool(autostart())),
            pystray.Menu.SEPARATOR,
            item("終了", self.quit),
        ))

    def run(self):
        self.icon.run(self._setup)
        if self.window and self.window.poll() is None:
            self.window.terminate()
            self.window.wait(5)

    def _setup(self, icon):
        # Windows の起動直後はタスクバーがまだ無いことがあるので、出せるまで待つ
        for _ in range(60):
            try:
                icon.visible = True
                break
            except Exception:  # noqa: BLE001
                time.sleep(2)
        else:
            log.error("通知領域にアイコンを出せませんでした")
            return
        log.info("通知領域にアイコンを出しました")
        if not self.quiet:
            icon.notify("スマホから使えます。操作画面や終了は、時計の横のこのアイコンから選べます。", "起動しました")

    def open(self, *_):
        if self.window and self.window.poll() is None:
            focus_window()
            return
        self.window = subprocess.Popen(command("--window"))

    def info(self, *_):
        cfg = self.app.cfg
        ips = sorted(server.local_addresses(), key=lambda ip: not server.is_tailscale(ip))
        rows = [f"{'外出先（Tailscale）' if server.is_tailscale(ip) else '同じ Wi-Fi'}\nhttp://{ip}:{cfg['port']}" for ip in ips]
        text = "\n\n".join(rows or ["アドレスが見つかりません"]) + f"\n\nアクセスキー\n{cfg['access_key']}"
        threading.Thread(target=message, args=(text,), daemon=True).start()

    def folder(self, *_):
        if os.name == "nt":
            os.startfile(str(self.app.cfg.output_dir))  # type: ignore[attr-defined]

    def toggle(self, *_):
        try:
            set_autostart(not autostart())
        except (ImportError, OSError):
            log.exception("自動起動を切り替えられませんでした")
            message("自動起動を切り替えられませんでした。", 0x30)

    def quit(self, *_):
        n = self.app.jobs.busy()
        if n and message(f"終わっていない生成が {n} 件あります。終了しますか？", 0x24 | 0x100) == 7:
            return
        self.icon.stop()


def main():
    server.setup_logging()
    app_cfg = server.Config(server.data_dir() / "config.json")
    port = app_cfg["port"]
    url = f"http://127.0.0.1:{port}/"
    startup, headless = "--startup" in sys.argv, "--headless" in sys.argv

    if "--window" in sys.argv:
        return show(url)
    if already_running(port):
        # 2つ目の起動では操作画面だけ開く
        if not (headless or startup):
            show(url)
        return

    app = server.App()
    app.dicts.auto_update()
    try:
        srv = server.make_server(app)
    except OSError as e:
        log.error("ポート %s を使えません: %s", port, e)
        message(f"ポート {port} が他のアプリで使われているため起動できません。\n設定ファイル: {server.data_dir() / 'config.json'} の port を変更してください。", 0x10)
        sys.exit(1)

    log.info("起動しました: %s", url)
    if headless:
        print(f"Prompt Atelier を起動しました: {url}")
        srv.serve_forever()
        return

    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        # exe の場所や名前が変わっていたら、自動起動の登録も今のものに直す
        if autostart() and autostart() != subprocess.list2cmdline(command("--startup")):
            set_autostart(True)
    except OSError:
        log.exception("自動起動の登録を直せませんでした")
    try:
        tray = Tray(app, url, startup)
    except Exception:
        # アイコンを使えない環境では、これまでどおり操作画面を開き、閉じたら終わる
        log.exception("通知領域のアイコンを使えません")
        if not open_window(url):
            webbrowser.open(url)
            threading.Event().wait()
    else:
        tray.run()
    app.tagger.close()
    srv.shutdown()


if __name__ == "__main__":
    multiprocessing.freeze_support()   # exe から推定用のプロセスを起こすのに要る
    main()
