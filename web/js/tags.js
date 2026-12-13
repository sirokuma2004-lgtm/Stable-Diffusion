// 手選びのタグ。カテゴリの並び順が「最適な順序に並べ替え」の出力順になる。
// 形式: [英語タグ, 日本語名, 成人向けなら1]
// これ以外のタグは web/data/dict.json（Danbooru 由来の辞書）から各カテゴリに追加表示される。
window.TAG_DATA = {
  categories: [
    { id: 'quality', name: '品質', groups: [
      { name: '品質', tags: [
        ['masterpiece','傑作'], ['best quality','最高品質'], ['high quality','高品質'], ['amazing quality','すばらしい品質'],
        ['ultra detailed','超詳細'], ['extremely detailed','非常に詳細'], ['intricate details','精緻なディテール'],
        ['sharp focus','シャープ'], ['professionally shot','プロ撮影風'],
      ]},
      { name: '解像度', tags: [
        ['ultra-high resolution','超高解像度'], ['8k','8K'], ['4k uhd','4K UHD'], ['highres','高解像度'], ['absurdres','極高解像度'],
      ]},
    ]},
    { id: 'style', name: 'スタイル', groups: [
      { name: '画風', tags: [
        ['anime','アニメ'], ['anime coloring','アニメ塗り'], ['manga','漫画'], ['illustration','イラスト'],
        ['Kanikama Drawing Style','カニカマ画風'], ['cel shading','セルシェーディング'],
        ['realistic','リアル'], ['photorealistic','フォトリアル'], ['hyperrealistic','超リアル'], ['RAW photo','RAW写真'], ['film grain','フィルムグレイン'],
      ]},
      { name: '画材・ジャンル', tags: [
        ['oil painting','油絵'], ['watercolor (medium)','水彩画'], ['sketch','スケッチ'], ['traditional media','アナログ画'],
        ['ink drawing','墨絵'], ['pixel art','ドット絵'], ['fantasy art','ファンタジーアート'], ['cyberpunk','サイバーパンク'], ['steampunk','スチームパンク'],
      ]},
    ]},
    { id: 'subject', name: '人物', groups: [
      { name: '人数', tags: [
        ['1girl','女の子1人'], ['1boy','男の子1人'], ['solo','ソロ'], ['2girls','女の子2人'], ['1girl, 1boy','男女'], ['multiple girls','女の子複数'],
      ]},
      { name: '人物', tags: [
        ['beautiful woman','美しい女性'], ['young woman','若い女性'], ['mature female','大人の女性'], ['handsome man','ハンサムな男性'],
        ['elf','エルフ'], ['warrior','戦士'], ['mage','魔法使い'], ['knight','騎士'], ['maid','メイド'],
      ]},
    ]},
    { id: 'character', name: 'キャラクター', groups: [] },
    { id: 'series', name: '作品', groups: [] },
    { id: 'body', name: '体', groups: [
      { name: '体型', tags: [
        ['slim','細身'], ['curvy','グラマー'], ['muscular female','筋肉質'], ['toned','引き締まった体'], ['wide hips','広い腰'], ['thick thighs','太もも'],
      ]},
      { name: '胸', tags: [
        ['small breasts','小さめ'], ['medium breasts','普通'], ['large breasts','大きめ'], ['huge breasts','とても大きい'], ['cleavage','胸の谷間'],
      ]},
    ]},
    { id: 'hair', name: '髪', groups: [
      { name: '長さ・髪型', tags: [
        ['long hair','ロングヘア'], ['medium hair','ミディアムヘア'], ['short hair','ショートヘア'], ['very long hair','超ロング'],
        ['twintails','ツインテール'], ['ponytail','ポニーテール'], ['braid','三つ編み'], ['hair bun','お団子'], ['bob cut','ボブ'],
        ['straight hair','ストレートヘア'], ['wavy hair','ウェーブヘア'], ['curly hair','カーリーヘア'], ['blunt bangs','ぱっつん前髪'], ['ahoge','アホ毛'],
      ]},
      { name: '髪色', tags: [
        ['black hair','黒髪'], ['brown hair','茶髪'], ['blonde hair','金髪'], ['white hair','白髪'], ['grey hair','銀髪・グレー'],
        ['pink hair','ピンク髪'], ['blue hair','青髪'], ['red hair','赤髪'], ['purple hair','紫髪'], ['gradient hair','グラデーション'], ['streaked hair','メッシュ'],
      ]},
    ]},
    { id: 'face', name: '表情・瞳', groups: [
      { name: '表情', tags: [
        ['smile','笑顔'], ['grin','ニヤリ'], ['open mouth','口を開ける'], ['expressionless','無表情'], ['confused','困り顔'],
        ['sad','悲しい'], ['angry','怒り'], ['surprised','驚き'], ['blush','赤面'], ['shy','恥ずかしがり'], ['smug','ドヤ顔'],
        ['crying','泣き顔'], ['closed eyes','目を閉じる'], ['one eye closed','ウインク'], ['ahegao','アヘ顔',1],
      ]},
      { name: '視線', tags: [
        ['looking at viewer','カメラ目線'], ['looking to the side','よそ見'], ['looking up','見上げる'], ['looking down','見下ろす'], ['looking back','振り返り'],
      ]},
      { name: '瞳', tags: [
        ['blue eyes','青い瞳'], ['green eyes','緑の瞳'], ['brown eyes','茶色の瞳'], ['red eyes','赤い瞳'], ['yellow eyes','金の瞳'],
        ['purple eyes','紫の瞳'], ['heterochromia','オッドアイ'], ['glowing eyes','発光する瞳'], ['detailed eyes','詳細な瞳'], ['beautiful eyes','美しい瞳'],
      ]},
    ]},
    { id: 'clothing', name: '服装', groups: [
      { name: '服装', tags: [
        ['school uniform','制服'], ['serafuku','セーラー服'], ['casual','カジュアル'], ['formal','フォーマル'], ['suit','スーツ'],
        ['dress','ドレス'], ['kimono','着物'], ['yukata','浴衣'], ['maid headdress','ホワイトブリム'], ['hoodie','パーカー'],
        ['jacket','ジャケット'], ['coat','コート'], ['white shirt','白シャツ'], ['crop top','クロップトップ'], ['sportswear','スポーツウェア'],
      ]},
      { name: '脚・小物', tags: [
        ['thighhighs','ニーソックス'], ['pantyhose','タイツ'], ['skirt','スカート'], ['pleated skirt','プリーツスカート'], ['shorts','ショートパンツ'],
        ['glasses','眼鏡'], ['hat','帽子'], ['hair ribbon','リボン'], ['choker','チョーカー'],
      ]},
      { name: '水着・下着・鎧', tags: [
        ['bikini','ビキニ'], ['swimsuit','水着'], ['one-piece swimsuit','ワンピース水着'], ['lingerie','ランジェリー',1], ['underwear only','下着姿',1], ['armor','鎧'],
      ]},
    ]},
    { id: 'pose', name: 'ポーズ', groups: [
      { name: '姿勢', tags: [
        ['standing','立ち'], ['sitting','座り'], ['lying','寝転び'], ['on back','仰向け'], ['on stomach','うつ伏せ'], ['kneeling','膝立ち'],
        ['squatting','しゃがみ'], ['seiza','正座'], ['against wall','壁もたれ'], ['contrapposto','コントラポスト'], ['crossed legs','足を組む'],
        ['leaning forward','前かがみ'], ['all fours','四つん這い'], ['m legs','M字開脚',1], ['spread legs','脚を開く',1],
      ]},
      { name: '腕・手', tags: [
        ['crossed arms','腕組み'], ['arms up','両手を上げる'], ['arms behind back','手を後ろに'], ['hand on own hip','腰に手'],
        ['hands on own knees','膝に手'], ['spread arms','両手を広げる'], ['own hands together','手を合わせる'],
        ['v','ピース'], ['double v','ダブルピース'], ['peace sign','ピースサイン'], ['hand on own chest','胸に手'], ['heart hands','ハートの手'],
      ]},
      { name: '向き', tags: [
        ['from behind','後ろ姿'], ['profile','横顔'], ['looking back','振り返り'],
      ]},
    ]},
    { id: 'action', name: 'アクション', groups: [
      { name: '動き', tags: [
        ['walking','歩く'], ['running','走る'], ['jumping','ジャンプ'], ['dancing','ダンス'], ['flying','飛ぶ'],
        ['fighting stance','戦闘態勢'], ['casting spell','魔法を唱える'], ['stretching','伸び'],
      ]},
      { name: '日常', tags: [
        ['reading','読書'], ['writing','書く'], ['eating','食べる'], ['drinking','飲む'], ['sleeping','眠る'],
        ['laughing','笑う'], ['singing','歌う'], ['waving','手を振る'], ['pointing','指差し'], ['reaching','手を伸ばす'], ['hug','抱きしめる'],
      ]},
      { name: '持ち物', tags: [
        ['holding weapon','武器を持つ'], ['holding sword','剣を持つ'], ['holding book','本を持つ'], ['holding flower','花を持つ'],
        ['holding umbrella','傘を持つ'], ['holding phone','スマホを持つ'], ['holding cup','カップを持つ'],
      ]},
    ]},
    { id: 'play', name: 'プレイ', adult: true, groups: [
      { name: '体位', tags: [
        ['missionary','正常位',1], ['cowgirl position','騎乗位',1], ['reverse cowgirl position','背面騎乗位',1], ['doggystyle','後背位',1],
        ['standing sex','立ちバック',1], ['spooning','側位',1],
      ]},
      { name: '行為', tags: [
        ['fellatio','フェラ',1], ['paizuri','パイズリ',1], ['handjob','手コキ',1], ['kiss','キス'], ['groping','愛撫',1], ['masturbation','オナニー',1],
      ]},
      { name: '視点', tags: [
        ['pov','主観視点'], ['pov hands','主観の手'], ['sex from behind','後ろから',1],
      ]},
    ]},
    { id: 'composition', name: '構図', groups: [
      { name: '画角', tags: [
        ['portrait','ポートレート'], ['close-up','クローズアップ'], ['face focus','顔フォーカス'], ['upper body','上半身'],
        ['cowboy shot','太ももから上'], ['full body','全身'], ['wide shot','引き'], ['feet out of frame','足先が切れる'],
      ]},
      { name: 'アングル', tags: [
        ['from above','俯瞰'], ['from below','煽り'], ['from side','横から'], ['dutch angle','ダッチアングル'], ['dynamic angle','ダイナミックアングル'],
        ['depth of field','被写界深度'], ['rule of thirds','三分割法'], ['symmetry','シンメトリー'],
      ]},
    ]},
    { id: 'background', name: '背景', groups: [
      { name: 'シンプル', tags: [
        ['simple background','シンプル背景'], ['white background','白背景'], ['gradient background','グラデーション背景'], ['blurry background','ぼかし背景'],
      ]},
      { name: '場所', tags: [
        ['outdoors','屋外'], ['indoors','室内'], ['bedroom','寝室'], ['classroom','教室'], ['cafe','カフェ'], ['forest','森'], ['beach','ビーチ'], ['ocean','海'],
        ['cityscape','都市風景'], ['night sky','夜空'], ['starry sky','星空'], ['cherry blossoms','桜'], ['fantasy landscape','ファンタジー風景'],
        ['ruins','廃墟'], ['castle','城'], ['futuristic city','未来都市'],
      ]},
    ]},
    { id: 'lighting', name: '照明', groups: [
      { name: '照明', tags: [
        ['soft lighting','ソフトライト'], ['dramatic lighting','ドラマチックライト'], ['natural lighting','自然光'], ['studio lighting','スタジオ照明'],
        ['cinematic lighting','シネマ照明'], ['rim lighting','リムライト'], ['backlighting','逆光'], ['sunlight','日差し'],
        ['golden hour','ゴールデンアワー'], ['blue hour','ブルーアワー'], ['neon lights','ネオン'],
      ]},
      { name: '光の効果', tags: [
        ['volumetric lighting','ボリューメトリック光'], ['light rays','光芒'], ['bokeh','ボケ'], ['lens flare','レンズフレア'], ['subsurface scattering','表面下散乱'],
      ]},
    ]},
    { id: 'colors', name: '色調', groups: [
      { name: '色調', tags: [
        ['vibrant colors','鮮やかな色彩'], ['pastel colors','パステルカラー'], ['muted colors','くすんだ色'], ['monochrome','モノクロ'],
        ['warm colors','暖色'], ['cool colors','寒色'], ['dark','ダークトーン'], ['bright and colorful','明るくカラフル'],
        ['high contrast','ハイコントラスト'], ['low contrast','ローコントラスト'], ['desaturated','彩度低め'], ['sepia','セピア'],
      ]},
    ]},
    { id: 'atmosphere', name: '雰囲気', groups: [
      { name: '雰囲気', tags: [
        ['epic','壮大'], ['cinematic','シネマ風'], ['dramatic','ドラマチック'], ['peaceful','穏やか'], ['mysterious','神秘的'],
        ['melancholic','憂鬱'], ['romantic','ロマンチック'], ['dark atmosphere','暗い雰囲気'], ['ethereal','幻想的'],
        ['dreamlike','夢のような'], ['magical','魔法的'], ['serene','静寂'],
      ]},
    ]},
    { id: 'other', name: 'その他', groups: [] },
    { id: 'negative', name: 'ネガティブ', negative: true, groups: [
      { name: '画質', tags: [
        ['worst quality','最低品質'], ['low quality','品質低下'], ['bad quality','低品質'], ['normal quality','普通の品質'], ['lowres','低解像度'],
        ['blurry','ぼやけ'], ['jpeg artifacts','JPEGノイズ'], ['noise','ノイズ'], ['overexposed','露出過多'], ['underexposed','露出不足'],
      ]},
      { name: '文字・透かし', tags: [
        ['watermark','透かし'], ['signature','署名'], ['text','テキスト'], ['logo','ロゴ'], ['username','ユーザー名'], ['artist name','作者名'],
      ]},
      { name: '人体の破綻', tags: [
        ['bad anatomy','解剖エラー'], ['bad hands','崩れた手'], ['extra fingers','余分な指'], ['missing fingers','指の欠如'],
        ['fewer digits','指が少ない'], ['extra digits','指が多い'], ['extra limbs','余分な手足'], ['missing limbs','手足の欠如'],
        ['deformed','変形'], ['disfigured','奇形'], ['mutated','突然変異'], ['long neck','長い首'], ['bad proportions','悪いプロポーション'],
        ['cloned face','クローン顔'], ['duplicate','重複'], ['ugly','醜い'],
      ]},
      { name: '構図の失敗', tags: [
        ['cropped','切れている'], ['out of frame','フレームアウト'], ['error','エラー'],
      ]},
      { name: '成人向けを避ける', tags: [
        ['nsfw','成人向け'], ['nude','裸'], ['nipples','乳首'],
      ]},
    ]},
  ],
  presets: [
    { id: 'anime', name: 'アニメ',
      pos: ['masterpiece','best quality','anime coloring','1girl','solo','looking at viewer','detailed eyes','vibrant colors','soft lighting'],
      neg: ['worst quality','low quality','bad anatomy','bad hands','extra digits','watermark','text'] },
    { id: 'portrait', name: 'ポートレート',
      pos: ['masterpiece','best quality','ultra detailed','1girl','beautiful woman','looking at viewer','soft lighting','portrait','bokeh','sharp focus'],
      neg: ['blurry','bad anatomy','deformed','bad hands','watermark','low quality'] },
    { id: 'photo', name: '写真',
      pos: ['RAW photo','photorealistic','hyperrealistic','8k','ultra-high resolution','natural lighting','sharp focus','film grain'],
      neg: ['anime','illustration','painting','blurry','noise','watermark','deformed'] },
    { id: 'landscape', name: '風景',
      pos: ['masterpiece','best quality','no humans','scenery','epic','cinematic','dramatic lighting','vibrant colors','volumetric lighting'],
      neg: ['blurry','low quality','watermark','text'] },
  ],
};
