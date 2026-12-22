# OAuth スコープ整理と Google 審査用メモ

Play ストアで公開する前に決める必要がある「`drive.readonly` を残すか外すか」の判断材料。
審査フォームにそのまま貼れる英語の用途説明と、デモ動画の構成もここに置く。

最終更新: 2026-12-22

---

## 1. 現在要求しているスコープ

定義は [AuthManager.kt:28](../android/app/src/main/java/com/studyshorts/app/AuthManager.kt#L28)。

| スコープ | Google の分類 | アプリ内での実際の用途 |
|---|---|---|
| `spreadsheets` | sensitive | カード・ランク・学習統計・本棚レイアウトの読み書き（`Sheets API v4`、[api-bridge.js](../android/app/src/main/assets/www/api-bridge.js) から直接呼ぶ） |
| `drive.readonly` | **restricted** | ① `study_shorts` フォルダ内のスプレッドシート一覧の取得（[setup.html:462](../android/app/src/main/assets/www/setup.html#L462)）、② フォルダの検索・作成（[setup.html:520](../android/app/src/main/assets/www/setup.html#L520)）、③ カード画像の取得（[MainActivity.kt:260](../android/app/src/main/java/com/studyshorts/app/MainActivity.kt#L260) が `alt=media` で取得） |
| `drive.file` | 非 sensitive | 共有メニューから受け取った画像を `StudyShorts` フォルダへアップロード（[api-bridge.js:1780](../android/app/src/main/assets/www/api-bridge.js#L1780)） |

ポイント:

- **サーバーは存在しない。** すべて端末から Google API を直接叩く。データは保存も中継もされない。
- 画像表示は `drive.google.com/thumbnail?id=…` を WebView がインターセプトし、OAuth 付きの `alt=media` 取得に置き換えている（[api-bridge.js:344](../android/app/src/main/assets/www/api-bridge.js#L344)）。
- 一覧取得（`files?q='<folderId>' in parents`）は `drive.file` では**できない**（アプリが作成/選択したファイルしか見えない）。ここが `drive.readonly` を外せない唯一の理由。

参考: [制限付きスコープの審査](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) / [Drive のスコープ選択](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

---

## 2. 選択肢

### A. 現状維持（`drive.readonly` を残す）

- 追加実装ゼロ。いまの UX（初回起動で自動的にシートを見つけて接続）がそのまま動く。
- **制限付きスコープ審査**が必要。用途説明＋デモ動画＋（サーバー経由でデータを扱う場合は）CASA セキュリティ評価。
  本アプリはサーバーを持たないため CASA の対象外と解釈できるが、**該当有無は Google に確認する**こと（審査担当にそのまま質問してよい）。
- 審査が通るまで OAuth 同意画面は「テスト」状態で、テストユーザー（最大 100 人）しか使えない。

### B. `drive.readonly` を外す（`drive.file` のみに絞る）

- 審査は sensitive スコープのみ（`spreadsheets`）となり、**restricted 審査と CASA が不要**になる。通るまでの心理的・時間的コストが大きく下がる。
- 代わりに必要な改修:
  1. **Google Picker** を WebView に組み込み、ユーザーにシートと画像を選ばせる（Picker で選んだファイルは `drive.file` でアクセス可能になる）。
  2. [setup.html:462](../android/app/src/main/assets/www/setup.html#L462) の一覧取得を Picker に置き換える（「自動でシートを見つける」挙動は失われ、初回に 1 タップ増える）。
  3. [MainActivity.kt:260](../android/app/src/main/java/com/studyshorts/app/MainActivity.kt#L260) の画像取得は、Picker で選んだ画像のみ対象にする。
- 影響: 本棚ピッカーの自動一覧・シート自動作成の一部・既存の「フォルダ URL から画像を読む」導線が変わる。実装量は中規模（setup.html と画像経路の作り直し）。

### 推奨

**まず A で審査に出す。** 理由: 端末内処理のみでサーバーが無く、用途も「ユーザー自身のファイルを表示する」に閉じているため、制限付きスコープ審査の要求（用途の正当性・デモ動画）は満たしやすい。CASA が不要と確認できれば A が最短。
審査で CASA を要求された場合、または「テスト中 100 人」の制限を早く外したい場合に B へ切り替える。

---

## 3. 審査フォーム用テキスト（英語・そのまま貼る）

### スコープごとの用途説明

```
Study Shorts is a client-only flashcard app. All user data stays in the user's own
Google Drive and Google Sheets; the developer operates no server and never receives
user content.

https://www.googleapis.com/auth/spreadsheets
Read and write the flashcard spreadsheet the user selects or creates. Each sheet is
a "book", each row a card (question, answer, rank, study stats, bookshelf layout).

https://www.googleapis.com/auth/drive.readonly
1) List the spreadsheets inside the app's own "study_shorts" folder so the user can
   pick a shelf without typing IDs.
2) Locate/create that folder on first run.
3) Read the card images the user has placed in their own Drive and display them on
   the flashcard.
No file is copied, stored, or transmitted off the device. Requests go directly from
the device to Google APIs with the user's own OAuth token.

https://www.googleapis.com/auth/drive.file
Upload only the images the user explicitly shares to the app (share sheet) into the
user's own "StudyShorts" folder, and read back those same images to show them on a card.
```

### 「なぜ他に方法がないか」欄

```
The app is a local client for the user's own spreadsheet: without listing the Drive
folder, a first-time user cannot find the spreadsheet the app created for them, and
without read access the images the user already keeps in their own Drive cannot be
rendered on the flashcards. Drive's file-scoped alternative (drive.file) only exposes
files the app itself created or the user re-selected through Google Picker, which would
force every user to re-pick their own files on every launch.
```

---

## 4. デモ動画の構成（3〜5 分・英語ナレーション推奨）

1. アプリ起動 → 「Google でサインイン」→ **同意画面で要求スコープをはっきり映す**（ここが審査の主対象）
2. 初回セットアップ: `study_shorts` フォルダ内のシートが一覧に出る → 選ぶ（= `drive.readonly` の用途①）
3. 学習画面: 画像付きカードを表示（= `drive.readonly` の用途③）
4. 他アプリから画像を共有 → カードに追加 → Drive の `StudyShorts` フォルダに保存される様子（= `drive.file`）
5. 設定 → 「匿名の利用統計」をオフにできること（データセーフティ申告の裏付け）
6. アカウント切断 → 「データはユーザーの Drive に残る」ことを口頭で説明

---

## 5. 提出前チェックリスト

- [ ] プライバシーポリシーの URL を公開（`docs/` を GitHub Pages で配信 → `https://<user>.github.io/study_shorts/`）
- [ ] OAuth 同意画面にアプリ名・サポートメール・**公開済みポリシー URL** を設定
- [ ] デバッグ SHA-1 とリリース SHA-1 の両方の Android OAuth クライアントを登録
- [ ] 上の用途説明と動画を添えて審査を申請
- [ ] （A の場合）CASA 要否を審査担当に確認
- [ ] Play Console のデータセーフティで「匿名の利用統計あり・設定でオフ可」を申告
