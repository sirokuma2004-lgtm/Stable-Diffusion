"""関連タグ web/data/related.json を作る

辞書の各タグについて、Danbooru で一緒によく付く一般タグを取得し、辞書にあるものだけを残す。
キャラクターなら髪や目の色・衣装、服装なら合わせる小物、といった「次に選びそうなタグ」になる。

使い方:  python tools/build_related.py   （先に build_dict.py で dict.json を作っておく。
取得結果は tools/.cache/related.json に保存し、途中で止めても続きから取得する）

出力: { "タグ": ["関連タグ", ...] }  （タグは dict.json と同じ空白区切りの表記）
"""
from __future__ import annotations

import json
import sys
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_dict import API, CACHE, ROOT, get  # noqa: E402

DICT = ROOT / "web" / "data" / "dict.json"
OUT = ROOT / "web" / "data" / "related.json"
PER_TAG = 10
SKIP_CATS = {"series", "quality", "style"}


def fetch(names: list[str]) -> dict[str, list]:
    p = CACHE / "related.json"
    have: dict[str, list] = json.loads(p.read_text("utf-8")) if p.exists() else {}
    todo = [t for t in names if t not in have]
    print(f"関連タグ: 取得済み {len(names) - len(todo)} 件、新規 {len(todo)} 件", flush=True)
    for i, t in enumerate(todo):
        q = urllib.parse.urlencode({"query": t, "category": "general", "limit": 40})
        try:
            v = json.loads(get(f"{API}/related_tag.json?{q}"))
            have[t] = [[x["tag"]["name"], round(x.get("frequency") or 0, 3), round(x.get("cosine_similarity") or 0, 4)]
                       for x in v.get("related_tags", [])]
        except Exception as e:  # noqa: BLE001
            print(f"  取得失敗（あとで再実行すれば続きから取得します）: {e}", file=sys.stderr)
            break
        if i % 25 == 0:
            p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
            print(f"  {i}/{len(todo)}", flush=True)
        time.sleep(1.0)
    p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
    return have


def main():
    rows = json.loads(DICT.read_text("utf-8"))
    cat = {r[0]: r[2] for r in rows}
    key = lambda s: s.replace(" ", "_")  # noqa: E731
    names = [key(r[0]) for r in rows if r[2] not in SKIP_CATS]
    have = fetch(names)
    inv = {key(t): t for t in cat}
    # どの画像にもよく付くタグ（1girl・solo・long hair など）は、そのタグならではの関連がよほど強いときだけ出す
    common = {r[0] for r in sorted(rows, key=lambda r: -r[1])[:40]}
    out = {}
    for r in rows:
        rel = have.get(key(r[0]))
        if not rel:
            continue
        picks = []
        for name, freq, cos in rel:
            t = inv.get(name)
            if not t or t == r[0] or cat.get(t) in ("quality", "series", "character"):
                continue
            if cos < 0.1 or freq < 0.05 or (t in common and cos < 0.4):
                continue
            picks.append((cos, t))
        picks.sort(reverse=True)
        if picks:
            out[r[0]] = [t for _, t in picks[:PER_TAG]]
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"書き出しました: {OUT}  {len(out)} 件")


if __name__ == "__main__":
    main()
