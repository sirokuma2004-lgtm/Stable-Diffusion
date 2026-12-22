"""タグ辞書 web/data/dict.json を作る

元データ
- Danbooru のタグ一覧と使用件数（a1111-sd-webui-tagcomplete の danbooru.csv）
- Danbooru の Wiki（日本語の別名と、タグの分類表 tag group）

使い方:  python tools/build_dict.py   （取得したデータは tools/.cache に保存し、2回目からは再利用する）

出力の各行: [タグ, 件数, カテゴリID, 日本語名, [日本語の別名...], 成人向けなら1, 作品, 小分け]
（作品と小分けは無ければ省く。小分けがあって作品が無い行は作品を "" にする）
未成年を性的に扱う用途につながるタグは辞書に入れない（EXCLUDE）。
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dict_subs import DEFAULT, SUBS, sub_of  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(__file__).resolve().parent / ".cache"
OUT = ROOT / "web" / "data" / "dict.json"
RULES_JS = ROOT / "web" / "js" / "tagrules.js"
CSV_URL = "https://raw.githubusercontent.com/DominikDoom/a1111-sd-webui-tagcomplete/main/tags/danbooru.csv"
API = "https://danbooru.donmai.us"
UA = "Mozilla/5.0 (compatible; tag-dictionary-builder)"

MIN_GENERAL = 100     # 一般タグはこの件数以上
MIN_CHARACTER = 1000  # キャラクター
MIN_SERIES = 2000     # 作品名

# 未成年に関わるタグ。部分一致で除外する
EXCLUDE = re.compile(r"(^|[_-])(loli|lolicon|shota|shotacon|child|children|toddler|infant|baby|kindergarten|kindergartener|"
                     r"elementary|grade_school|underage|cub|randoseru|aged_down|age_difference|oppai_loli|young)([_-]|$)")

# Danbooru の tag group → このアプリのカテゴリ。上にあるものほど優先する
GROUPS = [
    ("Sexual positions", "play", 1), ("Sex acts", "play", 1), ("Simulated sex acts", "play", 1),
    ("Sex objects", "play", 1), ("BDSM and torture", "play", 1), ("Sexual attire", "clothing", 0),
    ("Pussy", "body", 1), ("Nudity", "body", 1),
    ("Hair styles", "hair", 0), ("Hair color", "hair", 0), ("Hair", "hair", 0),
    ("Eyes tags", "face", 0), ("Face tags", "face", 0), ("Makeup", "face", 0),
    ("Breasts tags", "body", 0), ("Ass", "body", 0), ("Body parts", "body", 0), ("Skin color", "body", 0),
    ("Ears tags", "body", 0), ("Wings", "body", 0), ("Shoulders", "body", 0), ("Feet", "body", 0), ("Hands", "pose", 0),
    ("Headwear", "clothing", 0), ("Legwear", "clothing", 0), ("Handwear", "clothing", 0), ("Neck and neckwear", "clothing", 0),
    ("Sleeves", "clothing", 0), ("Eyewear", "clothing", 0), ("Cultural clothing", "clothing", 0), ("Fashion style", "clothing", 0),
    ("Accessories", "clothing", 0), ("Attire", "clothing", 0), ("Prints", "clothing", 0), ("Patterns", "clothing", 0),
    ("Posture", "pose", 0), ("Gestures", "pose", 0),
    ("Holding tags", "action", 0), ("Verbs and Gerunds", "action", 0), ("Dances", "action", 0), ("Sports", "action", 0),
    ("Image composition", "composition", 0), ("Focus tags", "composition", 0),
    ("Lighting", "lighting", 0), ("Colors", "colors", 0),
    ("Backgrounds", "background", 0), ("Locations", "background", 0), ("Water", "background", 0),
    ("Flowers", "background", 0), ("Fire", "background", 0),
    ("Visual aesthetic", "style", 0), ("Artistic license", "style", 0),
    ("Character count", "subject", 0), ("People", "subject", 0), ("Jobs", "subject", 0), ("Legendary creatures", "subject", 0),
]

# 分類表にないタグを語尾で振り分ける
SUFFIX = [
    (r"_hair$|_bangs$|_braid$|ponytail|twintails|_bun$|ahoge|sidelocks", "hair"),
    (r"_eyes$|_pupils$|eyelashes|_mouth$|_smile$|blush|tears|_teeth$|tongue|_eyebrows$|_face$", "face"),
    (r"_breasts$|_ass$|_thighs$|navel|_skin$|abs$|_ears$|_tail$|_horns?$|muscular|_body$", "body"),
    (r"_shirt$|_skirt$|_dress$|_jacket$|_coat$|_uniform$|_bikini$|_swimsuit$|_hat$|_gloves$|_boots$|_shoes$|_socks$|"
     r"thighhighs|pantyhose|_ribbon$|_bow$|_necktie$|_kimono$|_apron$|_shorts$|_pants$|_hoodie$|_sweater$|_cape$|"
     r"_armor$|_earrings$|_necklace$|_choker$|hairband|hairclip|_hairpin$|_headband$|_sleeves$|_collar$|_vest$|_leotard$|"
     r"_panties$|_bra$|_lingerie$|_scarf$|_belt$|_glasses$|_mask$", "clothing"),
    (r"^holding_|ing$|ing_", "action"),
    (r"^from_|_view$|_shot$|_focus$|_angle$|_body$|close-up|cropped", "composition"),
    (r"_background$|_sky$|indoors|outdoors|_room$|_city$|_street$|_forest$|_beach$|_ocean$|_window$|_school$", "background"),
    (r"_lighting$|light$|_light_|sunlight|shadow|backlighting|lens_flare|bokeh|glowing", "lighting"),
    (r"_theme$|monochrome|greyscale|_colors?$|sepia|gradient", "colors"),
    (r"^(sky|cloud|clouds|tree|trees|grass|water|building|night|day|sun|moon|snow|rain|scenery|flower|petals|leaf|leaves|"
     r"mountain|river|lake|road|bridge|ruins|church|shrine|torii|bed|couch|chair|table|desk)$|_sky$|_clouds?$", "background"),
    (r"braid|_bangs|hair_", "hair"),
]

ADULT = re.compile(r"(^|_)(sex|penis|penises|vaginal|anal|cum|cumdrip|nipples?|areolae?|pussy|clitoris|nude|naked|"
                   r"fellatio|cunnilingus|paizuri|handjob|footjob|masturbation|orgasm|ejaculation|erection|testicles|"
                   r"censored|uncensored|mosaic_censoring|bar_censor|pubic_hair|rape|bondage|vibrator|dildo|condom|"
                   r"ahegao|after_sex|groping|nipple|spread_legs|spread_pussy|cameltoe|panties_aside|no_panties|"
                   r"topless|bottomless|completely_nude|breasts_out|implied_sex|futanari|tentacle_sex|bukkake|"
                   r"cowgirl_position|missionary|doggystyle|reverse_cowgirl_position|69|lactation|exhibitionism)(_|$)")

KANA = re.compile(r"[぀-ヿ]")
CJK = re.compile(r"[぀-ヿ㐀-鿿]")
HANGUL = re.compile(r"[가-힯]")
SIMPLIFIED = set("们发这长头脸边红绿蓝紫银黄饰带衣裤袜鞋帽镜项链戴拿举坐躺跪抱亲吻视图背景光")


def get(url: str, retries: int = 4):
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if i == retries - 1:
                raise
            print(f"  再試行 ({e})", file=sys.stderr)
            time.sleep(3 * (i + 1))


def cached_json(name: str, fn):
    p = CACHE / name
    if p.exists():
        return json.loads(p.read_text("utf-8"))
    v = fn()
    p.write_text(json.dumps(v, ensure_ascii=False), "utf-8")
    return v


def load_csv() -> list[tuple[str, int, int]]:
    p = CACHE / "danbooru.csv"
    if not p.exists():
        print("タグ一覧を取得しています…")
        p.write_bytes(get(CSV_URL))
    rows = []
    for r in csv.reader(p.open(encoding="utf-8")):
        if len(r) >= 3 and r[2].isdigit():
            rows.append((r[0], int(r[1]), int(r[2])))
    return rows


def group_members(group: str) -> list[str]:
    def fetch():
        title = "tag_group:" + group.lower().replace(" ", "_")
        body = json.loads(get(f"{API}/wiki_pages/{urllib.parse.quote(title)}.json"))["body"]
        time.sleep(0.6)
        tags = []
        for m in re.findall(r"\[\[([^\]]+)\]\]", body):
            t = m.split("|")[0].strip().lower().replace(" ", "_")
            if t and not t.startswith(("tag_group:", "list_of", "howto:", "help:")):
                tags.append(t)
        return tags
    name = "group_" + re.sub(r"\W+", "_", group.lower()) + ".json"
    try:
        return cached_json(name, fetch)
    except Exception as e:  # noqa: BLE001
        print(f"  分類表 {group} を取得できませんでした: {e}", file=sys.stderr)
        return []


def other_names(titles: list[str]) -> dict[str, list[str]]:
    p = CACHE / "other_names.json"
    have: dict[str, list[str]] = json.loads(p.read_text("utf-8")) if p.exists() else {}
    todo = [t for t in titles if t not in have]
    print(f"日本語名: 取得済み {len(titles) - len(todo)} 件、新規 {len(todo)} 件")
    for i in range(0, len(todo), 100):
        batch = todo[i:i + 100]
        q = urllib.parse.urlencode({"only": "title,other_names", "limit": 100, "search[title_comma]": ",".join(batch)})
        try:
            for w in json.loads(get(f"{API}/wiki_pages.json?{q}")):
                have[w["title"]] = w.get("other_names") or []
        except Exception as e:  # noqa: BLE001
            print(f"  取得失敗（あとで再実行すれば続きから取得します）: {e}", file=sys.stderr)
            break
        for t in batch:
            have.setdefault(t, [])
        if (i // 100) % 20 == 0:
            p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
            print(f"  {min(i + 100, len(todo))}/{len(todo)}")
        time.sleep(0.5)
    p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
    return have


# 名前の括弧書きから作品が分かるキャラ（kaga_(kancolle) など）。作品はシリーズ全体の名前にまとめる
QUALIFIER_SERIES = {
    "kancolle": "kantai_collection", "fate": "fate_(series)", "fate/extra": "fate_(series)", "fate/apocrypha": "fate_(series)",
    "fate/zero": "fate_(series)", "fate/stay_night": "fate_(series)", "blue_archive": "blue_archive", "pokemon": "pokemon",
    "umamusume": "umamusume", "genshin_impact": "genshin_impact", "arknights": "arknights", "azur_lane": "azur_lane",
    "honkai:_star_rail": "honkai:_star_rail", "fire_emblem": "fire_emblem", "kemono_friends": "kemono_friends",
    "girls'_frontline": "girls'_frontline", "girls_und_panzer": "girls_und_panzer", "granblue_fantasy": "granblue_fantasy",
    "omori": "omori", "project_moon": "project_moon", "xenoblade": "xenoblade_chronicles_(series)",
    "league_of_legends": "league_of_legends", "chainsaw_man": "chainsaw_man", "princess_connect!": "princess_connect!",
    "splatoon": "splatoon_(series)", "touhou": "touhou", "overwatch": "overwatch", "honkai_impact": "honkai_impact_3rd",
    "nier:automata": "nier_(series)", "sousou_no_frieren": "sousou_no_frieren", "neptunia": "neptune_(series)",
    "helltaker": "helltaker", "tsukihime": "tsukihime", "vocaloid": "vocaloid", "one_piece": "one_piece",
    "sao": "sword_art_online", "darling_in_the_franxx": "darling_in_the_franxx", "guilty_gear": "guilty_gear",
    "zenless_zone_zero": "zenless_zone_zero", "toaru_majutsu_no_index": "toaru_majutsu_no_index",
    "ragnarok_online": "ragnarok_online", "maidragon": "kobayashi-san_chi_no_maidragon",
    "doki_doki_literature_club": "doki_doki_literature_club", "mega_man": "mega_man_(series)", "undertale": "undertale",
    "wuthering_waves": "wuthering_waves", "hetalia": "axis_powers_hetalia", "re:zero": "re:zero_kara_hajimeru_isekai_seikatsu",
}


# 細かい作品を親の作品にまとめる（子の作品タグは辞書から外し、キャラは親に入れる）
SERIES_MERGE = [(re.compile(p), parent) for p, parent in [
    (r"^pokemon_.", "pokemon"),
    (r"^fate/", "fate_(series)"),
    (r"^final_fantasy_.", "final_fantasy"),
    (r"^fire_emblem_.|^fire_emblem:", "fire_emblem"),
    (r"^idolmaster_.|^cinderella_girls_gekijou$", "idolmaster"),
    (r"precure|^futari_wa_", "precure"),
    (r"^danganronpa_\d|^danganronpa:", "danganronpa_(series)"),
    (r"^(diamond_wa_kudakenai|phantom_blood|stardust_crusaders|steel_ball_run|stone_ocean)$", "jojo_no_kimyou_na_bouken"),
    (r"^dragon_ball_.", "dragon_ball"),
    (r"^dragon_quest_.", "dragon_quest"),
    (r"^evangelion:|^rebuild_of_evangelion$", "neon_genesis_evangelion"),
    (r"^gundam_.|^mobile_suit_gundam$|^zeta_gundam$", "gundam"),
    (r"^guilty_gear_.", "guilty_gear"),
    (r"^persona_\d", "persona"),
    (r"^splatoon_\d", "splatoon_(series)"),
    (r"^street_fighter_.", "street_fighter"),
    (r"^the_legend_of_zelda:", "the_legend_of_zelda"),
    (r"^yu-gi-oh!_.", "yu-gi-oh!"),
    (r"^xenoblade_chronicles_\d", "xenoblade_chronicles_(series)"),
    (r"^mega_man_\((classic)\)$|^mega_man_(x|zero)_", "mega_man_(series)"),
    (r"^(library_of_ruina|limbus_company|lobotomy_corporation)$", "project_moon"),
    (r"^(marvel_cinematic_universe|spider-man_\(series\)|spider-verse|x-men)$", "marvel"),
    (r"^(naruto|naruto_shippuuden|boruto:_naruto_next_generations)$", "naruto_(series)"),
    (r"^alice's_adventures_in_wonderland$", "alice_in_wonderland"),  # Danbooru での改名後の名前
    (r"^atelier_ryza", "atelier_(series)"),
    (r"^baldur's_gate_3$", "baldur's_gate"),
    (r"^bishoujo_senshi_sailor_moon_s$", "bishoujo_senshi_sailor_moon"),
    (r"^bleach:", "bleach"),
    (r"^brave_witches$", "world_witches_series"),
    (r"^cyberpunk_edgerunners$", "cyberpunk_(series)"),
    (r"^dark_souls_i$", "dark_souls_(series)"),
    (r"^inazuma_eleven(_go)?$", "inazuma_eleven_(series)"),
    (r"^kid_icarus_uprising$", "kid_icarus"),
    (r"^new_super_mario_bros", "mario_(series)"),
    (r"^nier:automata$", "nier_(series)"),
    (r"^osomatsu-san$", "osomatsu_(series)"),
    (r"^overwatch_1$", "overwatch"),
    (r"^senran_kagura_.", "senran_kagura"),
    (r"^sword_art_online:", "sword_art_online"),
    (r"^to_love-ru_darkness$", "to_love-ru"),
    (r"^toaru_kagaku_no_railgun$", "toaru_majutsu_no_index"),
    (r"^touhou_\(pc-98\)$", "touhou"),
    (r"^project_diva_\(series\)$", "vocaloid"),
]]


# 件数が MIN_SERIES に届かなくても辞書に入れる作品。キャラだけが辞書に残り、入れる作品が無かったもの。
# 値は danbooru.csv に無いときに使う件数
EXTRA_SERIES = {
    "alice's_adventures_in_wonderland": 5167, "little_red_riding_hood_(fairy_tale)": 2913, "ijiranaide_nagatoro-san": 2534,
    "frozen_(disney)": 2127, "bayonetta_(series)": 2125, "shantae_(series)": 2962, "karakai_jouzu_no_takagi-san": 2298,
    "ghost_in_the_shell": 2670, "tera_online": 1534, "tate_no_yuusha_no_nariagari": 5073, "godzilla_(series)": 2719,
    "mahou_tsukai_no_yoru": 2943, "majo_no_tabitabi": 2178, "dagashi_kashi": 1800, "amagi_brilliant_park": 1967,
    "kannagi": 1693, "boku_no_kokoro_no_yabai_yatsu": 2414, "among_us": 2146, "little_nuns_(diva)": 1907,
    "kimi_no_na_wa.": 1556, "the_ring": 1997, "ib_(kouri)": 2084, "seishun_buta_yarou": 2173, "xenosaga": 1938,
    "violet_evergarden_(series)": 1325, "kino_no_tabi": 1428, "serial_experiments_lain": 1713, "va-11_hall-a": 2189,
    "kin-iro_mosaic": 2238, "fushigi_no_umi_no_nadia": 1286, "tamako_market": 1702, "tensei_shitara_slime_datta_ken": 2513,
    "kill_me_baby": 2395,
}


COSTUME_NAME = re.compile(r"(uniform|outfit|costume|attire|garb|suit|swimsuit|armor)$")


# 手で直したカテゴリ（tools/cat_fix.tsv：タグ TAB カテゴリ）
CAT_FIX: dict[str, str] = {}
_cf = Path(__file__).with_name("cat_fix.tsv")
if _cf.exists():
    for _ln in _cf.read_text("utf-8").splitlines():
        if "\t" in _ln and not _ln.startswith("#"):
            _k, _v = _ln.split("\t", 1)
            CAT_FIX[_k.strip()] = _v.strip()


# 同じ意味のタグを1つにまとめる（子 → 親。子は親の別名として検索に残す）
TAG_MERGE = {
    "shining": "glowing", "shaking": "trembling", "chewing": "biting", "drawing sword": "unsheathing",
    "falling star": "shooting star", "dissolving": "melting", "nose ring": "nose piercing", "trolling": "teasing",
    "swing set": "swing", "holding bow (ornament)": "holding ribbon", "holding leg": "holding legs",
    "holding pan": "holding frying pan", "holding shoe": "holding footwear", "glowing hands": "glowing hand",
    "holding juice box": "holding carton", "adjusting shoe": "adjusting footwear", "mixing": "stirring",
    "recharging": "charging device", "covered piercing": "piercing through clothes", "hat writing": "headwear writing",
    "presenting tanlines": "revealing tanlines", "clutching head": "cradling head", "hanging on": "dangling",
    "marching band baton": "holding baton",
    "shoulder sash": "sash", "garter belt": "garter straps", "string panties": "side-tie panties",
    "gym shirt": "gym uniform", "tilted hat": "tilted headwear", "bow choker": "ribbon choker",
    "undone bikini": "untied bikini", "footwear ribbon": "footwear bow", "sleep mask": "eye mask",
    "cross-laced sandals": "gladiator sandals", "lace-up sleeves": "cross-laced sleeves", "bandolier": "ammunition belt",
    "torn mask": "broken mask", "floral dress": "floral print dress", "hoop skirt": "crinoline",
    "bow swimsuit": "ribbon-trimmed swimsuit",
}


def merged_series(name: str) -> str:
    for pat, parent in SERIES_MERGE:
        if pat.search(name):
            return parent
    return ""


def qualifier_series(name: str) -> str:
    m = re.search(r"_\(([^()]+)\)$", name)
    return QUALIFIER_SERIES.get(m.group(1), "") if m else ""


def char_series(chars: list[str], cache: str = "char_series", what: str = "キャラ") -> dict[str, list]:
    """タグごとに、一緒に付く作品タグ [名前, 頻度, 件数] を上位5件まで取得する。"""
    p = CACHE / f"{cache}.json"
    have: dict[str, list] = json.loads(p.read_text("utf-8")) if p.exists() else {}
    todo = [t for t in chars if t not in have and not qualifier_series(t)]
    print(f"{what}の作品: 取得済み {len(chars) - len(todo)} 件、新規 {len(todo)} 件")
    for i, t in enumerate(todo):
        q = urllib.parse.urlencode({"query": t, "category": "copyright", "limit": 5})
        try:
            v = json.loads(get(f"{API}/related_tag.json?{q}"))
            have[t] = [[x["tag"]["name"], round(x.get("frequency") or 0, 3), x["tag"].get("post_count", 0)] for x in v.get("related_tags", [])]
        except Exception as e:  # noqa: BLE001
            print(f"  取得失敗（あとで再実行すれば続きから取得します）: {e}", file=sys.stderr)
            break
        if i % 20 == 0:
            p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
            print(f"  {i}/{len(todo)}", flush=True)
        time.sleep(1.0)
    p.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
    return have


def sjis(n: str) -> bool:
    try:
        n.encode("shift_jis")
        return True
    except UnicodeEncodeError:
        return False


# 第2水準だが日本語の名前でよく使う漢字
JA_KANJI2 = set("丼亞侘儺凛剪匍匐咫喀塹奘娥尓屏峙巫彗撥攣曼枷棍棗棘檻櫻毬浣澪珀琥痙磔礫祓窩竈箋箏箒篆籠絆絣綺罠翡肛臑艤芒苺荼莢萃薇薔蟇袿襞貘賽輦釵銛鋏錣霍霖髷魄鯰麒")


def jis_level1(n: str) -> bool:
    """漢字がすべて JIS 第1水準（日本語で普段使う漢字）か"""
    for c in n:
        if "\u4e00" <= c <= "\u9fff" and c not in JA_KANJI2:
            b = c.encode("shift_jis")
            if not (0x889F <= int.from_bytes(b, "big") <= 0x9872):
                return False
    return True


TRAD = set("们发这长头脸边红绿蓝紫银黄饰带衣裤袜鞋帽镜项链戴拿举坐躺跪抱亲吻视图背景光丝裙领围护袖腿环颈尾巴兽闭张嘴肚脐珠宝衬衫齐刘海双马辫棕粉灰黑毛呆胖次牙齿翅膀靴子挑染露齿侧髮顏體裝襪麗與為這們個裡說會來們後時國學開發點樣過鏡帶頭臉邊紅綠藍銀黃飾褲鞋戲貓劍們觀眾視圖")
# 日本語の漢字でも書ける、中国語らしい言い回し
ZH_WORDS = re.compile(r"口交|月亮|面包|手持|郁金香|雪花|方格|柴郡|暗示|量杯|威浮球|口塞|的手|自己|之后|狀|状的")
NOISE = re.compile(r"イラスト|の日|化$|ロング|ショート|好き|祭り|まとめ|部$|派$|族$|集$")


MINOR_JA = re.compile(r"ロリ|ショタ|幼女|幼児|幼稚|子供|子ども|こども|児童|小学|中学|園児|JS|JC|ペド")

# 語の途中に含まれていても除外する（lolidom, toddlercon など）。lolita fashion は服装なので残す
# 語の頭でだけ見る（hololive の中の loli などを巻き込まない）
EXCLUDE_ANY = re.compile(r"(?:^|[_(-])(?:loli(?!ta)|shota|toddler|babywearing)")

# 利用者の希望で辞書に入れないタグ（派生タグも含む）
USER_EXCLUDE = {
    "anilingus", "standing_anilingus", "rusty_trombone", "oral_sandwich",
    "pegging", "you_gonna_get_raped",
    "double_penetration", "standing_double_penetration", "triple_penetration",
}
# 利用者が振り分けで「要らない」とした語（1行1語。# 以降は注釈）
USER_EXCLUDE_FILE = Path(__file__).with_name("user_exclude.txt")
if USER_EXCLUDE_FILE.exists():
    for _ln in USER_EXCLUDE_FILE.read_text("utf-8").splitlines():
        # 行頭の「# 」は見出し、「 #」以降は注釈。「#unicus (idolmaster)」のような # で始まるタグは語として読む
        _ln = re.split(r"\s#", _ln, maxsplit=1)[0].strip()
        if _ln == "#" or _ln.startswith("# "):
            continue
        if _ln:
            USER_EXCLUDE.add(_ln.replace(" ", "_"))

# よく使うのに、別名から良い日本語名が選べないタグ（手で指定）
OVERRIDE = {
    "re:zero kara hajimeru isekai seikatsu": "Re:ゼロから始める異世界生活",
    # タグ候補.pdf の言葉に合わせた名前
    "china dress": "チャイナドレス", "pirate": "海賊", "tailcoat": "燕尾服", "toga": "トーガ", "topless": "トップレス",
    "viking": "バイキング", "letterman jacket": "スタジャン", "pencil skirt": "ペンシルスカート", "ankle boots": "ショートブーツ",
    "science fiction": "SF", "tube top": "チューブトップ", "capelet": "ショートケープ", "cape": "ケープ", "sequins": "スパンコール",
    "tennis uniform": "テニスウェア", "split": "スプリット（開脚）", "dominatrix": "女王様", "ninja": "忍者", "samurai": "侍",
    "witch": "魔女", "police uniform": "警察の制服", "steampunk": "スチームパンク", "turtleneck": "タートルネック",
    "wet shirt": "濡れシャツ", "tight shirt": "スリムフィットシャツ", "tight pants": "スリムパンツ", "tight dress": "スリムフィットドレス",
    "pov": "主観視点", "from side": "横から", "from above": "上から", "from below": "下から", "demon girl": "悪魔っ娘・サキュバス",
    "pantyhose": "パンスト・ストッキング", "strapless shirt": "ストラップレスのトップ", "track pants": "トラックパンツ",
    "gym shorts": "スポーツショーツ", "torn shorts": "穴あきショートパンツ", "overcoat": "オーバーコート", "slingshot swimsuit": "スリングショット水着",
    "animal costume": "着ぐるみ（動物）", "spiked bracelet": "スパイク付きブレスレット", "licking penis": "ペニスを舐める",
    "reverse cowgirl position": "背面騎乗位", "doggystyle": "後背位", "suspended congress": "持ち上げセックス（櫓立ち）",
    "top-down bottom-up": "腰突き出し", "spooning": "側位（スプーン）", "piledriver (sex)": "まんぐり返し（パイルドライバー）",
    "facesitting": "顔面騎乗", "sitting on face": "顔面騎乗", "group sex": "集団セックス", "spitroast": "串刺し（スピットロースト）",
    "female masturbation": "女性の自慰", "panty pull": "パンツを下ろす", "panty peek": "パンツ見せ", "legs up": "脚を上げる",
    "stocks": "さらし台", "nursing handjob": "授乳手コキ", "double handjob": "両手手コキ", "deepthroat": "ディープスロート",
    "fellatio": "フェラチオ", "sheriff (western)": "保安官", "cowboy western": "西部劇（ワイルドウェスト）", "wrestler": "レスラー",
    "superhero costume": "スーパーヒーロー", "mecha musume": "メカ娘", "power armor": "パワードスーツ（ロボットの鎧）",
    "skirt suit": "スカートスーツ", "sweater dress": "ニットワンピース", "yoga pants": "ヨガパンツ", "overalls": "オーバーオール",
    "breasts": "胸", "long sleeves": "長袖", "hair ornament": "髪飾り", "holding": "持つ", "gloves": "手袋", "bow": "リボン結び",
    "male focus": "男性中心", "short sleeves": "半袖", ":d": "口を開けて笑う", "sweat": "汗", "greyscale": "グレースケール",
    "open clothes": "はだけた服", "parted lips": "少し開いた唇", "censored": "修正あり", "collared shirt": "襟付きシャツ",
    "sky": "空", "alternate costume": "別衣装", "tongue": "舌", "pussy": "女性器", "solo focus": "1人に注目", "hand up": "片手を上げる",
    "puffy sleeves": "パフスリーブ", "elbow gloves": "長手袋", "2boys": "男の子2人", "3girls": "女の子3人", "white gloves": "白手袋",
    "hair flower": "髪に花", "sex": "セックス", "twitter username": "ツイッターのユーザー名", "looking at another": "相手を見る",
    "grey background": "灰色背景", "fingerless gloves": "指ぬき手袋", "wide sleeves": "広い袖", "off shoulder": "オフショルダー",
    "open jacket": "前開きジャケット", "tears": "涙", "scarf": "マフラー・スカーフ", "arm up": "片腕を上げる", "character name": "キャラ名",
    "high heels": "ハイヒール", "grey eyes": "灰色の瞳", "hands up": "両手を上げる", "twin braids": "二本の三つ編み",
    "fingernails": "爪", "dark-skinned female": "褐色の女性", "puffy short sleeves": "半袖パフスリーブ", "mole under eye": "泣きぼくろ",
    "fur trim": "ファー飾り", "clothing cutout": "服の切り抜き", "upper teeth only": "上の歯だけ見える", "wrist cuffs": "手首のカフス",
    "bar censor": "黒線修正", "bare arms": "素腕", "border": "枠", "cum": "精液", "sword": "剣", "pubic hair": "陰毛",
    "school uniform": "制服", "1girl": "女の子1人", "1boy": "男の子1人", "huge breasts": "とても大きい胸", "nipples": "乳首",
    "dark skin": "褐色肌", "swimsuit": "水着", "grey hair": "銀髪・グレー", "black hair": "黒髪", "long hair": "ロングヘア",
    "smile": "笑顔", "twintails": "ツインテール", "open mouth": "口を開ける", "from behind": "後ろ姿", "grin": "ニヤリ",
    "flat chest": "平らな胸", "large breasts": "大きい胸", "medium breasts": "普通の胸", "small breasts": "小さい胸",
    "spread legs": "脚を開く", "1other": "人物1人", "hetero": "男女", "multiple girls": "女の子複数", "multiple boys": "男の子複数",
    "artist name": "作者名", "signature": "署名", "white background": "白背景", "simple background": "シンプル背景",
    "cowboy shot": "太ももから上", "hat": "帽子", "hair bow": "髪の蝶結びリボン", "hair ribbon": "髪のリボン", "ahoge": "アホ毛",
    "purple eyes": "紫の瞳", "purple hair": "紫髪", "2girls": "女の子2人", "sleeves past wrists": "萌え袖", "arms up": "両手を上げる",
    "looking to the side": "よそ見", "feet out of frame": "足先が切れる", "gradient background": "グラデーション背景",
    "nude": "裸", "completely nude": "全裸", "vaginal": "膣内", "penis": "ペニス", "grey eyes": "灰色の瞳", "wings": "翼",
    "censored": "修正あり", "uncensored": "無修正", "mosaic censoring": "モザイク", "pokemon (creature)": "ポケモン",
}
COLORS = {"black": "黒", "white": "白", "red": "赤", "blue": "青", "green": "緑", "yellow": "黄", "pink": "ピンク", "purple": "紫",
          "brown": "茶", "grey": "グレー", "orange": "オレンジ", "aqua": "水色", "silver": "銀", "gold": "金", "light blue": "水色",
          "dark blue": "紺", "multicolored": "多色", "striped": "ストライプ", "plaid": "チェック", "frilled": "フリル付き"}


JA_TSV = Path(__file__).resolve().parent / "ja_labels.tsv"

# 組み立てに使う基本の名詞（辞書に日本語名が無いものだけ使う）
BASE_NOUNS = {
    "footwear": "靴", "background": "背景", "nails": "ネイル", "legwear": "レッグウェア", "headwear": "かぶり物", "eyewear": "メガネ",
    "tail": "尻尾", "horns": "角", "wings": "翼", "ears": "耳", "hat": "帽子", "bow": "リボン結び", "hair": "髪", "eyes": "目",
    "sleeves": "袖", "dress": "ドレス", "skirt": "スカート", "shirt": "シャツ", "jacket": "ジャケット", "panties": "パンツ",
    "gloves": "手袋", "shorts": "ショートパンツ", "belt": "ベルト", "ribbon": "リボン", "hood": "フード", "leotard": "レオタード",
    "choker": "チョーカー", "bikini": "ビキニ", "pants": "ズボン", "collar": "襟", "neck": "首", "face": "顔", "arm": "腕",
    "arms": "腕", "hand": "手", "hands": "手", "back": "背中", "legs": "脚", "leg": "脚", "breasts": "胸", "mouth": "口",
    "head": "頭", "shoulder": "肩", "shoulders": "肩", "pupils": "瞳孔", "eye": "目", "cape": "マント", "coat": "コート",
    "boots": "ブーツ", "socks": "靴下", "kimono": "着物", "apron": "エプロン", "necktie": "ネクタイ", "bra": "ブラ",
    "swimsuit": "水着", "headband": "ヘアバンド", "hairband": "カチューシャ", "earrings": "イヤリング", "tattoo": "タトゥー",
    "flower": "花", "flowers": "花", "heart": "ハート", "star": "星", "moon": "月", "sun": "太陽", "sky": "空", "water": "水",
    "fire": "炎", "snow": "雪", "rain": "雨", "cloud": "雲", "clouds": "雲", "tree": "木", "leaf": "葉", "leaves": "葉",
    "weapon": "武器", "sword": "剣", "gun": "銃", "knife": "ナイフ", "book": "本", "cup": "カップ", "phone": "スマホ",
    "food": "食べ物", "fruit": "果物", "bag": "バッグ", "box": "箱", "bottle": "瓶", "umbrella": "傘", "fan": "扇",
    "bed": "ベッド", "chair": "椅子", "table": "テーブル", "floor": "床", "wall": "壁", "window": "窓", "door": "ドア",
    "body": "体", "skin": "肌", "lips": "唇", "teeth": "歯", "tongue": "舌", "cheek": "頬", "cheeks": "頬", "nose": "鼻",
    "ass": "お尻", "thighs": "太もも", "thigh": "太もも", "feet": "足", "foot": "足", "knees": "膝", "knee": "膝",
    "stomach": "お腹", "navel": "へそ", "chest": "胸元", "hip": "腰", "hips": "腰", "waist": "腰", "finger": "指",
    "fingers": "指", "wrist": "手首", "ankle": "足首", "forehead": "額", "chin": "あご", "hair bun": "お団子",
    "braid": "三つ編み", "uniform": "制服", "costume": "衣装", "clothes": "服", "outfit": "衣装", "armor": "鎧",
    "mask": "マスク", "glasses": "メガネ", "helmet": "ヘルメット", "crown": "王冠", "veil": "ベール", "scarf": "マフラー",
    "cat": "猫", "dog": "犬", "fox": "狐", "rabbit": "うさぎ", "wolf": "狼", "horse": "馬", "bird": "鳥", "fish": "魚",
    "bear": "熊", "mouse": "ネズミ", "cow": "牛", "pig": "豚", "tiger": "虎", "dragon": "ドラゴン", "snake": "蛇",
    "bat": "コウモリ", "butterfly": "蝶", "demon": "悪魔", "angel": "天使", "animal": "動物", "frog": "カエル", "sheep": "羊",
    "deer": "鹿", "goat": "ヤギ", "squirrel": "リス", "raccoon": "タヌキ", "monkey": "猿", "lion": "ライオン",
    "logo": "ロゴ", "symbol": "マーク", "print": "柄", "pattern": "模様", "light": "光", "lights": "ライト", "shadow": "影",
}
PREFIX = [
    ("holding ", "{}を持つ"), ("unworn ", "外した{}"), ("torn ", "破れた{}"), ("single ", "{}（1つ）"), ("two-tone ", "ツートンの{}"),
    ("see-through ", "透けた{}"), ("fur-trimmed ", "ファー付き{}"), ("lace-trimmed ", "レース付き{}"), ("polka dot ", "水玉の{}"),
    ("vertical-striped ", "縦縞の{}"), ("horizontal-striped ", "横縞の{}"), ("checkered ", "市松模様の{}"), ("glowing ", "光る{}"),
    ("spiked ", "トゲ付き{}"), ("stuffed ", "{}のぬいぐるみ"), ("no ", "{}なし"), ("multiple ", "複数の{}"), ("open ", "開いた{}"),
    ("wet ", "濡れた{}"), ("adjusting ", "{}を直す"), ("grabbing ", "{}を掴む"), ("covering ", "{}を隠す"), ("pulling ", "{}を引っ張る"),
    ("looking at ", "{}を見る"), ("sitting on ", "{}に座る"), ("standing on ", "{}の上に立つ"), ("lying on ", "{}に寝そべる"),
    ("on ", "{}の上"), ("under ", "{}の下"), ("in ", "{}の中"), ("behind ", "{}の後ろ"), ("gradient ", "グラデーションの{}"),
    ("oversized ", "大きめの{}"), ("short ", "短い{}"), ("long ", "長い{}"), ("large ", "大きい{}"), ("small ", "小さい{}"),
    ("huge ", "巨大な{}"), ("big ", "大きな{}"), ("mini ", "ミニ{}"), ("tiny ", "小さな{}"), ("alternate ", "別の{}"),
    ("broken ", "壊れた{}"), ("bloody ", "血まみれの{}"), ("shiny ", "つやのある{}"), ("sparkling ", "キラキラした{}"),
    ("transparent ", "透明な{}"), ("detached ", "取り外した{}"), ("asymmetrical ", "非対称の{}"), ("ribbed ", "リブ編みの{}"),
    ("plaid ", "チェックの{}"), ("striped ", "ストライプの{}"), ("frilled ", "フリル付き{}"), ("print ", "柄物の{}"),
    ("heart ", "ハートの{}"), ("star ", "星の{}"), ("flower ", "花の{}"), ("animal ", "動物の{}"), ("cat ", "猫の{}"),
    ("dog ", "犬の{}"), ("fox ", "狐の{}"), ("rabbit ", "うさぎの{}"), ("wolf ", "狼の{}"), ("horse ", "馬の{}"),
    ("bear ", "熊の{}"), ("mouse ", "ネズミの{}"), ("cow ", "牛の{}"), ("tiger ", "虎の{}"), ("dragon ", "ドラゴンの{}"),
    ("bird ", "鳥の{}"), ("demon ", "悪魔の{}"), ("bat ", "コウモリの{}"), ("butterfly ", "蝶の{}"), ("sheep ", "羊の{}"),
    ("fish ", "魚の{}"), ("snake ", "蛇の{}"), ("leather ", "革の{}"), ("denim ", "デニムの{}"), ("latex ", "ラテックスの{}"),
    ("metal ", "金属の{}"), ("wooden ", "木の{}"), ("paper ", "紙の{}"), ("fur ", "ファーの{}"), ("lace ", "レースの{}"),
    ("knit ", "ニットの{}"), ("sleeveless ", "ノースリーブの{}"), ("strapless ", "ストラップレスの{}"), ("hooded ", "フード付き{}"),
    ("cropped ", "丈の短い{}"), ("high-waist ", "ハイウエストの{}"), ("pleated ", "プリーツの{}"), ("tight ", "ぴったりした{}"),
    ("loose ", "ゆるい{}"), ("partially ", "部分的に{}"), ("implied ", "{}（暗示）"), ("spoken ", "{}（吹き出し）"),
    ("hand on ", "{}に手を置く"), ("hands on ", "{}に両手を置く"), 
]
SUFFIX_JA = [
    (" print", "{}柄"), (" ornament", "{}の飾り"), (" (cosplay)", "{}のコスプレ"), (" background", "{}背景"),
    (" uniform", "{}の制服"), (" costume", "{}の衣装"), (" tattoo", "{}のタトゥー"), (" earrings", "{}のイヤリング"),
    (" pull", "{}を引っ張る"), (" lift", "{}めくり"), (" grab", "{}を掴む"), (" focus", "{}にフォーカス"), (" logo", "{}のロゴ"),
    (" symbol", "{}のマーク"), (" girl", "{}娘"), (" boy", "{}の男の子"), (" ears", "{}耳"), (" tail", "{}の尻尾"),
    (" horns", "{}の角"), (" wings", "{}の翼"), (" hat", "{}の帽子"), (" pupils", "{}の瞳孔"), (" (object)", "{}"),
    (" (food)", "{}"), (" (animal)", "{}"), (" (plant)", "{}"), (" (flower)", "{}"), (" (weapon)", "{}"), (" (clothing)", "{}"),
    (" trim", "{}の縁取り"), (" removed", "{}を外す"), (" between breasts", "胸の間に{}"),
]


def compose(name: str, labels: dict[str, str]) -> str:
    for en, jp in sorted(COLORS.items(), key=lambda x: -len(x[0])):
        if name.startswith(en + " "):
            base = labels.get(name[len(en) + 1:])
            if base:
                return f"{jp}{base}" if len(jp) <= 2 or jp.endswith(("付き", "色")) else f"{jp}の{base}"
    for pre, tmpl in PREFIX:
        if name.startswith(pre) and labels.get(name[len(pre):]):
            return tmpl.format(labels[name[len(pre):]])
    for suf, tmpl in SUFFIX_JA:
        if name.endswith(suf) and labels.get(name[:-len(suf)]):
            return tmpl.format(labels[name[:-len(suf)]])
    m = re.fullmatch(r"(.+) on (.+)", name)
    if m and labels.get(m[1]) and labels.get(m[2]):
        return f"{labels[m[2]]}に{labels[m[1]]}"
    m = re.fullmatch(r"(.+) and (.+)", name)
    if m and labels.get(m[1]) and labels.get(m[2]):
        return f"{labels[m[1]]}と{labels[m[2]]}"
    return ""


def japanese(names: list[str], first: bool = False) -> tuple[str, list[str]]:
    """別名から、表示名と検索用の日本語を選ぶ"""
    ja = []
    for n in names:
        n = n.replace("_", " ").strip()
        if MINOR_JA.search(n):
            continue
        if not n or HANGUL.search(n) or not CJK.search(n) or re.search(r"[A-Za-z]{3,}", n):
            continue
        if any(c in SIMPLIFIED for c in n) or any(c in TRAD for c in n) or not sjis(n):
            continue  # 中国語とみられる
        if not KANA.search(n) and (not jis_level1(n) or ZH_WORDS.search(n)):
            continue  # 漢字だけで、日本語ではあまり使わない字を含む（中国語の可能性が高い）
        if n not in ja:
            ja.append(n)

    def score(n: str) -> float:
        s = len(n)
        if NOISE.search(n):
            s += 6
        if re.fullmatch(r"[\u3040-\u309f]+", n):
            s += 3  # ひらがなだけの表記は避ける
        if not KANA.search(n):
            s += 2.5  # 漢字だけの表記は中国語の可能性が残るので、カナを含む表記を優先する
        return s
    cand = [n for n in ja if 2 <= len(n) <= 12] or ja
    if first and ja:
        # キャラクター・作品は、先頭に登録された正式名を使う（後ろの方は愛称やカップリング名が多い）
        label = ja[0]
        return label, [n for n in ja[1:] if len(n) <= 16][:4]
    label = min(cand, key=lambda n: (score(n), ja.index(n))) if cand else ""
    rest = [n for n in ja if n != label and len(n) <= 16][:4]
    return label, rest


def main():
    CACHE.mkdir(exist_ok=True)
    rows = load_csv()
    pick = []
    for name, cat, count in rows:
        if EXCLUDE.search(name) or EXCLUDE_ANY.search(name):
            continue
        if (cat == 0 and count >= MIN_GENERAL) or (cat == 4 and count >= MIN_CHARACTER) or (cat == 3 and count >= MIN_SERIES):
            pick.append((name, cat, count))
    have = {n for n, c, _ in pick if c == 3}
    csv_count = {n: k for n, c, k in rows if c == 3}
    pick += [(n, 3, csv_count.get(n, k)) for n, k in EXTRA_SERIES.items() if n not in have]
    pick.sort(key=lambda x: -x[2])
    print(f"対象: {len(pick)} 件")

    gcat: dict[str, str] = {}
    gadult: set[str] = set()
    for group, cid, adult in GROUPS:
        for t in group_members(group):
            gcat.setdefault(t, cid)
            if adult:
                gadult.add(t)

    names = other_names([p[0] for p in pick])
    sub_fix: dict[str, str] = {}  # cat_fix.tsv で「カテゴリ/小分け」と指定した語

    out = []
    for name, cat, count in pick:
        if cat == 4:
            cid = "character"
        elif cat == 3:
            cid = "series"
        else:
            cid = gcat.get(name, "")
            if not cid:
                for pat, c in SUFFIX:
                    if re.search(pat, name):
                        cid = c
                        break
        adult = 1 if (name in gadult or ADULT.search(name)) else 0
        if adult and cid in ("", "action", "pose"):
            cid = "play" if cid in ("", "action") else cid
        label, alias = japanese(names.get(name, []), first=cat in (3, 4))
        en = name.replace("_", " ") if len(name) > 3 else name
        fix = CAT_FIX.get(en, "")
        cid, _, sub = (fix or cid or "other").partition("/")
        if sub:
            sub_fix[en] = sub
        out.append([en, count, cid or "other", label, alias, adult])

    # 手で付けた日本語名（OVERRIDE と tools/ja_labels.tsv）を優先する
    manual = dict(OVERRIDE)
    if JA_TSV.exists():
        tsv = {}
        for line in JA_TSV.read_text("utf-8").splitlines():
            if "\t" in line and not line.startswith("#"):
                en, jp = line.split("\t", 1)
                if jp.strip():
                    tsv[en.strip()] = jp.strip()  # 同じ語は後の行が勝つ（訂正を追記できる）
        for en, jp in tsv.items():
            manual.setdefault(en, jp)
    for r in out:
        if r[0] in manual:
            if r[3] and r[3] != manual[r[0]] and r[3] not in r[4]:
                r[4] = [r[3]] + r[4][:3]
            r[3] = manual[r[0]]

    # 日本語名の無いタグは、部品の日本語名から組み立てる（例: holding sword → 剣を持つ）
    labels = {r[0]: r[3] for r in out if r[3]}
    labels.update({k: v for k, v in BASE_NOUNS.items() if k not in labels})
    for _ in range(4):
        changed = False
        for r in out:
            if r[3]:
                continue
            jp = compose(r[0], labels)
            if jp:
                r[3] = labels[r[0]] = jp
                changed = True
        if not changed:
            break

    # キャラクターに作品を付ける（いちばんよく一緒に付く作品）
    def sp(n: str) -> str:
        return n.replace("_", " ") if len(n) > 3 else n
    all_series = {sp(n) for n, c, _ in pick if c == 3}
    gone_series = {s for s in all_series if s.replace(" ", "_") in USER_EXCLUDE or s in USER_EXCLUDE}
    cs = char_series([n for n, c, _ in pick if c == 4])
    dropped = 0
    # 作品の衣装（その作品の絵にほぼ必ず付く服装）も作品に付ける。作品の中に出し、服装の一覧からは外す
    cos = char_series([r[0].replace(" ", "_") for r in out if r[2] == "clothing"], "costume_series", "服装")
    costumes = 0
    for r in out:
        r.append("")
        if r[2] == "clothing":
            q = qualifier_series(r[0].replace(" ", "_"))
            # 一般的な服（モブキャップ・下駄など）は東方などに偏っていても衣装にしない。
            # 「〜の制服」「〜の水着」のような名前で、ほぼその作品にしか付かないものだけ
            cands = [(sp(merged_series(n) or n), f) for n, f, _ in cos.get(r[0].replace(" ", "_"), [])
                     if n != "original" and f >= 0.9] if COSTUME_NAME.search(r[0]) else []
            best = sp(q) if q else (max(cands, key=lambda x: x[1])[0] if cands else "")
            if best in gone_series:
                r[6] = None  # 消した作品の衣装は一緒に消す
                dropped += 1
            elif best in all_series:
                r[6] = best
                costumes += 1
            continue
        if r[2] != "character":
            continue
        q = qualifier_series(r[0].replace(" ", "_"))
        if q and sp(q) in all_series:
            best = sp(q)
        else:
            cands = [(sp(n), f, pc) for n, f, pc in cs.get(r[0].replace(" ", "_"), []) if sp(n) in all_series and f >= 0.3]
            if not cands:
                continue
            # 頻度がほぼ同じなら、件数の多い＝シリーズ全体の作品にまとめる（ポケモンSV より ポケモン）
            top = max(f for _, f, _ in cands)
            best = max((c for c in cands if c[1] >= top - 0.05), key=lambda x: x[2])[0]
        best = sp(merged_series(best.replace(" ", "_")) or best)
        if best in gone_series:
            # 消した作品でも、残した作品にもほぼ必ず付くキャラはそちらに入れる（崩壊シリーズ→崩壊3rd など）
            alt = [(sp(n), f, pc) for n, f, pc in cs.get(r[0].replace(" ", "_"), [])
                   if sp(n) in all_series and sp(n) not in gone_series and f >= 0.9 and not merged_series(n)]
            if alt:
                best = max(alt, key=lambda x: x[1])[0]
        if best in gone_series:
            r[6] = None  # 作品を消したキャラは一緒に消す
            dropped += 1
        else:
            r[6] = best
    print(f"作品の衣装: {costumes} 件、作品を消したため外したキャラ・衣装: {dropped} 件")

    # 利用者が外した語は、日本語名の組み立てに使ったあとで取り除く
    out = [r for r in out if not (r[2] == "series" and merged_series(r[0].replace(" ", "_")) not in ("", r[0].replace(" ", "_")))]
    byname = {r[0]: r for r in out}
    for child, parent in TAG_MERGE.items():
        if child in byname and parent in byname:
            al = byname[parent][4]
            for x in (child, byname[child][3]):
                if x and x not in al and x != byname[parent][3]:
                    al.append(x)
    out = [r for r in out if not (r[0] in TAG_MERGE and TAG_MERGE[r[0]] in byname)]
    out = [r for r in out if r[6] is not None and r[0].replace(" ", "_") not in USER_EXCLUDE and r[0] not in USER_EXCLUDE]
    # カテゴリの中の小分け（tools/dict_subs.py）。作品の衣装は作品の中に出すので付けない
    for r in out:
        sub = "" if r[6] else (sub_fix.get(r[0]) or sub_of(r[0], r[2]))
        if sub:
            r.append(sub)
        elif not r[6]:
            r.pop()  # 作品も小分けも無い行は6要素のまま

    OUT.parent.mkdir(parents=True, exist_ok=True)
    # 辞書に無いタグの置き場所をアプリ側で見当づけるため、同じ規則を渡す
    rules = {"suffix": SUFFIX, "subs": {c: [[n, r.pattern] for n, r in v] for c, v in SUBS.items()}, "default": DEFAULT}
    RULES_JS.write_text("// tools/build_dict.py が書き出す。手で直さず tools/dict_subs.py を直す\nwindow.TAG_RULES = "
                        + json.dumps(rules, ensure_ascii=False) + ";\n", "utf-8")
    OUT.write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out) + "\n]\n", "utf-8")
    labeled = sum(1 for r in out if r[3])
    print(f"書き出しました: {OUT}  {len(out)} 件（日本語名あり {labeled} 件, 成人向け {sum(r[5] for r in out)} 件）")


if __name__ == "__main__":
    main()
