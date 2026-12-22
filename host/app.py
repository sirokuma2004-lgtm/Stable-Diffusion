"""Prompt Atelier (Windows 版) の起動用

サーバーを起動し、専用ウインドウ（pywebview / Edge WebView2）で画面を開く。
ウインドウを閉じるとサーバーも終了する。
  --headless  ウインドウを開かずサーバーだけ動かす（スマホ専用で常駐させたいとき）
"""
from __future__ import annotations

import json
import logging
import sys
import threading
import urllib.request
import webbrowser

import server

log = logging.getLogger("atelier")


def already_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
            return json.loads(r.read().decode("utf-8")).get("app") == server.APP_NAME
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
    webview.create_window("Prompt Atelier", url, width=1440, height=900, min_size=(900, 600), background_color="#141414")
    try:
        # private_mode=False にしないと、タグの並びや設定が保存されない
        webview.start(private_mode=False, storage_path=str(storage))
        return True
    except Exception:
        log.exception("ウインドウを開けませんでした")
        return False


def main():
    server.setup_logging()
    headless = "--headless" in sys.argv
    app = server.App()
    port = app.cfg["port"]
    url = f"http://127.0.0.1:{port}/"

    if already_running(port):
        # 2つ目の起動ではウインドウだけ開く
        if not headless and not open_window(url):
            webbrowser.open(url)
        return

    app.dicts.auto_update()
    try:
        srv = server.make_server(app)
    except OSError as e:
        log.error("ポート %s を使えません: %s", port, e)
        msg = f"ポート {port} が他のアプリで使われているため起動できません。\n設定ファイル: {server.data_dir() / 'config.json'} の port を変更してください。"
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, msg, "Prompt Atelier", 0x10)  # type: ignore[attr-defined]
        except Exception:
            print(msg, file=sys.stderr)
        sys.exit(1)

    log.info("起動しました: %s (アクセスキー %s)", url, app.cfg["access_key"])
    if headless:
        print(f"Prompt Atelier を起動しました: {url}")
        srv.serve_forever()
        return

    threading.Thread(target=srv.serve_forever, daemon=True).start()
    if not open_window(url):
        # ウインドウが使えない環境ではブラウザで開き、サーバーは動かし続ける
        webbrowser.open(url)
        threading.Event().wait()
    srv.shutdown()


if __name__ == "__main__":
    main()
