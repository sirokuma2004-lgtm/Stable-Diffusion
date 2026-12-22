"""辞書のカテゴリの中を小分けにする規則（build_dict.py から使う）

カテゴリごとに [(小分けの名前, 英語タグに当てる正規表現), ...] を上から順に試し、
最初に当たった小分けに入れる。どれにも当たらなければ最後の DEFAULT に入れる。
個別に直すときは tools/cat_fix.tsv に「タグ TAB カテゴリ/小分けの名前」と書く。
画面での並び順は web/js/tags.js の各カテゴリの subs と同じにする。
"""
from __future__ import annotations

import re

_ = re.compile

SUBS: dict[str, list[tuple[str, re.Pattern]]] = {
    "clothing": [
        ("水着", _(r"swimsuit|bikini|tankini|swim briefs|wetsuit|shell bikini|sling bikini")),
        ("下着", _(r"panties|\bbra\b|bra$|lingerie|thong|g-string|boxers|briefs|jockstrap|pasties|maebari|babydoll|camisole|"
                 r"chemise|petticoat|bloomers|garter straps|underwear|sarashi|fundoshi|nightgown|negligee|bustier|strapless bra")),
        ("鎧", _(r"armor|armour|muneate|\bkote\b|gorget|shin guards|knee pads?|pauldron|gauntlets|power armor|leg armor|arm armor")),
        ("帽子・頭", _(r"\bhat\b|hat$|\bcap\b|beret|beanie|helmet|\bhelm\b|crown|tiara|circlet|diadem|^hood$|\bveil\b|headdress|"
                    r"headpiece|headwear|turban|hachimaki|bonnet|kabuto|jingasa|eboshi|ajirogasa|mitre|\bcoif\b|ushanka|papakha|"
                    r"\bkepi\b|bicorne|tricorne|fedora|deerstalker|nightcap|guanmao|dalachi|head wreath|earmuffs|ear covers|"
                    r"tam o' shanter|head chain|visor")),
        ("脚・靴", _(r"thighhighs|kneehighs|pantyhose|socks|legwear|boots|shoes|heels|sandals|sneakers|loafers|slippers|footwear|"
                   r"flip-flops|\bgeta\b|zouri|\btabi\b|okobo|uwabaki|pumps|\bflats\b|crocs|converse|high tops|leg warmers|fishnets|"
                   r"thigh strap|thighlet|ankle|toe ring|barefoot sandals|bobby socks|thighband|stiletto|tutu shoes|ballet slippers")),
        ("手袋・袖", _(r"gloves?\b|mittens|sleeve|arm warmers|wrist|bracer|arm guards|armlet|arm garter|oven mitts|baseball mitt|cuffs")),
        ("制服・コスチューム", _(r"uniform|costume|\bmaid\b|^maid|miko|\bnun\b|nurse|playboy bunny|bunnysuit|cheerleader|santa|kigurumi|"
                          r"idol clothes|superhero|serafuku|gakuran|waitress|priest|police|military|sailor|pilot suit|employee|"
                          r"chef|showgirl|harem outfit|wrestling outfit|lab coat|kogal|amesuku|jersey maid|saiyan armor|"
                          r"metamoran|fatui|team rocket|cosplay")),
        ("和装・民族衣装", _(r"kimono|yukata|hakama|japanese clothes|\bobi|haori|furisode|hanfu|chinese clothes|china dress|"
                       r"tangzhuang|hanbok|korean clothes|ao dai|dirndl|german clothes|arabian clothes|egyptian|greco|greek clothes|"
                       r"ainu|\bkesa\b|happi|hanten|tasuki|chinese knot|usekh")),
        ("ファッション系統", _(r"lolita|gothic|goth fashion|punk|streetwear|jirai kei|yume kawaii|ouji fashion|^casual$|formal clothes|"
                        r"^fashion$|steampunk|cowboy western|biker clothes|matching outfits")),
        ("ドレス・全身", _(r"dress\b|gown|leotard|bodysuit|jumpsuit|overalls|romper|bodystocking|unitard|\bsuit\b|tuxedo|tailcoat|"
                       r"bikesuit|diving suit|track suit|apron|kimono")),
        ("ボトムス", _(r"skirt|shorts|pants|jeans|buruma|leggings|trousers|chaps|sarong|pelvic curtain|loincloth")),
        ("トップス", _(r"shirt|blouse|sweater|hoodie|jacket|coat\b|vest|cardigan|tank top|crop top|tube top|\btop\b|cape\b|capelet|"
                    r"cloak|poncho|blazer|tunic|tabard|shrug|robe|pajamas|jersey|sukajan|corset|underbust|waistcoat|surcoat|"
                    r"turtleneck|hood")),
        ("アクセサリー", _(r"necklace|choker|collar$|^(fur|spiked|belt|metal|heart|fur-trimmed) collar|necktie|bowtie|\bbow\b|ribbon|"
                     r"scarf|earring|earclip|\bring\b|jewel|\bgem\b|pendant|brooch|glasses|eyewear|goggles|sunglasses|monocle|"
                     r"pince-nez|mask|eyepatch|headphones|headset|earphones|earpiece|watch|belt|badge|\bbell\b|tassel|\bsash\b|"
                     r"amulet|medallion|bracelet|bindi|bandaid|bandage|harness|lanyard|dog tags|whistle|chain|feather boa|"
                     r"stole|shawl|fanny pack|plume|pentacle|tie clip|bolo tie|cross tie|neck ruff|aiguillette|lapel pin|"
                     r"gun sling|fake (animal ears|tail|wings)|animal ear hairband|bespectacled|neck ring|buckle|bead|"
                     r"ear protection|ear covers|bow$|bows$|wedding ring|o-ring thigh|shoulder belt|bridal")),
        ("柄・形・素材", _(r"print|pattern|polka|striped|plaid|camouflage|houndstooth|\blace\b|frill|-trimmed|trim\b|see-through|"
                      r"latex|cutout|backless|sideless|strapless|off-shoulder|off shoulder|halter|v-neck|neckline|highleg|"
                      r"lowleg|zipper|button|pocket|drawstring|gathers|lapels|double-breasted|collar|seigaiha|asa no ha|"
                      r"sayagata|yagasuri|egasumi|meandros|sakuramon|kikumon|honeycomb|vertical stripe|o-ring|criss-cross|"
                      r"cross-laced|lace-up|layered|sleeveless|shiny|fur\b|center opening|crotchless|breastless|virgin")),
    ],
    "hair": [
        ("髪の仕草", _(r"adjusting|hand in|hands in|holding|grabbing|playing with|brushing|tying|cutting|drying|washing|smelling|"
                    r"kissing hair|biting hair|twirling|tucking|ruffling|braiding|hair flip|hairdressing|bunching|behind ear|"
                    r"hair in (own|another's) mouth|hair lift|hair censor|over (breasts|one breast|crotch)|hand in own hair")),
        ("ヒゲ", _(r"beard|mustache|stubble|goatee|facial hair|balding|\bbald\b")),
        ("髪飾り", _(r"ornament|ribbon|\bbows?\b|hairband|hairclip|hair tie|scrunchie|kanzashi|hair stick|bun cover|hair bell|"
                   r"hair bobbles|ponytail holder|hairpin|headband|hair net|hair scarf|hair beads|hairpods|hair tubes|"
                   r"hair rings|hair extensions|wig|hair branch|bandage on hair|food on hair|hair through")),
        ("前髪・横髪・アホ毛", _(r"bangs|sidelock|ahoge|antenna|hair intakes?|hair over (one eye|eyes|face|mouth)|widow's peak|"
                          r"between eyes|parted|\bpart\b|curtained|hair flaps|lone nape|eyes visible|ears visible|"
                          r"hair around ear|hair on horn|blush visible|behind eyewear")),
        ("長さ", _(r"^(very |absurdly )?(long|short|medium) hair$|^very short hair$|hair length")),
        ("色・質感", _(r"colored|streak|gradient|multicolored|split-color|inner|tips|roots|dyed|\bdye\b|wet hair|glowing hair|fiery|"
                   r"crystal|liquid|starry|translucent|wavy hair|curly hair|straight hair|messy|fluffy|floating hair|spread out|"
                   r"big hair|spotted|polka|striped hair|patterned|hair color|bouncing|expressive|living|prehensile|"
                   r"tentacle|plant hair|mechanical|cable|cloud hair|feather hair|food-themed hair|heart hair|flower-shaped|"
                   r"pointy hair|impossible|blood in hair|hair tattoo|severed|detached|tall hair|hair (down|up|undone)|"
                   r"half undone|pulled back|slicked|hair weapon|hair tuft")),
    ],
    "face": [
        ("顔の仕草", _(r"hand|finger|thumb|covering|wiping|rubbing|shading eyes|facepalm|applying|brushing teeth|fan (over|to)|"
                    r"pushing face|pie in face|in the face|looking through own legs|sword in front|veil over|hat over|"
                    r"hair over face|tongue grab")),
        ("メイク・顔の飾り", _(r"makeup|lipstick|eyeshadow|eyeliner|mascara|rouge|lipgloss|glitter|facepaint|face jewel|marking|"
                         r"sticker on face|bandaid|bandage|gauze|scar|mole|stitched|dirty face|blood|wet face|food on face|"
                         r"paint splatter|hikimayu|piercing|tattoo|bindi|smiley face")),
        ("赤面・涙", _(r"blush|tears|sobbing|nosebleed|crying|pale|sweat|drool")),
        ("視線", _(r"^looking|eye contact|sideways glance|staring|glaring|averting|upturned eyes|downcast|downturned")),
        ("目・瞳・眉", _(r"eye|pupil|tsurime|tareme|jitome|sanpaku|sclera|eyelash|eyebrow|brow\b|sharingan|byakugan|rinnegan|"
                     r"heterochromia|one-eyed|half-closed|wide-eyed|squinting|<o> <o>|blind")),
        ("口・歯", _(r"mouth|lips|teeth|tooth|fang|tongue|^:|^;|^>|^xd$|pout|puffy cheeks|cheek|smirk|chewing|food in|"
                   r"in mouth|grimace|akanbe|nose")),
    ],
    "body": [
        ("脱衣・はだけ", _(r"nude|naked|topless|bottomless|^no (bra|panties|pants|shirt)|undress|lift|pull\b|tug|aside|slip|"
                       r"open clothes|^bare |pantyshot|midriff|zettai ryouiki|covering|unbutton|unzip|wedgie|clothes|towel|"
                       r"strap|downblouse|peek|clothed|untying|wringing|panty|presenting|breasts out|one breast out|"
                       r"flying button|bursting|undersized|impossible shirt|taut shirt|framed breasts|jacket on shoulders|"
                       r"hood down|sleeves (rolled|pushed)")),
        ("人外パーツ", _(r"\bears?\b|horns?\b|wings?\b|tail\b|halo|joints|mechanical|metal skin|see-through body|patchwork|"
                      r"missing limb|extra hands|ear wiggle|ears down|cable tail")),
        ("体毛", _(r"(pubic|armpit|chest|leg|arm|navel|back|ass|body|alternate body) hair")),
        ("性器", _(r"penis|pussy|vulva|clitoris|erection|cameltoe|cleft of venus|groin|testicles|perineum|cervix|phimosis")),
        ("胸", _(r"breast|boob|cleavage|nipple|areola|flat chest|bust|chest\b(?! hair)")),
        ("体型・肌", _(r"skin|\btan|curvy|plump|muscular|\babs\b|skinny|slim|wide hips|huge ass|narrow waist|long legs|thick arms|"
                    r"big belly|obliques|linea alba|albino|scar|piercing|tattoo|nail|steaming|blush|mole|pale|dark-skinned|"
                    r"toned|sweat|shiny")),

        ("足", _(r"feet|foot|soles|toes?\b|barefoot|tiptoes|pigeon-toed")),
    ],
    "pose": [
        ("ふたりのポーズ", _(r"another's|another\b|^hug$|hug from|group hug|waist hug|princess carry|piggyback|back-to-back|"
                       r"face-to-face|heads together|cheek-to-|forehead-to-|noses touching|belly-to-|shoulder-to-|"
                       r"arm around|arms around|locked arms|arm hug|sitting on (person|lap|shoulder|head)|\bduo\b|high five|"
                       r"fist bump|pinky swear|headpat|tiptoe kiss|over the knee|leg lock|cheek-to-breast|patting back|"
                       r"carry me|arm on another")),
        ("ジェスチャー・決めポーズ", _(r"^v$|^w$|double v|v over|v arms|w arms|middle w|gyaru v|inward v|ok sign|thumbs up|pointing|"
                              r"salute|finger|heart hands|heart arms|claw pose|paw pose|shushing|beckoning|fist|"
                              r"shadow puppet|kuji-in|money gesture|fig sign|horns pose|ghost pose|waving|open hands?$|"
                              r"clenched|index|steepled|palm-fist|airplane arms|henshin|victory|jojo|ojou-sama|dojikko|"
                              r"kongou|t-pose|a-pose|superhero landing|tsuki ni|inugami|idle animation|battoujutsu|"
                              r"fighting stance|flexing|shrugging|bowing|curtsey|hat tip|symmetrical hand")),
        ("姿勢", _(r"sitting|standing|lying|kneeling|squatting|seiza|wariza|yokozuwari|all fours|^on (back|stomach|side|one knee)|"
                 r"leaning|reclining|bent over|arched|bent back|floating|midair|flying|walking|running|jumping|falling|crawling|"
                 r"handstand|bridge|fetal|slouching|contrapposto|crouch|hopping|pouncing|balancing|spread eagle|lotus|"
                 r"cowering|faceplant|twisted torso|head (tilt|back|down)|fidgeting|indian style|butterfly|figure four|"
                 r"hugging own legs|knees to chest|pigeon pose|bear position|body bridge|stretching|carrying|split")),
        ("脚", _(r"\blegs?\b|knees?\b|feet|foot|ankles|tiptoe|pigeon-toed|bowlegged")),
        ("腕・手", _(r"\barms?\b|hands?\b|reaching|outstretched|clasped|interlocked|head rest|head on hand|chin|adjusting|"
                   r"pinching|over shoulder|under arm|holding|cheek|forehead|own")),
    ],
    "action": [
        ("動き", _(r"^(walking|walking away|running|jumping|flying|floating|midair|falling|crawling|hopping|pouncing|stretching|"
                 r"dancing|spinning|rolling|climbing|fleeing)$")),
        ("向き・座る・もたれる", _(r"^facing|^turning head|^sitting|^leaning|^lying on|^on railing|walking away")),
        ("持つ", _(r"^holding|dual wielding|between fingers|hugging (doll|book)|^carrying(?! person)")),
        ("食べる・飲む", _(r"\beat|drink|feeding|cooking|baking|food|chewing|sharing food|swallowing|pouring|smoking|grilling|icing|"
                       r"chocolate making|stomach growling|blowing smoke|spilling")),
        ("水・お風呂", _(r"bath|wading|swimming|splashing|diving|surfing|drown|water|liquid|sinking|dripping")),
        ("ふれあい", _(r"kiss|hug|petting|poking|pinching|tickling|teasing|flirting|cuddling|comforting|protecting|another|"
                    r"giving|incoming|offering hand|guiding hand|whispering|slapping|hitting|bullying|chasing|arguing|"
                    r"on person|carrying person|lifting person|clinging|dating|wedding|cheering|neckwear grab|grabbing from behind|"
                    r"viewer holding|presenting|imitating|misunderstanding|against railing")),
        ("戦い・スポーツ", _(r"battle|fight|aiming|firing|unsheath|slash|throwing|punch|kick|attack|reload|casing|smoking barrel|"
                       r"wrestling|boxing|martial|dodging|blocking|powering|casting spell|exercis|training|sports|soccer|tennis|"
                       r"volleyball|gymnastics|yoga|skating|skateboard|weightlifting|track and field|racing|ballet|dancing|"
                       r"riding|driving|horseback|swing|climbing|drawing bow|wielding|fleeing|stomping|crushing|squeezing|"
                       r"throwing knife|theft|breaking|flying kick|catching|bouncing|spinning|rolling")),
        ("感情・反応", _(r"crying|tearing up|trembling|heavy breathing|moaning|laughing|shouting|yawning|sneezing|sweating|twitching|"
                     r"imagining|dreaming|remembering|vomiting|bleeding|dying|melting|fading|glowing|burning|flailing|"
                     r"shaking head|giving up|struggling|spitting|whistling|scratching|wiping sweat|nervous|mind control|"
                     r"flying teardrops|biting own|licking lips|tail wagging")),
    ],
    "play": [
        ("体位", _(r"position|missionary|doggystyle|cowgirl|on top|^on side$|standing sex|sex from behind|prone bone|mating press|"
                 r"^folded$|spooning|suspended congress|upright straddle|full nelson|piledriver|spitroast|^69$|"
                 r"top-down bottom-up|standing missionary|^mounting$|reach-around|amazon")),
        ("体液・事後", _(r"cum|ejaculat|orgasm|^after |afterglow|pussy juice|squirt|overflow|^facial$|stomach bulge|inflation|"
                      r"impregnation|x-ray|cross-section|gaping|torogao|ahegao|fucked silly|mind break|used condom|"
                      r"condom left|clothed after")),
        ("自慰・道具", _(r"masturbat|vibrator|dildo|hitachi|tenga|lotion|lube|condom|strap-on|sex machine|insertion|aphrodisiac|"
                      r"table humping|ofuda")),
        ("口・手・胸での行為", _(r"fellatio|oral|cunnilingus|lick|handjob|footjob|paizuri|buttjob|thigh sex|irrumatio|deepthroat|"
                          r"suck|kissing penis|testicle|glansjob|breast smother|sitting on face|grinding|frottage|humping|"
                          r"crotch rub|tribadism|smelling|:>=|penis milking|panties on penis")),
        ("シチュエーション", _(r"rape|incest|netorare|cheating|public|exhibitionism|voyeurism|caught|walk-in|chikan|molestation|"
                        r"prostitution|stealth|femdom|sadism|masochism|bestiality|guro|ryona|group sex|orgy|threesome|"
                        r"teamwork|happy sex|rough sex|emotionless|clothed|implied|sex ed|coaching|selfcest|twincest|"
                        r"bisexual|nyotaimori|wakamezake|dogeza|glory|male penetrated|size difference|forced|denial|"
                        r"surrounded|body writing|censored|naked")),
    ],
    "composition": [
        ("注目", _(r"focus$|focus\b")),
        ("画角・範囲", _(r"full body|upper body|lower body|cowboy shot|portrait|close-up|wide shot|head only|cropped|out of frame|"
                      r"feet out|foot out|head out")),
        ("アングル・視点", _(r"^from |pov|dutch angle|straight-on|three quarter view|foreshortening|perspective|fisheye|"
                       r"vanishing point|isometric|sideways|under shot|dollhouse view|panorama|viewfinder|"
                       r"partially underwater")),
        ("人数・並び", _(r"^solo|no humans|everyone|lineup|group picture|odd one out|multiple views|variations|polar opposites|"
                      r"opposing sides|group profile")),
        ("形式・枠", _(r"comic|koma|cover|border|letterboxed|pillarboxed|^logo$|\(medium\)|postcard|album|chart|diagram|"
                     r"floorplan|stats|icon|tegaki|fake |image macro|cut-in|inset|collage|rounded corners|trim marks|"
                     r"split crop|zoom layer|tachi-e|character single|panels|reference sheet|outside border")),
        ("修正・作画の崩れ", _(r"censor|bad |artistic error|typo|ranguage|^quality$")),
    ],
    "style": [
        ("年代", _(r"\d{4}s")),
        ("線・塗り・技法", _(r"lineart|halftone|hatching|screentones|dithering|ben-day|blending|painterly|outline|"
                       r"faux traditional|sketch|film grain")),
    ],
    "props": [
        ("食べ物・食器", _(r"pudding|dumpling|spring onion|bun$|japari|food|drinking glass|straw|cooking pot|frying pan|"
                       r"mixing bowl|cutting board")),
        ("身だしなみ・化粧", _(r"cosmetic|lipstick|comb|hair brush|hair dryer|mirror|makeup|nail polish|shampoo|compact|vanity|"
                         r"hair rollers|straightener|curling iron|handkerchief")),
        ("スポーツ・遊び", _(r"ball|bat$|racket|golf|cue stick|paddle|card|chess|fishing|hoop|vaulting|wading pool")),
        ("家具・家電", _(r"table|chair|lamp|railing|light|machine|booth|mailbox|steering|picture frame|scroll|hanging plant|"
                     r"cart|basket|scale")),
    ],
    "subject": [
        ("人数", _(r"^\d|multiple|crowd|people|^solo")),
        ("人外・種族", _(r"elf|demon|monster|ghost|\boni\b|dragon|doll|angel|fairy|vampire|giant|mermaid|kitsune|jiangshi|zombie|"
                      r"lamia|orc|slime|goblin|spirit|youkai|werewolf|undead|minotaur|mummy|valkyrie|pegasus|wyvern|kappa|"
                      r"phoenix|shinigami|dullahan|mimic|seraph|yuki onna|golem|tiefling|griffin|ogre|satyr|sphinx|"
                      r"elemental|cupid|clone|monster girl|witch")),
    ],
    "background": [
        ("無地・模様", _(r"(simple|white|black|gradient|blurry|patterned|two-tone|transparent|\w+) background$|sunburst")),
        ("舞うもの", _(r"^falling|flying paper|petals|confetti|bubbles")),
        ("自然・空", _(r"scenery|nature|landscape|snow|\brain|sky|star|cloud|sun|moon|spring|summer|autumn|winter|forest|beach|ocean|"
                     r"mountain|river|field|flower|tree|blossoms|water|horizon")),
    ],
    "lighting": [
        ("光の効果", _(r"bloom|caustics|flare|rays|bokeh|scattering|overexposure|glow|sparkle|volumetric")),
    ],
    "quality": [("解像度", _(r"\dk\b|res$|resolution"))],
    "negative": [
        ("文字・透かし", _(r"text|watermark|signature|logo|username|name")),
        ("人体の破綻", _(r"anatomy|hand|finger|digit|limb|neck|proportion|face|deform|disfigur|mutat|ugly")),
        ("構図の失敗", _(r"crop|frame|error")),
        ("成人向けを避ける", _(r"nsfw|nude|nipple")),
    ],
    "other": [
        ("設定・パロディ", _(r"genderswap|personification|humanization|enmaided|adapted costume|costume switch|alternate universe|"
                       r"fusion|redesign|out of character|crossover|time paradox|parody|cosplay")),
    ],
}

DEFAULT = {
    "clothing": "着こなし・状態", "hair": "髪型・結び方", "face": "表情", "body": "体の部位", "pose": "姿勢",
    "action": "日常", "play": "行為", "composition": "効果", "style": "画風・画材", "subject": "人物・職業",
    "background": "場所・建物", "lighting": "照明", "quality": "品質", "negative": "画質",
    "other": "記号・その他", "props": "持ち物・道具",
}


def sub_of(tag: str, cat: str) -> str:
    rules = SUBS.get(cat)
    if not rules:
        return ""
    for name, pat in rules:
        if pat.search(tag):
            return name
    return DEFAULT.get(cat, "その他")
