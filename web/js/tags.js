// タグ辞書。並び順（カテゴリの順番）が「最適な順序に並べ替え」の出力順になる。
// 形式: [英語タグ, 日本語ラベル]
window.TAG_DATA = {
  categories: [
    { id: 'quality', name: '品質', groups: [
      { name: '品質', tags: [
        ['masterpiece','傑作'], ['best quality','最高品質'], ['high quality','高品質'],
        ['ultra detailed','超詳細'], ['extremely detailed','非常に詳細'], ['intricate details','精緻なディテール'],
        ['sharp focus','シャープ'], ['professionally shot','プロ撮影風'],
      ]},
      { name: '解像度', tags: [
        ['ultra-high resolution','超高解像度'], ['8k','8K'], ['4k uhd','4K UHD'],
        ['highres','高解像度'], ['absurdres','極高解像度'],
      ]},
    ]},
    { id: 'style', name: 'スタイル', groups: [
      { name: '画風', tags: [
        ['anime','アニメ'], ['manga','漫画'], ['illustration','イラスト'],
        ['Kanikama Drawing Style','カニカマ画風'], ['cel shading','セルシェーディング'],
        ['photorealistic','フォトリアル'], ['hyperrealistic','超リアル'], ['RAW photo','RAW写真'], ['film grain','フィルムグレイン'],
      ]},
      { name: '画材・ジャンル', tags: [
        ['oil painting','油絵'], ['watercolor','水彩画'], ['pencil sketch','鉛筆スケッチ'],
        ['ink drawing','墨絵'], ['pixel art','ドット絵'], ['fantasy art','ファンタジーアート'],
        ['cyberpunk','サイバーパンク'], ['steampunk','スチームパンク'],
      ]},
    ]},
    { id: 'subject', name: '人物・体型', groups: [
      { name: '人数', tags: [
        ['1girl','女の子1人'], ['1boy','男の子1人'], ['solo','ソロ'], ['duo','2人'], ['group','グループ'],
      ]},
      { name: '人物', tags: [
        ['beautiful woman','美しい女性'], ['young woman','若い女性'], ['handsome man','ハンサムな男性'],
        ['young man','若い男性'], ['elf','エルフ'], ['warrior','戦士'], ['mage','魔法使い'], ['knight','騎士'],
      ]},
      { name: '体型', tags: [
        ['Muscular','筋肉質'], ['sensual','官能的'],
      ]},
      { name: 'バストサイズ', tags: [
        ['Small tits','小さめ'], ['big tits','大きめ'], ['huge tits','とても大きい'], ['Natural-looking tits','自然な形'],
      ]},
    ]},
    { id: 'hair', name: '髪', groups: [
      { name: '長さ・髪型', tags: [
        ['long hair','ロングヘア'], ['medium hair','ミディアムヘア'], ['short hair','ショートヘア'],
        ['twin tails','ツインテール'], ['ponytail','ポニーテール'], ['braided hair','編み込み'],
        ['straight hair','ストレートヘア'], ['wavy hair','ウェーブヘア'], ['curly hair','カーリーヘア'],
      ]},
      { name: '髪色', tags: [
        ['black hair','黒髪'], ['brown hair','茶髪'], ['blonde hair','ブロンド'], ['white hair','白髪'],
        ['silver hair','シルバー'], ['pink hair','ピンク髪'], ['blue hair','青髪'], ['gradient hair','グラデーション'],
      ]},
    ]},
    { id: 'face', name: '表情・瞳', groups: [
      { name: '表情', tags: [
        ['smile','笑顔'], ['grin','ニヤリ'], ['Expressionless','無表情'], ['Confused face','困り顔'],
        ['sad expression','悲しい表情'], ['angry','怒り'], ['surprised','驚き'], ['shy','恥ずかしがり'],
        ['confident','自信満々'], ['ahegao','アヘ顔'], ['o-face','O顔'],
      ]},
      { name: '視線', tags: [
        ['looking at viewer','こちらを見ている'], ['looking away','よそ見'], ['looking up','上を向く'], ['looking down','下を向く'],
      ]},
      { name: '瞳', tags: [
        ['blue eyes','青い瞳'], ['green eyes','緑の瞳'], ['brown eyes','茶色の瞳'], ['red eyes','赤い瞳'],
        ['golden eyes','金の瞳'], ['purple eyes','紫の瞳'], ['heterochromia','オッドアイ'],
        ['glowing eyes','発光する瞳'], ['detailed eyes','詳細な瞳'], ['beautiful eyes','美しい瞳'],
      ]},
    ]},
    { id: 'clothing', name: '服装', groups: [
      { name: '服装', tags: [
        ['school uniform','制服'], ['casual clothes','カジュアル'], ['formal wear','フォーマル'], ['suit','スーツ'],
        ['dress','ドレス'], ['kimono','着物'], ['yukata','浴衣'], ['maid outfit','メイド服'],
        ['hoodie','パーカー'], ['jacket','ジャケット'], ['coat','コート'], ['white shirt','白シャツ'],
        ['crop top','クロップトップ'], ['sportswear','スポーツウェア'],
      ]},
      { name: '水着・鎧', tags: [
        ['bikini','ビキニ'], ['swimsuit','水着'], ['armor','鎧'], ['fantasy armor','ファンタジー鎧'],
      ]},
    ]},
    { id: 'pose', name: 'ポーズ', groups: [
      { name: '姿勢', tags: [
        ['standing','立ち'], ['stand','立つ'], ['sitting','座り'], ['sit','座る'], ['lying down','寝転び'],
        ['kneeling','膝立ち'], ['crouching','しゃがみ'], ['Crouching down','しゃがみ込む'],
        ['Semi-crouching posture','中腰'], ['M-shaped leg spread','M字開脚'], ['leaning against wall','壁もたれ'],
        ['contrapposto','コントラポスト'], ['fetal position','体育座り'], ['crossed legs','足を組む'],
        ['tiptoes','つま先立ち'], ['bowing','お辞儀'],
      ]},
      { name: '腕・手', tags: [
        ['arms crossed','腕組み'], ['Cross your arms','腕を組む'], ['arms up','両手を上げる'],
        ['arms behind back','手を後ろに'], ['hand on hip','腰に手'], ['hands in pockets','ポケットに手'],
        ['hands on knees','膝に手'], ['spread arms','両手を広げる'], ['praying hands','手を合わせる'],
        ['Rabbit Pose','うさぎポーズ'], ['Double peace sign','ダブルピース'],
      ]},
      { name: '向き', tags: [
        ['looking over shoulder','振り返り'], ['back turned','後ろ向き'], ['profile view','横顔'],
      ]},
    ]},
    { id: 'action', name: 'アクション', groups: [
      { name: '動き', tags: [
        ['walking','歩く'], ['running','走る'], ['jumping','ジャンプ'], ['dancing','ダンス'], ['spinning','回転'],
        ['flying','飛ぶ'], ['fighting','戦闘'], ['casting spell','魔法を唱える'], ['defending','防御'], ['attacking','攻撃'],
      ]},
      { name: '日常', tags: [
        ['reading','読書'], ['writing','書く'], ['drawing','描く'], ['eating','食べる'], ['drinking','飲む'],
        ['sleeping','眠る'], ['laughing','笑う'], ['crying','泣く'], ['singing','歌う'],
        ['waving','手を振る'], ['pointing','指差し'], ['reaching out','手を伸ばす'], ['hugging','抱きしめる'],
      ]},
      { name: '持ち物', tags: [
        ['holding weapon','武器を持つ'], ['holding book','本を持つ'], ['holding flower','花を持つ'], ['holding umbrella','傘を持つ'],
      ]},
    ]},
    { id: 'play', name: 'プレイ', groups: [
      { name: 'プレイ', tags: [
        ['Blow job','フェラ'], ['Blow job(Third-person perspective)','フェラ（第三者視点）'],
        ['cowgirl','騎乗位'], ['cowgirl(Third-person perspective)','騎乗位（第三者視点）'],
      ]},
    ]},
    { id: 'composition', name: '構図', groups: [
      { name: '画角', tags: [
        ['portrait','ポートレート'], ['extreme close-up','超クローズアップ'], ['close-up','クローズアップ'],
        ['face focus','顔フォーカス'], ['upper body','上半身'], ['half body','半身'], ['full body','全身'],
        ['wide shot','ワイドショット'], ['establishing shot','全景ショット'],
      ]},
      { name: 'アングル', tags: [
        ['overhead view','俯瞰'], ['low angle','ローアングル'], ['dynamic angle','ダイナミックアングル'],
        ['dutch angle','ダッチアングル'], ['rule of thirds','三分割法'], ['symmetrical','シンメトリー'],
      ]},
    ]},
    { id: 'background', name: '背景', groups: [
      { name: 'シンプル', tags: [
        ['simple background','シンプル背景'], ['white background','白背景'],
        ['gradient background','グラデーション背景'], ['blurred background','ぼかし背景'],
      ]},
      { name: '場所', tags: [
        ['outdoor','屋外'], ['indoor','室内'], ['forest','森'], ['ocean','海'], ['cityscape','都市風景'],
        ['night sky','夜空'], ['starry sky','星空'], ['cherry blossoms','桜'], ['fantasy landscape','ファンタジー風景'],
        ['ruins','廃墟'], ['castle','城'], ['coffee shop','カフェ'], ['futuristic city','未来都市'],
      ]},
    ]},
    { id: 'lighting', name: '照明', groups: [
      { name: '照明', tags: [
        ['soft lighting','ソフトライト'], ['dramatic lighting','ドラマチックライト'], ['natural lighting','自然光'],
        ['studio lighting','スタジオ照明'], ['cinematic lighting','シネマ照明'], ['rim lighting','リムライト'],
        ['backlighting','逆光'], ['golden hour','ゴールデンアワー'], ['blue hour','ブルーアワー'], ['neon lighting','ネオン照明'],
      ]},
      { name: '光の効果', tags: [
        ['volumetric light','ボリューメトリック光'], ['god rays','光芒'], ['bokeh','ボケ'],
        ['lens flare','レンズフレア'], ['subsurface scattering','表面下散乱'],
      ]},
    ]},
    { id: 'colors', name: '色調', groups: [
      { name: '色調', tags: [
        ['vibrant colors','鮮やかな色彩'], ['pastel colors','パステルカラー'], ['muted colors','くすんだ色'],
        ['monochrome','モノクロ'], ['warm colors','暖色'], ['cool colors','寒色'], ['dark theme','ダークトーン'],
        ['bright and colorful','明るくカラフル'], ['high contrast','ハイコントラスト'], ['low contrast','ローコントラスト'],
        ['saturated','彩度高め'], ['desaturated','彩度低め'], ['golden tones','ゴールドトーン'], ['cyan and purple','シアン＆パープル'],
      ]},
    ]},
    { id: 'atmosphere', name: '雰囲気', groups: [
      { name: '雰囲気', tags: [
        ['epic','壮大'], ['cinematic','シネマ風'], ['dramatic','ドラマチック'], ['peaceful','穏やか'],
        ['mysterious','神秘的'], ['melancholic','憂鬱'], ['romantic','ロマンチック'], ['dark atmosphere','暗い雰囲気'],
        ['ethereal','幻想的'], ['dreamlike','夢のような'], ['magical','魔法的'], ['action-packed','アクション満載'], ['serene','静寂'],
      ]},
    ]},
    { id: 'negative', name: 'ネガティブ', negative: true, groups: [
      { name: '画質', tags: [
        ['worst quality','最低品質'], ['low quality','品質低下'], ['bad quality','低品質'], ['low resolution','低解像度'],
        ['blurry','ぼやけ'], ['out of focus','ピンぼけ'], ['pixelated','ピクセル化'], ['jpeg artifacts','JPEGノイズ'],
        ['noise','ノイズ'], ['grainy','粒状'], ['overexposed','露出過多'], ['underexposed','露出不足'],
      ]},
      { name: '文字・透かし', tags: [
        ['watermark','透かし'], ['signature','署名'], ['text','テキスト'], ['logo','ロゴ'],
      ]},
      { name: '人体の破綻', tags: [
        ['bad anatomy','解剖エラー'], ['bad hands','崩れた手'], ['malformed hands','変形した手'],
        ['extra fingers','余分な指'], ['missing fingers','指の欠如'], ['extra limbs','余分な手足'],
        ['missing limbs','手足の欠如'], ['floating limbs','浮いた手足'], ['disconnected limbs','切断された手足'],
        ['deformed','変形'], ['disfigured','奇形'], ['mutated','突然変異'], ['long neck','長い首'],
        ['bad proportions','悪いプロポーション'], ['gross proportions','変なプロポーション'],
        ['cloned face','クローン顔'], ['duplicate','重複'], ['ugly','醜い'],
      ]},
      { name: '構図の失敗', tags: [
        ['cropped','切れている'], ['out of frame','フレームアウト'], ['error','エラー'],
      ]},
    ]},
  ],
  presets: [
    { id: 'portrait', name: 'ポートレート',
      pos: ['masterpiece','best quality','ultra detailed','1girl','beautiful woman','looking at viewer','soft lighting','portrait','bokeh','sharp focus'],
      neg: ['blurry','bad anatomy','deformed','bad hands','watermark','low quality'] },
    { id: 'landscape', name: '風景',
      pos: ['masterpiece','best quality','8k','epic','cinematic','landscape','dramatic lighting','vibrant colors','volumetric light','sharp focus'],
      neg: ['blurry','low quality','watermark','text'] },
    { id: 'anime', name: 'アニメ',
      pos: ['masterpiece','best quality','anime','illustration','1girl','solo','looking at viewer','detailed eyes','vibrant colors','soft lighting'],
      neg: ['blurry','bad anatomy','deformed','extra limbs','watermark','low quality','realistic'] },
    { id: 'photo', name: '写真',
      pos: ['RAW photo','photorealistic','hyperrealistic','8k','ultra-high resolution','natural lighting','sharp focus','film grain'],
      neg: ['anime','illustration','painting','blurry','noise','watermark','deformed'] },
  ],
};
