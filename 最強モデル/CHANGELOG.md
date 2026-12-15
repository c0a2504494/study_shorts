# 最強モデル — 改善ログ

`index.html` の実験コピーに対して、改善ポイントの発見→修正→検証を繰り返す。
検証: `node make-preview.js <mode>` で `preview-<mode>.html` を生成し html_preview で目視確認。
モード: `title` / `books` / `booksEdit` / `study` / `studyRevealed` / `settings`

## 改善サイクル

| # | 発見したポイント | 修正 | 検証 |
|---|---|---|---|
| 1 | タイトル画面がロゴ文字+ボタンのみで素っ気ない | 炎ロゴSVG・キャッチコピー・ボタンのグラデーション/影を追加 | preview-title で目視OK |
| 2 | 「Aランク」ラベルが54px幅で潰れて表示 | `.known-action .action-label` を nowrap+10px に | preview-study で確認 |
| 3 | 表紙の名前が単語途中で改行（Demo/Basi c, TOE IC） | 区切り文字の後にゼロ幅スペースを挿入 | preview-books で確認 |
| 4 | `hidden` 属性が `display:flex` に負けてリマインダー行が表示される（実バグ） | `[hidden]{display:none!important}` を追加。**本家 index.html ×2 にも適用済み** | preview-settings で行が消えることを確認 |
| 5 | 表/裏の状態が分からない・タップ操作が不明 | 未使用の `.mode-pill` を「問題・タップで答え」/「答え」表示に有効化（絶対配置、画像カードでは非表示） | preview-study で確認 |
| 6 | 空状態がテキスト1行のみ | 炎アイコン＋縦中央フレックスレイアウト | 構文OK |
| 7 | カード一覧にランクが見えない | テーブルにランク列を追加 | 構文OK |
| 8 | ブーストボタンの aria-label が旧称「本気」 | 「ブースト：もう一度出題する」に統一 | — |
| 9 | `surpriseMasteredPool`/`injectSurpriseMastered` が常に空のデッドコード | 削除し weightedDeck を簡素化 | 構文OK |
| 10 | updateSlides の aria-label が旧称「本気」のまま残存 | 「ブースト：…」に統一 | — |
| 11 | コメントパネルが英語混じり（"Comments"/"@comment_e"/英文ガイド） | 「コメント N」/「コメント E」/日本語ガイドに | preview-comments で確認 |
| 12 | トースト・空メッセージの英語残り（"Images n"/"n day streak"/Drive エラー文） | 日本語化 | 構文OK |
| 13 | 複数本選択時ラベル「n Books」、無選択時「Book」が英語 | 「n冊をまとめて学習中」「本を選択」に | 構文OK |
| 14 | UP/DOWN ボタンの aria が「グッド/バッド」、Drive ボタンが英語 | 表示名に統一「UP：ランクを1段階上げる」等、「Driveで開く」 | — |
| 15 | カード左下アバターが固定「E」で更新されない | 本名の先頭文字を表示（複数選択時は冊数） | preview-study で確認 |
| 16 | ランクバッジが白一色で区別しにくい | A=金/B=シアン/C=ローズに色分け（カード面＋一覧表） | preview-study/cardTable で確認 |
| 17 | カード一覧ヘッダーが縦積みに潰れる | 「番号」に短縮＋列幅調整＋th nowrap | preview-cardTable で確認 |
| 18 | タイトル「始める」ボタンが暗く沈む | 緑グラデ＋グローで主ボタンらしく | preview-title で確認 |
| 19 | 本棚の表紙に枚数が分からない | 表紙左下に「n枚」バッジ追加 | preview-books で確認 |
| 20 | エディタのステータス文言がエラー色っぽいピンク | ニュートラルなグレー緑に | preview-cardTable で確認 |
| 21 | エフェクト初期表示「HARD」が残存 | 空に（visible時のみ表示） | — |
| 22 | シークバーつまみ8pxで見えにくい | 12px＋グロー、トラック3pxに | preview-study で確認 |
| 23 | 進捗カウンタ初期「0 / 0」 | 未ロード時は「— / —」 | — |
| 24 | Android WebView で prompt/confirm が出ない実バグ | MainActivity に `webChromeClient` 追加（**本家にも適用済み**） | — |
| 25 | 表紙・サイドボタンに押下フィードバック無し | `:active` で scale 縮小 | — |
| 26 | 追加ダイアログのエラー文言「問題の…」 | 「表のテキストを入力してください」に | — |
| 27 | 本棚画面（最強モデルのみ）のUI刷新：上部にボタン5〜6個が密集、棚外の `Demo/数学公式` が `英語` 棚の中に見える、表紙の `📖` 絵文字が浮く、整理モードの階層・操作が分かりにくい | ヘッダーに冊数バッジ＋「並べ替え／✓完了」を配置、下部に固定の学習ドック（選んだ本で学習／複数選択時のみ選択解除）、棚ごとのベイ分離＋「棚ごと選択」ボタン、6色の低グレア装丁カバー（背表紙立体感・プレフィックス分離）、整理モードのインデント階層＋ミニカラー見本＋操作ラベル明確化 | preview-books / preview-booksEdit / 複数選択で確認 |
| 28 | 学習画面の「問題・タップで答え」ピルが不要、学習状況パネルに同じA/B/Cデータの折れ線2種・棒・表が4重に並び冗長 | `.mode-pill` を削除。学習状況（`#masteryPanel`）を「本の概要＋Aランク率＆3色スタックバー」「今日／累計学習回数」「A/B/C色分けランク内訳」（＋複数冊時の本ごとの記録）に集約し、本番Web・Android版・最強モデルすべてに反映 | preview-study / preview-mastery（390px・728px）で確認 |
| 29 | 本棚から復習優先度が分かりにくい／学習状況が見るだけで止まる | 本棚の表紙下端に細い習得度バーを追加（`sourceItems`・`deckStats`・`localStorage`キャッシュ連携、未取得本は非表示）。学習状況のA/B/C各行をタップ可能にし、そのランクだけに絞って即学習開始＋絞り込み中表示＆ワンタップ解除を実装（Web・Android・最強モデルすべてに反映） | preview-books / preview-mastery / 絞り込み状態で確認 |
| 30 | 絞り込み中の視認性・カード一覧の検索編集・本棚検索・トロフィー進捗の統合 | ①学習画面HUDに絞り込み中ミニバッジ（`Cのみ ×`等、タップで解除）追加、②カード一覧にキーワード検索・A/B/Cフィルタ・行タップ編集を追加、③本棚に常時表示の検索バーを追加、④学習状況の「今日の学習」に次トロフィー進捗行を追加（Web・Android・最強モデルすべてに反映） | preview-books / preview-cardTable / preview-mastery / preview-study-filtered で確認 |
| 31 | トロフィーシステムの改善（#2・#3・#4・#5） | ②銅/銀/金の専用SVGトロフィー化＋目盛り付き進捗バー追加、③全教材の今日の合計（`bySheet`集計）で判定し本切替時の矛盾を解消＋左上ボタンの本棚スワイプ連動、④目標回数を `20 / 50 / 100回` に見直し、⑤通算獲得数・連続達成日数の保存と表示を追加（Web・Android・最強モデルすべてに反映） | preview-trophy-62 / preview-trophy-empty / preview-mastery で確認 |
| 32 | カード追加／編集で A列・B列に画像を直接入れられるように対応 | `#cardEditor` の表（A列）・裏（B列）に「画像を選ぶ」ボタン＋サムネプレビュー＋解除ボタンを追加し、画像カード編集ロックを解除。Android は `MainActivity.kt`（`onShowFileChooser`）＋ `api-bridge.js`（`uploadStudyCardImage` で Drive 自動アップロード）、ブラウザデモ時はローカル縮小 DataURL で即時テスト可能に | preview-cardAdd / ライブプレビューで確認 |
| 33 | 初期起動時にブーストボタンが見えない（初期値が自動ブースト） | `boostMode` の初期値および未保存時フォールバックを `'manual'`（手動ブースト）に変更（Web・Android・最強モデルすべてに反映） | preview-study でブーストボタン表示を確認 |
| 34 | Aランクになったカードやブースト生成コピーが再出題される | 通常学習（`rankFilterIsAll()`）の `activePool()` から Aランクを完全除外。学習中にAランク到達時は `pruneMasteredFromDeck()` でブースト生成分を含む他のコピーを即時削除し、次のカードへ移動時に元のカードもデッキから完全除去（明示的な「Aランク絞り込み」時は閲覧可能） | ライブブラウザ E2E テストで確認 |
| 35 | 本棚の操作導線スリム化（本の隣に＋、表紙右上に⋮、棚ごと選択・子棚・並べ替え時の棚追加を削除） | 各棚の本の隣に「＋ 本を追加」スロットを配置（`Code.gs` / `api-bridge.js` に `createStudyBook` 追加）、表紙右上に `⋮` メニュー（「カードを追加」「カード一覧」）を追加し上部のカード追加ボタンを撤去、棚ごと選択・子棚・並べ替え時の棚追加を削除（棚追加は本棚下部に配置） | preview-books / preview-booksEdit / メニューで確認 |
| 36 | タイトル↔本棚の遷移アニメーション削除＆フォルダごとの横スライド本棚化 | `.title-screen` のフェードを削除し `titleStart` / `showTitleScreen` で `openBooks(true)` による即時切替に変更。各棚の `.shelf-grid` を横スクロール（`flex-nowrap`＋`scroll-snap`＋ページスワイプ干渉除外）へ変更 | preview-books（390px・728px）で確認 |
| 37 | カード一覧の「教材」選択ドロップダウンが不要＆デモ時に未読込本のカードが空になる | `#cardTableDeck` プルダウンを削除し見出しへ対象教材名を表示。デモ時に別本の一覧を開いてもサンプル＋追加カードが表示されるよう修正 | preview-cardTable で確認 |
| 38 | 本棚検索が本・棚名のみ対象 | 検索クエリ時に読み込み済みカードの表/裏/コメントも検索し「カード n件」セクションを下部に表示。タップでその本のカード一覧をクエリ引き継ぎで開く（Web・Android・最強モデルすべてに反映） | preview-booksSearch で確認 |
| 39 | 本の並べ替えが編集モードのハンドルドラッグのみで面倒、フォルダをルートへドロップ時に moveBookNodeToRoot 内で未定義変数参照による ReferenceError | (1) 通常モードで表紙を長押し(480ms)してそのまま横スライドで並べ替え（同棚内の位置交換・別棚への移動・空棚への投入に対応、ギャップ表示・端自動スクロール・バイブ付き）(2) moveBookNodeToRoot の死に条件式を除去（すべてに反映） | preview-books で回帰なしを確認、ドラッグ実機確認は未実施 |
| 40 | トロフィー・設定が端末ローカル(localStorage)のみで端末間同期されない／新規スプレッドシートが空で使い始め方が分からない | (1) `studyshorts_config` シートに `uiPrefs`/`trophies` を JSON 保存し updatedAt による last-write-wins で双方向同期（Code.gs/api-bridge に getAppCloudState/saveAppCloudState 追加、保存時に900msデバウンスpush）(2) `getStartupData` で全シートにカードが無い初回のみ先頭シートにチュートリアル5枚を自動投入（`starterTemplate` フラグで1回限り） | 構文チェック・parity確認（実機/GAS動作はデプロイ後に確認） |
| 41 | PC/マウス環境で棚の表紙列を掴んで左右に引きずってもスクロールせず、画面に収まらない奥の本が見えない | shelf-grid にポインタドラッグスクロール追加（7px閾値、scroll-snap一時解除、グリッドへポインタキャプチャ、350msクリック抑制を表紙/追加スロット/⋮に適用、長押し並べ替えドラッグ中は無効化）。縦ホイールも横スクロールにマップ。タッチは従来どおりネイティブ pan | 構文チェック・parity確認（実機はタッチのネイティブスクロールで動作、PCはマウスドラッグで動作） |
| 42 | 見た目が汎用的なシステムフォントで機械的な印象 | 全書式を行書体へ統一：Google Fonts「Yuji Syuku」を読み込み body フォントを行書体スタックに置換（HG行書体/DF行書体/Hannotate等ローカル行書体をフォールバック）、input/textarea/select の継承リセット追加、一括追加textarea の monospace 指定を除去。setup.html も同様に変更 | preview-books/preview-study で描画確認、parity・構文チェック済み |
| 43 | 全面行書体(Yuji Syuku)だと小文字UIの可読性が悪い | フォントを用途別に配分：本の題名(.book-name/.book-card-menu-title)=Kiwi Maru、タイトル類(h1-h3/.title-tagline/#bookTitle/棚ラベル)=Zen Kurenaido、その他本文はシステムフォントへ戻す。一括追加textareaのmonospace復元。setup.htmlも同配分 | preview-books/preview-title で描画確認、parity・構文チェック済み |
| 44 | 学習画面左下のアバター丸がラベル先頭文字(「Demo/TOEIC」→D)を表示し、本の識別にならない | 最後の / の後ろの先頭文字を表示するよう変更（「Demo/Basic」→B）。/ が無い場合は従来どおり先頭文字 | preview-study で確認、parity・構文チェック済み |
