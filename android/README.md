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

1. リリース用キーストアを作成 → `signingReport` / `keytool` でリリース SHA-1 を取得
2. 同じ OAuth クライアント設定にリリース SHA-1 の Android クライアントを**追加**
3. Play Console の「アプリ署名」で Google 管理の署名鍵を使う場合は、その最終 SHA-1 も登録要
4. **OAuth 同意画面の審査**: 外部公開するには Google へ審査提出が必要
   （スコープは sensitive 扱い。プライバシーポリシー URL と用途説明が必要。審査は数日〜数週間）
   - 未審査のままだと外部ユーザーは上限 100 人＋警告画面
   - **プライバシーポリシー**: `../docs/privacy-policy.md` に日英ドラフトあり。
     公開方法: GitHub でこのリポジトリを push → Settings → Pages →
     Source「Deploy from a branch」→ Branch `main` / フォルダ `/docs` → 保存。
     `https://<user>.github.io/<repo>/privacy-policy` が公開URLになる
     （`<user>`/`<repo>` は自分のものに置き換え。審査フォームにはこのURLを入力。
     ポリシー内の `<!-- TODO: 名前 / メールアドレス -->` を自分の連絡先に要置換）
5. `build.gradle.kts` の versionCode/versionName を上げて AAB を生成 → Play Console にアップロード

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

## アイコン

ランチャーアイコンはアダプティブアイコン（`res/drawable/ic_launcher_*`）。
minSdk 26 なので PNG mipmaps は不要。
Play ストア掲載用の 512px アイコンは `store-assets/play-icon.svg`
（PNG 変換は Android Studio の Image Asset Studio か任意の SVG→PNG ツールで）。
