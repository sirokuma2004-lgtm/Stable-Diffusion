// 定番のタグ。カテゴリの並び順が「最適な順序に並べ替え」の出力順になる。
// 形式: [英語タグ, 日本語名, 成人向けなら1]。tags の見出しは小分けの名前で、subs は小分けの並び順（tools/dict_subs.py の小分けと同じ名前にする）。
// 画面では、web/data/dict.json（Danbooru 由来の辞書）の同じ小分けのタグより前に並ぶ。
window.TAG_DATA = {
  // 同じ意味なのでまとめたタグ（前の綴り → 残した綴り）。保存してあるプロンプトの前の綴りも、知っているタグとして扱う
  merged: { 'manga': 'comic', 'formal': 'formal clothes', 'peace sign': 'v', 'extra fingers': 'extra digits', 'error': 'artistic error' },
  categories: [
    { id: 'quality', name: '品質', subs: ['品質', '解像度'], groups: [
      { name: '品質', tags: [
        ['masterpiece','傑作'], ['best quality','最高品質'], ['high quality','高品質'], ['amazing quality','すばらしい品質'], ['ultra detailed','超詳細'],
        ['extremely detailed','非常に詳細'], ['intricate details','精緻なディテール'], ['sharp focus','シャープ'], ['professionally shot','プロ撮影風'],
      ]},
      { name: '解像度', tags: [
        ['ultra-high resolution','超高解像度'], ['8k','8K'], ['4k uhd','4K UHD'], ['highres','高解像度'], ['absurdres','極高解像度'],
      ]},
    ]},
    { id: 'style', name: 'スタイル', subs: ['画風・画材', '線・塗り・技法', '年代', '作家'], groups: [
      { name: '画風・画材', tags: [
        ['anime','アニメ'], ['comic','漫画'], ['illustration','イラスト'], ['Kanikama Drawing Style','カニカマ画風'], ['realistic','リアル'],
        ['photorealistic','フォトリアル'], ['hyperrealistic','超リアル'], ['RAW photo','RAW写真'], ['oil painting','油絵'], ['watercolor (medium)','水彩画'],
        ['traditional media','アナログ画'], ['ink drawing','インク画'], ['pixel art','ドット絵'], ['fantasy art','ファンタジーアート'], ['cyberpunk','サイバーパンク'],
        ['steampunk','スチームパンク'],
      ]},
      { name: '線・塗り・技法', tags: [
        ['anime coloring','アニメ塗り'], ['cel shading','セルシェーディング'], ['sketch','スケッチ'], ['film grain','フィルムグレイン'],
      ]},
    ]},
    { id: 'subject', name: '人物', subs: ['人数', '人物・職業', '人外・種族'], groups: [
      { name: '人数', tags: [
        ['1girl','女の子1人'], ['1boy','男の子1人'], ['solo','ソロ'], ['2girls','女の子2人'], ['1girl, 1boy','男女'], ['multiple girls','女の子複数'],
      ]},
      { name: '人物・職業', tags: [
        ['beautiful woman','美しい女性'], ['young woman','若い女性'], ['mature female','大人の女性'], ['handsome man','ハンサムな男性'], ['warrior','戦士'],
        ['mage','魔法使い'], ['knight','騎士'], ['maid','メイド'],
      ]},
      { name: '人外・種族', tags: [
        ['elf','エルフ'],
      ]},
    ]},
    { id: 'character', name: 'キャラクター', groups: [] },
    { id: 'series', name: '作品', groups: [] },
    { id: 'body', name: '体', subs: ['体型・肌', '胸', '体の部位', '足', '人外パーツ', '体毛', '脱衣・はだけ', '性器'], groups: [
      { name: '体型・肌', tags: [
        ['slim','細身'], ['curvy','グラマー'], ['muscular female','筋肉質'], ['toned','引き締まった体'], ['wide hips','広い腰'], ['thick thighs','太い太もも'],
      ]},
      { name: '胸', tags: [
        ['small breasts','小さめの胸'], ['medium breasts','普通の胸'], ['large breasts','大きめの胸'], ['huge breasts','とても大きい胸'], ['cleavage','胸の谷間'],
      ]},
    ]},
    { id: 'hair', name: '髪', subs: ['長さ', '色・質感', '髪型・結び方', '前髪・横髪・アホ毛', '髪飾り', '髪の仕草', 'ヒゲ'], groups: [
      { name: '長さ', tags: [
        ['long hair','ロングヘア'], ['medium hair','ミディアムヘア'], ['short hair','ショートヘア'], ['very long hair','超ロング'],
      ]},
      { name: '髪型・結び方', tags: [
        ['twintails','ツインテール'], ['ponytail','ポニーテール'], ['braid','三つ編み'], ['hair bun','お団子'], ['bob cut','ボブ'],
      ]},
      { name: '前髪・横髪・アホ毛', tags: [
        ['blunt bangs','ぱっつん前髪'], ['ahoge','アホ毛'],
      ]},
      { name: '色・質感', tags: [
        ['black hair','黒髪'], ['brown hair','茶髪'], ['blonde hair','金髪'], ['white hair','白髪'], ['grey hair','銀髪・グレー'], ['pink hair','ピンク髪'],
        ['blue hair','青髪'], ['red hair','赤髪'], ['purple hair','紫髪'], ['gradient hair','グラデーション'], ['streaked hair','メッシュ'],
        ['straight hair','ストレートヘア'], ['wavy hair','ウェーブヘア'], ['curly hair','カーリーヘア'],
      ]},
      { name: '髪飾り', tags: [
        ['hair ribbon','髪のリボン'],
      ]},
    ]},
    { id: 'face', name: '表情・瞳', subs: ['表情', '赤面・涙', '目・瞳・眉', '視線', '口・歯', '顔の仕草', 'メイク・顔の飾り'], groups: [
      { name: '表情', tags: [
        ['smile','笑顔'], ['grin','ニヤリ'], ['expressionless','無表情'], ['confused','困り顔'], ['sad','悲しい'], ['angry','怒り'], ['surprised','驚き'],
        ['shy','恥ずかしがり'], ['smug','ドヤ顔'], ['ahegao','アヘ顔',1],
      ]},
      { name: '赤面・涙', tags: [
        ['blush','赤面'], ['crying','泣き顔'],
      ]},
      { name: '目・瞳・眉', tags: [
        ['blue eyes','青い瞳'], ['green eyes','緑の瞳'], ['brown eyes','茶色の瞳'], ['red eyes','赤い瞳'], ['yellow eyes','金の瞳'], ['purple eyes','紫の瞳'],
        ['heterochromia','オッドアイ'], ['glowing eyes','発光する瞳'], ['detailed eyes','詳細な瞳'], ['beautiful eyes','美しい瞳'], ['closed eyes','目を閉じる'],
        ['one eye closed','ウインク'],
      ]},
      { name: '視線', tags: [
        ['looking at viewer','カメラ目線'], ['looking to the side','よそ見'], ['looking up','見上げる'], ['looking down','見下ろす'], ['looking back','振り返り'],
      ]},
      { name: '口・歯', tags: [
        ['open mouth','口を開ける'],
      ]},
    ]},
    { id: 'clothing', name: '服装', subs: ['トップス', 'ボトムス', 'ドレス・全身', '制服・コスチューム', '和装・民族衣装', '水着', '下着', '帽子・頭', '手袋・袖', '脚・靴', 'アクセサリー', '鎧', 'ファッション系統', '柄・形・素材', '着こなし・状態'], groups: [
      { name: 'トップス', tags: [
        ['hoodie','パーカー'], ['jacket','ジャケット'], ['coat','コート'], ['white shirt','白シャツ'], ['crop top','クロップトップ'],
      ]},
      { name: 'ボトムス', tags: [
        ['skirt','スカート'], ['pleated skirt','プリーツスカート'], ['shorts','ショートパンツ'],
      ]},
      { name: 'ドレス・全身', tags: [
        ['suit','スーツ'], ['dress','ドレス'],
      ]},
      { name: '制服・コスチューム', tags: [
        ['school uniform','制服'], ['serafuku','セーラー服'], ['sportswear','スポーツウェア'],
      ]},
      { name: '和装・民族衣装', tags: [
        ['kimono','着物'], ['yukata','浴衣'],
      ]},
      { name: '水着', tags: [
        ['bikini','ビキニ'], ['swimsuit','水着'], ['one-piece swimsuit','ワンピース水着'],
      ]},
      { name: '下着', tags: [
        ['lingerie','ランジェリー',1], ['underwear only','下着姿',1],
      ]},
      { name: '帽子・頭', tags: [
        ['hat','帽子'], ['maid headdress','ホワイトブリム'],
      ]},
      { name: '脚・靴', tags: [
        ['thighhighs','ニーソックス'], ['pantyhose','タイツ'],
      ]},
      { name: 'アクセサリー', tags: [
        ['glasses','眼鏡'], ['choker','チョーカー'],
      ]},
      { name: '鎧', tags: [
        ['armor','鎧'],
      ]},
      { name: 'ファッション系統', tags: [
        ['casual','カジュアル'], ['formal clothes','フォーマル'],
      ]},
    ]},
    { id: 'props', name: '小物', subs: ['持ち物・道具', '身だしなみ・化粧', '食べ物・食器', 'スポーツ・遊び', '家具・家電'], groups: [] },
    { id: 'pose', name: 'ポーズ', subs: ['姿勢', '腕・手', '脚', 'ジェスチャー・決めポーズ', 'ふたりのポーズ'], groups: [
      { name: '姿勢', tags: [
        ['standing','立ち'], ['sitting','座り'], ['lying','寝転び'], ['on back','仰向け'], ['on stomach','うつ伏せ'], ['kneeling','膝立ち'], ['squatting','しゃがみ'],
        ['seiza','正座'], ['against wall','壁もたれ'], ['contrapposto','コントラポスト'], ['leaning forward','前かがみ'], ['all fours','四つん這い'],
      ]},
      { name: '腕・手', tags: [
        ['crossed arms','腕組み'], ['arms up','両手を上げる'], ['arms behind back','手を後ろに'], ['hand on own hip','腰に手'], ['spread arms','両手を広げる'],
        ['own hands together','手を合わせる'], ['hand on own chest','胸に手'], ['reaching','手を伸ばす'],
      ]},
      { name: '脚', tags: [
        ['crossed legs','足を組む'], ['spread legs','脚を開く',1], ['m legs','M字開脚',1], ['hands on own knees','両膝に手'],
      ]},
      { name: 'ジェスチャー・決めポーズ', tags: [
        ['v','ピース'], ['double v','ダブルピース'], ['heart hands','ハートの手'], ['waving','手を振る'], ['pointing','指差し'], ['fighting stance','戦闘態勢'],
      ]},
      { name: 'ふたりのポーズ', tags: [
        ['hug','抱きしめる'],
      ]},
    ]},
    { id: 'action', name: 'アクション', subs: ['動き', '日常', '向き・座る・もたれる', '持つ', '食べる・飲む', '水・お風呂', 'ふれあい', '戦い・スポーツ', '感情・反応'], groups: [
      { name: '動き', tags: [
        ['walking','歩く'], ['running','走る'], ['jumping','ジャンプ'], ['dancing','ダンス'], ['flying','飛ぶ'], ['stretching','伸び'],
      ]},
      { name: '日常', tags: [
        ['reading','読書'], ['writing','書く'], ['sleeping','眠る'], ['singing','歌う'],
      ]},
      { name: '食べる・飲む', tags: [
        ['eating','食べる'], ['drinking','飲む'],
      ]},
      { name: 'ふれあい', tags: [
        ['kiss','キス'],
      ]},
      { name: '戦い・スポーツ', tags: [
        ['casting spell','魔法を唱える'],
      ]},
      { name: '感情・反応', tags: [
        ['laughing','笑う'],
      ]},
    ]},
    { id: 'play', name: 'プレイ', adult: true, subs: ['行為', '体位', '口・手・胸での行為', '自慰・道具', '体液・事後', 'シチュエーション'], groups: [
      { name: '行為', tags: [
        ['groping','愛撫',1],
      ]},
      { name: '体位', tags: [
        ['missionary','正常位',1], ['cowgirl position','騎乗位',1], ['reverse cowgirl position','背面騎乗位',1], ['doggystyle','後背位',1],
        ['standing sex','立位',1], ['sex from behind','後ろから',1], ['spooning','側位',1],
      ]},
      { name: '口・手・胸での行為', tags: [
        ['fellatio','フェラ',1], ['paizuri','パイズリ',1], ['handjob','手コキ',1],
      ]},
      { name: '自慰・道具', tags: [
        ['masturbation','オナニー',1],
      ]},
    ]},
    { id: 'composition', name: '構図', subs: ['画角・範囲', 'アングル・視点', '注目', '人数・並び', '形式・枠', '効果', '修正・作画の崩れ'], groups: [
      { name: '画角・範囲', tags: [
        ['portrait','ポートレート'], ['close-up','クローズアップ'], ['upper body','上半身'], ['cowboy shot','太ももから上'], ['full body','全身'], ['wide shot','引き'],
        ['feet out of frame','足先が切れる'],
      ]},
      { name: 'アングル・視点', tags: [
        ['from above','俯瞰'], ['from below','煽り'], ['from side','横から'], ['from behind','後ろ姿'], ['profile','横顔'], ['dutch angle','ダッチアングル'],
        ['dynamic angle','ダイナミックアングル'], ['pov','主観視点'], ['pov hands','主観の手'], ['rule of thirds','三分割法'],
      ]},
      { name: '注目', tags: [
        ['face focus','顔フォーカス'],
      ]},
      { name: '効果', tags: [
        ['depth of field','被写界深度'], ['symmetry','シンメトリー'],
      ]},
    ]},
    { id: 'background', name: '背景', subs: ['無地・模様', '場所・建物', '自然・空', '舞うもの'], groups: [
      { name: '無地・模様', tags: [
        ['simple background','シンプル背景'], ['white background','白背景'], ['gradient background','グラデーション背景'], ['blurry background','ぼかし背景'],
      ]},
      { name: '場所・建物', tags: [
        ['outdoors','屋外'], ['indoors','室内'], ['bedroom','寝室'], ['classroom','教室'], ['cafe','カフェ'], ['cityscape','都市風景'], ['ruins','廃墟'],
        ['castle','城'], ['futuristic city','未来都市'],
      ]},
      { name: '自然・空', tags: [
        ['forest','森'], ['beach','ビーチ'], ['ocean','海'], ['night sky','夜空'], ['starry sky','星空'], ['cherry blossoms','桜'],
        ['fantasy landscape','ファンタジー風景'],
      ]},
    ]},
    { id: 'lighting', name: '照明', subs: ['照明', '光の効果'], groups: [
      { name: '照明', tags: [
        ['soft lighting','ソフトライト'], ['dramatic lighting','ドラマチックライト'], ['natural lighting','自然光'], ['studio lighting','スタジオ照明'],
        ['cinematic lighting','シネマ照明'], ['rim lighting','リムライト'], ['backlighting','逆光'], ['sunlight','日差し'], ['golden hour','ゴールデンアワー'],
        ['blue hour','ブルーアワー'], ['neon lights','ネオン'],
      ]},
      { name: '光の効果', tags: [
        ['volumetric lighting','ボリューメトリック光'], ['light rays','光芒'], ['bokeh','ボケ'], ['lens flare','レンズフレア'], ['subsurface scattering','表面下散乱'],
      ]},
    ]},
    { id: 'colors', name: '色調', groups: [
      { name: '', tags: [
        ['vibrant colors','鮮やかな色彩'], ['pastel colors','パステルカラー'], ['muted colors','くすんだ色'], ['monochrome','モノクロ'], ['warm colors','暖色'],
        ['cool colors','寒色'], ['dark','ダークトーン'], ['bright and colorful','明るくカラフル'], ['high contrast','ハイコントラスト'], ['low contrast','ローコントラスト'],
        ['desaturated','彩度低め'], ['sepia','セピア'],
      ]},
    ]},
    { id: 'atmosphere', name: '雰囲気', groups: [
      { name: '', tags: [
        ['epic','壮大'], ['cinematic','シネマ風'], ['dramatic','ドラマチック'], ['peaceful','穏やか'], ['mysterious','神秘的'], ['melancholic','憂鬱'],
        ['romantic','ロマンチック'], ['dark atmosphere','暗い雰囲気'], ['ethereal','幻想的'], ['dreamlike','夢のような'], ['magical','魔法的'], ['serene','静寂'],
      ]},
    ]},
    { id: 'other', name: 'その他', subs: ['設定・パロディ', '記号・その他'], groups: [] },
    { id: 'negative', name: 'ネガティブ', negative: true, subs: ['画質', '文字・透かし', '人体の破綻', '構図の失敗', '成人向けを避ける'], groups: [
      { name: '画質', tags: [
        ['worst quality','最低品質'], ['low quality','品質低下'], ['bad quality','低品質'], ['normal quality','普通の品質'], ['lowres','低解像度'], ['blurry','ぼやけ'],
        ['jpeg artifacts','JPEGノイズ'], ['noise','ノイズ'], ['overexposed','露出過多'], ['underexposed','露出不足'],
      ]},
      { name: '文字・透かし', tags: [
        ['watermark','透かし'], ['signature','署名'], ['text','テキスト'], ['logo','ロゴ'], ['username','ユーザー名'], ['artist name','作者名'],
      ]},
      { name: '人体の破綻', tags: [
        ['bad anatomy','解剖エラー'], ['bad hands','崩れた手'], ['extra digits','指が多い'], ['fewer digits','指が少ない'], ['missing fingers','指の欠如'],
        ['extra limbs','余分な手足'], ['missing limbs','手足の欠如'], ['deformed','変形'], ['disfigured','奇形'], ['mutated','突然変異'], ['long neck','長い首'],
        ['bad proportions','悪いプロポーション'], ['cloned face','クローン顔'], ['duplicate','重複'], ['ugly','醜い'],
      ]},
      { name: '構図の失敗', tags: [
        ['cropped','切れている'], ['out of frame','フレームアウト'], ['artistic error','作画ミス'],
      ]},
      { name: '成人向けを避ける', tags: [
        ['nsfw','成人向け'], ['nude','裸'], ['nipples','乳首'],
      ]},
    ]},
  ],
};
