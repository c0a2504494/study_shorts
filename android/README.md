# Study Shorts — Android アプリ

既存の GAS 版 UI（index.html）を WebView に載せ、`google.script.run` の呼び出しを
`api-bridge.js` が Google Sheets API v4 / Drive API v3 の直接呼び出しに置き換えた構成。

```
app/src/main/
├── java/com/studyshorts/app/
│   ├── MainActivity.kt   WebView ホスト・JS ブリッジ・Drive 画像プロキシ・TTS・共有/リマインダー受付
│   ├── AuthManager.kt    Google Sign-In + OAuth トークン供給
│   └── Reminder.kt       学習リマインダー（AlarmManager + 通知 + 再起動後の再スケジュール）
├── assets/www/
│   ├── index.html        既存 UI（api-bridge.js の <script> タグ追加済み）
│   ├── api-bridge.js     Code.gs 全関数の Sheets/Drive REST 移植 + shim
│   └── setup.html        サインイン + スプレッドシート選択画面
└── AndroidManifest.xml
```

## スプレッドシート側の仕様（Code.gs と同じ）

- シート = 本、行 = カード（A:問題 / B:答え / C:登録日 / D:ランク A|B|C / E〜G:コメント）
- H列: Drive フォルダ URL、I列: 背景画像 URL
- J2 背景確率、J4 固定背景、K2 連続ログイン、L2 最終ログイン
- M2 平均ランク、N2 今日の枚数、N4 累計枚数、O2 習得率設定
- P,Q 昇格カウント/目標
- `studyshorts_config`（非表示シート）に本棚レイアウト JSON を保存

## セットアップ（初回のみ・所要 20〜30 分）

### 1. Android Studio をインストール
https://developer.android.com/studio から。Android SDK（API 34）も一緒に入る。

### 2. Google Cloud プロジェクトを作る
1. https://console.cloud.google.com で新規プロジェクト（例: `study-shorts`）
2. 「API とサービス」→「ライブラリ」で以下を有効化:
   - **Google Sheets API**
   - **Google Drive API**
3. 「OAuth 同意画面」:
   - User Type: 外部
   - アプリ名: Study Shorts（自由）
   - スコープ追加:
     - `https://www.googleapis.com/auth/spreadsheets`
     - `https://www.googleapis.com/auth/drive.readonly`
     - `https://www.googleapis.com/auth/drive.file`（共有画像のアップロード用）
   - テストユーザー: 自分の Gmail を追加（未公開の間はテストユーザーのみ使用可）

### 3. Android OAuth クライアントを登録
1. デバッグ署名鍵の SHA-1 を取得:
   ```
   cd android
   ./gradlew signingReport        # または Android Studio の Gradle > signingReport
   ```
   `Variant: debug` の `SHA1` をコピー。
2. 「認証情報」→「認証情報を作成」→「OAuth クライアント ID」:
   - アプリの種類: **Android**
   - パッケージ名: `com.studyshorts.app`
   - SHA-1: 上でコピーしたもの
3. クライアント ID はコードに書く必要なし（パッケージ名+SHA-1 で紐付く）。

### 4. ビルドして実行
- `android/` を Android Studio で開く → 実機を USB 接続（開発者オプション＋USBデバッグ ON）
  またはエミュレータ → ▶ Run

初回起動: Google サインイン → スコープ許可 → **「Study Shorts」スプレッドシートを自動作成/接続 → 完了**。
（既存シートを使いたい場合は後からアプリ内の「スプレッドシート・アカウント」で切替可能。URL/ID の直接入力は折りたたみの予備手段）

## リリース（Play ストア公開時）

Play は 2026年8月31日以降、新規アプリに **targetSdk 36（Android 16）以上**を要求する。
本プロジェクトは `compileSdk = 36` / `targetSdk = 36` に設定済み（SDK Platform 36 と
build-tools 36.0.0 が必要）。

### 1. アップロード用キーストアを作る（初回のみ・絶対に失くさない）

パスワードを端末上で非表示入力し、キーストアと `keystore.properties` をまとめて作る場合:

```
cd android
node make-keystore.js
```

手動で作る場合:

```
cd android
keytool -genkeypair -v -keystore study-shorts-upload.jks -alias studyshorts -keyalg RSA -keysize 4096 -validity 10000
keytool -list -v -keystore study-shorts-upload.jks -alias studyshorts
```

`keystore.properties.example` を `keystore.properties` にコピーして 4 つの値を記入する
（`storeFile` は `android/` からの相対パス）。`keystore.properties` と `*.jks` は `.gitignore` 済み。

- `keystore.properties` があれば `assembleRelease` / `bundleRelease` は自動でリリース署名される
- 無ければ未署名ビルド（`app-release-unsigned.apk`）になるだけで、ビルド自体は通る
- キーストアとパスワードは**別々の場所にバックアップ**する。失くすと更新版を公開できなくなる
  （Play アプリ署名を有効にしていれば、アップロード鍵の再発行を申請できる）

### 2. OAuth クライアントにリリース SHA-1 を追加

上の `keytool -list -v` で出る SHA-1 を、デバッグ用と同じ Google Cloud プロジェクトの
Android OAuth クライアントとして追加する（パッケージ名は `com.studyshorts.app`）。

### 3. OAuth 同意画面の審査

スコープの内訳、`drive.readonly`（restricted）を残すか外すかの判断、
審査フォームに貼る英文の用途説明とデモ動画の構成は
[`../docs/oauth-verification.md`](../docs/oauth-verification.md) にまとめてある。

### 4. プライバシーポリシーを公開

原本は `../docs/privacy-policy.md`。`node make-privacy-page.js`（リポジトリ直下）で
`../docs/index.html` を生成してから push し、GitHub の Settings → Pages →
Source「Deploy from a branch」→ Branch `main` / フォルダ `/docs` を選ぶ。
公開URLは `https://<user>.github.io/<repo>/`（`<user>`/`<repo>` は自分のもの）。
Play Console と OAuth 審査フォームにはこのURLを入力する。

### 5. AAB を生成してアップロード

`build.gradle.kts` の versionCode/versionName を上げてから
`gradle bundleRelease` → `app/build/outputs/bundle/release/app-release.aab` を
Play Console にアップロードする。

## Drive 画像について

カード画像は `drive.google.com/thumbnail?id=…` のまま HTML に流れ、
WebViewClient がインターセプトして `alt=media` で OAuth 付き取得に変換する。
ユーザーの Drive ファイルは本人の権限でのみ読めるので、共有設定は不要。

## 共有メニューからのカード追加

他アプリの共有メニューから「Study Shorts」を選ぶと:

- **テキスト共有** → カード追加ダイアログが開き、問題欄にテキストが入った状態になる
- **画像共有** → 画像を Drive の `StudyShorts` フォルダへアップロードし、
  サムネイル URL を問題欄に入れた状態で追加ダイアログが開く

追加先の本はダイアログ内で選択する（既存のカード追加 UI をそのまま利用）。

## 離脱ポイントの集計（Firebase Analytics・任意）

「ユーザーがどこでアプリを辞めるか」を開発者向けに集計する仕組みを内蔵している。
`google-services.json` を置かなければ全コードは no-op なので、不要なら何もしなくてよい。

### 有効化（無料・5分）

1. https://console.firebase.google.com で新規プロジェクト（既存の Google Cloud
   プロジェクトを選んでもよい）
2. 「Android アプリを追加」→ パッケージ名 `com.studyshorts.app` で登録
3. `google-services.json` を `android/app/` に置く（.gitignore 済み・リポジトリには入らない）
4. ビルドすると `google-services` プラグインが自動適用され、Analytics が有効になる

### 記録されるイベント（カード内容・ユーザーID は一切含まない）

| イベント | タイミング | ファネルでの意味 |
|---|---|---|
| `app_launch` / `session_start`（自動） | 起動 | 入口 |
| `setup_shown` | セットアップ画面表示 | 初期設定に到達 |
| `sign_in_success` / `sign_in_failed` | Google サインイン結果 | サインイン離脱 |
| `sheet_connected` | スプレッドシート接続 | セットアップ完了 |
| `shelves_ready` | 本棚一覧の読込成功 | アプリ本体到達 |
| `study_start` | 空でないデッキ構築 | 学習開始 |
| `cards_5` / `cards_10` / `cards_25` / `cards_50` / `cards_100` / `cards_200` | セッション内 N 枚目到達 | 学習継続度 |
| `share_import` | 共有メニューから追加 | 共有導線の利用度 |
| `session_end` | アプリがバックグラウンドへ | **離脱ポイント**：`screen`（setup/title/books/feed）、`last_index`、`cards_seen`、`deck_size`、`sheet`、`duration_s` |

Firebase Console の「Analytics → イベント」で件数を確認し、
「分析（Explorations）→ ファネル」で `app_launch → sign_in_success → sheet_connected
→ shelves_ready → study_start → cards_10 → cards_50 → cards_100` を登録すると
各ステップの離脱率が可視化される。`session_end` の `screen` パラメータで
「どの画面で閉じたか」、`cards_seen` / `last_index` で「何枚目でやめたか」がわかる。

ユーザーは設定画面の「匿名の利用統計」でいつでもオフにできる
（OFF で以後の送信は全停止。プライバシーポリシーにも記載済み）。

## 残タスク・既知の制約

- 音声読み上げはネイティブ TTS ブリッジ経由で動作（api-bridge.js が speechSynthesis をポリフィル）
- **初回起動時マイグレーション**: 全カードのランクを一度だけ `C` にリセット
  （実行済みフラグは `studyshorts_config` シート / Document Properties に保存。
  Code.gs 側も同じ処理を持つので、ブラウザ版を先に開いても同じリセットが走る）
- GAS 版（Code.gs）は引き続きブラウザ用として残る。両方が同じシートを読み書きして互換
- 本棚レイアウトは両版とも `studyshorts_config` シートに保存するので並び順は共有される
  （Code.gs は旧 Document Properties の値をフォールバック読み込みして移行）

## 学習リマインダー

設定画面の「学習リマインダー」で時刻を選ぶと毎日その時刻に通知
（「なし」でオフ）。Android 13 以降は初回設定時に通知権限を求める。
時刻は端末側に保存され、再起動後も自動で再スケジュールされる。

## 学習タイマー

設定画面の「学習タイマー」で **10秒〜24時間** の範囲から選んで開始する
（プリセット 10秒/30秒/1分/3分/5分/10分/15分/25分/30分/45分/60分/90分/120分＋カスタムの 時/分/秒）。

- 開始すると画面上部の HUD に残り時間が出る（残り10秒以下で赤く点滅）
- 0 になったら開いているダイアログを閉じて**強制タイトル画面へ戻る**（トーストで通知）
- 残り時間は「終了予定時刻」から毎秒計算するので、バックグラウンドやスリープでもずれない
- 終了予定時刻は `localStorage`（キー `studyTimer`）に保存され、アプリ再起動後も継続する
- 停止は設定画面の「タイマーを停止」から

## アイコン

ランチャーアイコンはアダプティブアイコン（`res/drawable/ic_launcher_*`）。
minSdk 26 なので PNG mipmaps は不要。

Play ストア掲載用の画像は `store-assets/play-icon.svg` を原本に
`node store-assets/make-store-graphics.js` で生成する（Edge/Chrome をヘッドレス起動）。

- `store-assets/icon-512.png` — 512×512（角丸なしの正方形で出力）
- `store-assets/feature-graphic-1024x500.png` — 1024×500

スクリーンショット（4〜6 枚・最短辺 1080px 以上）は実機で撮る。
