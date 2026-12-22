# Privacy Policy — Study Shorts

Last updated: 2026-12-22

## English

Study Shorts ("the app") is a flashcard study app that stores all of your learning data in **your own Google Sheets spreadsheet and Google Drive**. The app does not operate any external servers and does not collect, transmit, or share your learning content with the developer or any third party. (One optional, anonymous exception: usage analytics — see below.)

### Data the app accesses

When you sign in with your Google account, the app requests the following OAuth scopes:

| Scope | Purpose |
|---|---|
| `spreadsheets` | Read and write your flashcards, ranks, study stats, and book layout in a spreadsheet you choose |
| `drive.readonly` | Read images you have linked in your spreadsheet so they can be shown on cards |
| `drive.file` | Upload images you share to the app (saved to a "StudyShorts" folder in your Drive) |

### How your data is stored

- All flashcard content, ranks, and settings are written **only to your own Google Spreadsheet**, which you select or create during setup.
- Images shared to the app are uploaded to your own Google Drive.
- The app stores your spreadsheet ID and sign-in state **locally on your device only**.

### Anonymous usage analytics

The app uses **Firebase Analytics** (Google Analytics for Firebase) to count anonymous usage events — for example "the app was opened", "a spreadsheet was connected", "a study session ended after N cards". These events let the developer see where users stop using the app and improve it.

- Events contain **no card text, no spreadsheet content, no email address, and no identifier linked to you**.
- Events are processed by Google under the [Firebase Analytics terms](https://firebase.google.com/terms/analytics).
- You can turn this off at any time: **Settings (設定) → 匿名の利用統計 → OFF**. Turning it off stops all future collection.

### Data sharing

The app shares your learning data with no one. Apart from the anonymous analytics events above, the only network requests it makes are to Google's official APIs (Sheets API v4, Drive API v3) over HTTPS, acting on your behalf with your OAuth token.

### Data deletion

- Uninstalling the app removes all local data.
- Your spreadsheet and Drive files remain under your control in your Google account; delete them at any time.

### Changes

This policy may be updated when the app's data handling changes. The latest version is always available at this URL.

### Contact

Developer: an individual developer (c0a2504494)

Contact: https://github.com/c0a2504494/study_shorts/issues

---

## 日本語

Study Shorts（以下「本アプリ」）は、学習データをすべて**あなた自身の Google スプレッドシートと Google ドライブ**に保存する暗記カードアプリです。外部サーバーは運営しておらず、開発者や第三者があなたの学習データを収集・送信・共有することはありません。（唯一の例外：後述の匿名の利用統計）

### アクセスするデータ

Google アカウントでサインインすると、以下の OAuth スコープを要求します。

| スコープ | 目的 |
|---|---|
| `spreadsheets` | 選択したスプレッドシート内のカード・ランク・学習統計・本棚レイアウトの読み書き |
| `drive.readonly` | スプレッドシート内にリンクされた画像をカードに表示するための読み取り |
| `drive.file` | アプリに共有された画像を Drive 内の「StudyShorts」フォルダへアップロード |

### データの保存先

- カード内容・ランク・設定はすべて**あなたが選択または作成した自分のスプレッドシート**にのみ書き込まれます。
- 共有された画像はあなた自身の Google ドライブにアップロードされます。
- スプレッドシート ID とサインイン状態は**端末内にのみ**保存されます。

### 匿名の利用統計

本アプリは **Firebase Analytics**（Google アナリティクス）を使い、「アプリが開かれた」「スプレッドシートが接続された」「N 枚目で学習を終了した」といった**匿名の操作イベント**を集計しています。開発者がどこでユーザーが離脱しているかを把握し、改善に役立てるためのものです。

- イベントにカードの文章・スプレッドシートの内容・メールアドレス・あなたを特定する情報は**一切含まれません**。
- 収集データは [Firebase Analytics の規約](https://firebase.google.com/terms/analytics)のもと Google が処理します。
- いつでもオフにできます：**設定 → 匿名の利用統計 → オフ**。以後の送信はすべて停止します。

### データの共有

本アプリはあなたの学習データを誰とも共有しません。上記の匿名の利用統計を除けば、行うネットワーク通信はあなたの OAuth トークンを用いた Google 公式 API（Sheets API v4 / Drive API v3）への HTTPS リクエストのみです。

### データの削除

- アプリをアンインストールすると端末内のデータはすべて削除されます。
- スプレッドシートや Drive ファイルはあなたの Google アカウント内に残るので、いつでも削除できます。

### 変更

データの取り扱いに変更がある場合、このポリシーを更新します。最新版は常にこの URL で確認できます。

### 連絡先

開発者: 個人開発者（c0a2504494）

お問い合わせ: https://github.com/c0a2504494/study_shorts/issues
