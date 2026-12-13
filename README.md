# Prompt Atelier

Stable Diffusion WebUI **Forge** 用の、クリックで組み立てるプロンプトツールです。
日本語ラベル付きのタグを選ぶと、品質 → 画風 → 人物 → … の順に整ったプロンプトができあがり、
そのままコピーするか、ホストPCの Forge で画像を生成できます。

| | Windows 版 | Android 版 |
|---|---|---|
| 役割 | ホストPCで起動。Forge に生成を依頼し、画像を保存する | 外出先から操作する。タグ選びとコピーは端末だけでできる |
| ファイル | `PromptAtelier.exe` | `PromptAtelier.apk` |
| 生成 | このPCの Forge を直接使う | Tailscale 経由でホストPCに依頼する |

両方とも同じ画面（`web/`）を使っているので、操作方法は同じです。

## ダウンロード

GitHub の **Releases → 最新ビルド（latest）** から入手します。プッシュするたびに自動でビルドされます。

- `PromptAtelier.exe` … Windows 版
- `PromptAtelier.apk` … Android 版

## 使い始めるまで

### 1. Forge を API 付きで起動する（ホストPC）

Forge のフォルダにある `webui-user.bat` を開き、`COMMANDLINE_ARGS` に `--api` を足します。

```bat
set COMMANDLINE_ARGS=--api
```

`--listen` は不要です。スマホからの通信は Prompt Atelier が中継するので、Forge はPCの中だけで待ち受けたままで大丈夫です。

### 2. Windows 版を起動する（ホストPC）

`PromptAtelier.exe` をダブルクリックします。

- 初回は「Windows によって PC が保護されました」と出ることがあります。「詳細情報」→「実行」で起動できます（署名していない個人用アプリのため）。
- 初回はファイアウォールの許可を求められます。スマホから接続するために **プライベートネットワーク** を許可してください。
- 右上の「このPC・Forge 接続中」が緑になれば準備完了です。

ウインドウを閉じるとスマホからも接続できなくなります。外出中は最小化しておいてください。

### 3. Tailscale を入れる（ホストPCとスマホ）

外出先から自宅PCに安全につなぐため、無料の VPN「[Tailscale](https://tailscale.com/download)」を使います。ルーターの設定やポート開放は不要です。

1. ホストPCに Tailscale for Windows を入れ、ログインする
2. スマホに Tailscale アプリ（Google Play）を入れ、**同じアカウント**でログインする
3. スマホの Tailscale をオンにする

自宅の Wi-Fi にいるだけなら Tailscale なしでも接続できます。

### 4. Android 版を入れて接続する

1. スマホで `PromptAtelier.apk` をダウンロードして開き、インストールする（「提供元不明のアプリ」の許可を求められたら許可）
2. 初回起動で「接続と設定」が開くので、ホストPCの Prompt Atelier の ⚙（接続と設定）に表示される内容を入力する
   - **ホストのアドレス** … 「外出先（Tailscale）」の `http://100.x.x.x:7870`
   - **アクセスキー** … `XXXX-XXXX-XXXX` 形式のキー
3. 「保存して接続」を押し、右上が緑になれば完了です

## 使い方

- **タグ**：カテゴリを選んでタグをクリックするとポジティブに入ります。もう一度押すと外れます。右上の「ポジ／ネガ」で追加先を切り替えられます（PCでは右クリックで逆側に追加）。
- **自由入力**：一覧にない言葉を入力できます。日本語は英語に翻訳されます。「保存」でカテゴリのマイタグとして残せます。
- **プロンプト**：−／＋ で強さを 0.1 ずつ調整します。「最適な順序に並べ替え」がオンなら、クリックした順に関係なくカテゴリ順に出力します。WebUI のプロンプトを貼り付けて読み込むこともできます。
- **プリセット**：よく使う組み合わせを「＋ 今の内容を保存」で登録できます。
- **生成**：モデル・LoRA・サイズ・ステップ・CFG・サンプラー・スケジューラ・シード・枚数を選んで「生成する」（PCでは Ctrl+Enter）。途中経過のプレビューも出ます。
- **ギャラリー**：生成した画像を一覧で見られます。「この設定を再利用」でプロンプトと設定を呼び戻せます。Android では「端末に保存」で「ピクチャ/PromptAtelier」に保存します。

マイタグと自作プリセットはホストPCに保存され、PCとスマホで共有されます。

## データの保存場所（ホストPC）

| 内容 | 場所 |
|---|---|
| 生成した画像 | `ピクチャ\PromptAtelier\日付\` |
| 生成履歴 | `ピクチャ\PromptAtelier\history.jsonl` |
| 設定・アクセスキー | `%APPDATA%\PromptAtelier\config.json` |
| マイタグ・プリセット | `%APPDATA%\PromptAtelier\library.json` |
| ログ | `%APPDATA%\PromptAtelier\host.log` |

Forge のアドレスやポート（初期値 7870）は `config.json` で変更できます。Forge のアドレスは画面の ⚙ からも変えられます。

## うまくいかないとき

- **「Forge が応答しません」** … Forge が起動しているか、`--api` を付けたかを確認してください。
- **スマホから「接続できません」** … PCの Prompt Atelier が起動しているか、スマホの Tailscale がオンか、ファイアウォールで許可したかを確認してください。
- **「アクセスキーが違います」** … PC側でキーを作り直した場合は、スマホにも新しいキーを入れてください。

## 開発者向け

```
web/       共通の画面（HTML/CSS/JS）。タグ辞書は web/js/tags.js
host/      Windows 版。server.py（中継・履歴）と app.py（ウインドウ）
android/   Android 版。web/ をアプリに同梱して WebView で表示
```

- ホストをソースから動かす：`pip install -r host/requirements.txt` → `python host/app.py`（`--headless` でウインドウなし）
- APK をビルドする：`cd android && ./gradlew assembleRelease`（Android SDK が必要）

### Android 版の署名について

Android は「前と同じ鍵で署名されたアプリ」しか上書き更新できません。
リポジトリの Secrets に次の4つを登録すると、毎回同じ鍵で署名されます。

`ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD`

未登録のままだとビルドごとに鍵が変わるため、更新のたびにアンインストールが必要です（接続設定は入れ直し、マイタグはホストから戻ります）。
