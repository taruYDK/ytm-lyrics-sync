# 引き継ぎメモ

歌詞シンクロ（YouTube Music 向けの同期歌詞の拡張機能）を続けて作業する人が、最初に読むメモです。今の状態・きまり・手順・気をつけることだけをまとめています。

- これまでの作業の細かい記録（なぜそうなったか）：[docs/handover-history.md](docs/handover-history.md)（2026-12-18 まで）
- 公開した版ごとの変更：[CHANGELOG.md](CHANGELOG.md)、[docs/releases/](docs/releases/)
- 作り・開発の説明：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)、公開の手順：[docs/RELEASING.md](docs/RELEASING.md)

新しく作業したときは、下の「作業の記録」に短く足してください（何を・なぜ・どう確かめたか）。長くなったら、古いものを docs/handover-history.md の最後へ移します。

---

## 1. やり取りのきまり（ユーザーの要望）

- **説明はすべて日本語**。最後の報告だけでなく、作業の途中に出す短い一言（「〜を調べます」「テストが通りました」など）も日本語で書く。英語は使わない。
- 専門用語を避けた、やさしい日本語にする。
- 変更のたびに：テスト → このメモの更新 → コミットとプッシュ → 開発版 ZIP を作って渡す → 日本語で報告。
- ユーザーのメールアドレスなどの個人情報は、外のサービスへ送らない。
- GitHub のコミットメッセージも日本語で書く（2026-12-18 から。それより前のものは英語のまま）。
- このきまりは、毎回自動で読み込まれる [CLAUDE.md](CLAUDE.md) にも書いてある（2026-12-18、英語の報告が続いたため追加）。

## 2. 今の状態（2026-12-19）

| 項目 | 状態 |
| --- | --- |
| 公開中の版 | **v3.8.5**（2026-12-19、リリース「v3.8.5 — 行ごとの歌詞も左から塗る、ジャケットをくっきり」） |
| 作業中の版 | **3.8.6-dev**（v3.8.5 のあとの変更。下の「作業の記録」） |
| 作業ブランチ | `claude/github-content-review-ub7w55`（v3.8.5 の main から始め直した） |
| テスト | `npm run check` で 453 件すべて成功 |

## 3. 決まっていること

### 作らない・提案しないもの（ユーザーの判断）
- **デュエットの左右分け**（TTML の agent で 2 人目を右寄せ）
- **Spotify 風の見た目**（Apple 風と選べるようにする案も含めて）
- **間奏の点（• • •）**（一度作ってイマイチだった）
- **全画面歌詞の没入モードなど**（再生画面を開くと全画面になる、操作をマウスの位置に出す、右の情報パネル、歌詞タブを見ている間に上を隠す）
- **「…」メニューに「次の曲を表示」のオン・オフを足すこと**（設定画面にあるので不要）
- **dinggao の MCP サーバー**は追加しない
- **YouTube Music の歌詞をログイン情報（Cookie）付きで取ること**（アプリの 1 文字ずつ進む歌詞を取るため）。ログインなしの返事は、Android・iPhone アプリの頼み方でも行の文字だけか行ごとの時間だけで、1 文字ごとの時間はなかった（2026-12-18 に確認）。プライバシーポリシーの「ログイン情報は送らない」を守るため、今のままにする（ユーザーの判断）
- 全画面の「左／中央」ボタン（歌詞はいつも左寄せ。`fullscreenAlign` は古いバックアップのために残しているだけ）
- 削除済みで戻さないもの：歌詞を共有（カード画像）、LRC ファイルで保存、同期歌詞作成モード、右の歌詞パネル、ミニプレーヤー、読むモード、「その他」の同期タイミング（下のバーと重複）

### 見た目の方針
- Apple Music / Mac のアプリに寄せる。ただし完全な複製はしない（SF フォントや Apple のアイコンは使わず、パソコン標準の文字と自作の線画アイコン）。
- ガラス（Liquid Glass）は透明寄り。**文字のある部品に SVG のレンズを直接掛けない**（Chrome が低い解像度で描き、文字がにじむ）。ぼかし・レンズは文字の後ろの層（`::after`）に掛ける。
- 軽量モード・「透明度を下げる」では不透明に、「動きを減らす」（OS の設定と、設定画面の「アニメーション」）では動きを止める。
- 今の行：少し抑えた白（brightness .94）と細い縁取り。ほかの行は離れるほどぼかす（「現在行フォーカス」）。これから歌う行はより薄く。

### 公開（リリース）
- 版の付け方・公開の流れ・書き換える場所・リリースノートとタイトルの書き方・配布用 ZIP は、すべて [docs/RELEASING.md](docs/RELEASING.md) にまとめてある。公開するときはそれに沿う。
- 要点：公開のたびに最後の数字を 1 つ上げる（3.8.9 の次は 3.9.0）。開発版は次に出す番号＋`-dev`、正式版で `-dev` を外す。次に出すのは **v3.8.6**。

## 4. 作業の手順

### ビルドとテスト
- `src/content/*.js` は 1 つの `extension/content.js` にまとめて使う（並び順は `src/content-order.json`）。**src を変えたら `npm run build`**、確認は `npm run check`（まとめた物が最新か＋`node --test`）。`extension/content.js` もコミットする。
- ファイルどうしは同じ入れ物の中なので、ほかのファイルの関数は `typeof X === 'function'` で確かめてから呼ぶ。
- `extension/` に `*-test.js` / `*.test.js` という名前のファイルを置かない（テストとして実行されてしまう）。
- テストは `tests/*.test.mjs`。新しい修正には、なるべくテストを 1 つ足す（ソースの形を確かめるものが多い。テスト用の偽のページには `getElementById` などが無いことがあるので、`?.` で守る）。

### 開発版 ZIP（解凍するとすぐ manifest.json が出る形）
1. `npm run package` → `dist/ytm-lyrics-sync-v3_8_5` ができる（フォルダー名は公開した版）。
2. その中の `manifest.json` の `version_name` を `3.8.6-dev` に、`README.md` の 1 行目を `# 歌詞シンクロ v3.8.6-dev（開発版）` にする。
3. `rm -f out/ytm-lyrics-sync-v3.8.6-dev.zip && (cd dist/ytm-lyrics-sync-v3_8_5 && zip -qr ../../out/ytm-lyrics-sync-v3.8.6-dev.zip .)`
4. チャットに添付して渡す（`out/` は .gitignore 済み）。
- 正式版の ZIP は、版を上げてから同じ手順で `out/ytm-lyrics-sync-vX.Y.Z.zip`。

### 確認用ページ（プレビュー）
- `NODE_PATH=$(npm root -g) node scripts/preview/preview.mjs <出力先> [場面…]`：YouTube Music を真似た仮のページに拡張機能を入れてスクリーンショットを撮る（全部で 61 枚）。既知の警告は「next invalid-json」だけ。
- 環境変数：`PREVIEW_LRC`（歌詞）、`PREVIEW_START`（始める秒）、`PREVIEW_COVER=yellow|red`、`PREVIEW_SEED`（local storage に入れる JSON）、`PREVIEW_EVAL`（ページで動かす JS）、`PREVIEW_SCRIPT`（`run(tab, log)` を持つモジュール）、`PREVIEW_SCALE`、`PREVIEW_TAB=queue`、`PREVIEW_GUIDE=full`。
- 仮のプレイヤーは動画と別に自分で時間を進めるので、「一時停止中のシーク」などは再現できない。
- ローカル歌詞は行ごとに読まれる。**文字ごとの歌詞で試すとき**は、まとめた `extension/content.js` の `localLyricsResult` で `parseLRC(entry.rawLrc)` を `parseRichLrcWithWordRows(entry.rawLrc).lines` に、`"line"` を `"word"` に一時的に書き換える（`npm run build` で元に戻る）。形式は `[mm:ss.xx]行` の次の行に `<字:開始:終わり|…>`。
- sync の設定を変えるとき：`serviceWorkers()[0].evaluate(() => chrome.storage.sync.set({...}))`。

### 重さの測り方
- 実機：歌詞の「…」→「診断情報」を開くと計測が始まり、20 秒ほど使ってから「詳しい情報をコピー」。`Perf:` の行（遅いフレームの数・合計・最長、拡張自身の処理 `own=`、部品の数）と `Extension:`（版名）を見る。
- 確認用ページ：Chrome の LoAF（long-animation-frame）、CDP のトレース（`invalidationTracking` で「何が全部のスタイルを計算し直させたか」が分かる）、CPU を 1/4 に（`Emulation.setCPUThrottlingRate`）。測るたびに数がぶれるので、2 回以上測って比べる。

## 5. 重さ・不具合で分かったこと（同じ失敗をしないために）

- **大きな入れ物（全画面・パネル）に `:has()` を付けない**。中で何か 1 つ変わるたびに、YouTube Music のメニュー用の広いルールとまとめて「全部変わったかも」と扱われ、全部の歌詞のスタイルを計算し直す（全画面を開くと固まり、スクロールが止まった）。`element.matches(':has(…)')` も同じ。1 行の中だけを見る `:has()` は問題ない。テストで全画面への `:has()` を禁止している。
- **止まっている要素に `transform` を付けない**（`translateY(0)` でも、要素ごとに別の層になる）。文字ごとの歌詞は 1500 語近くあり、毎フレーム並べ直して重かった。休んでいる語は `transform: none`。
- 毎フレーム同じ値を属性や `classList` に書かない（変わったときだけ書く）。
- 位置を測る（`getBoundingClientRect` など）のは、何かを書き換えたあとにすると、そのたびにレイアウトをやり直す。測るものはまとめて測る（ink-center.js の `measureAll`）。
- 全画面を開いている間は、後ろの YouTube Music を描かない（`html.ytmls-fullscreen-still`、開いて 0.7 秒後から、閉じ始めに外す）。その間、横の歌詞は測らず（`scrollCurrentLineIntoView` は待つ）、勝手なスクロールも手のスクロール扱いにしない。
- 押すと縮むボタンは、端を押すと離したときに外にいてクリックにならない → button-springs.js で押している間ポインターをつかむ（`setPointerCapture`）。CSS の `:active` で大きく縮めない（中のアイコンを縮める）。
- 丸いボタンの × は、空きが半端なピクセル（11.5px など）になると半ピクセルずれて見える。丸の大きさと × の大きさの差を偶数にする。
- `overflow: hidden` を足すと、縦に並ぶ入れ物の中で縮められるようになる（`flex: none` で守る）。
- タイマーやアニメーションは、閉じたときに必ず止める（全画面の idle タイマーが閉じたあとも回り、全画面ごと残っていた）。ただし「開いている全画面か」で止めると、組み立て中の最初の 1 回も止まる → `box.inert`（閉じかけ）で判断する。
- 歌詞を追う毎フレームの処理は、一時停止中・歌詞を出していないときは止める（300ms ごとの tick と、play・seeked で再開）。
- 拡張機能自身の処理はふだん 1 秒あたり 1% 前後。重いと感じるときは、たいてい描画（スタイル・レイアウト・層・塗り）側。

## 6. どこに何があるか（主なもの）

| 場所 | 中身 |
| --- | --- |
| `src/content/state.js`・`settings.js` | 状態と設定の読み込み・変更の反映 |
| `src/content/lyrics-panel.js` | 歌詞の欄、「…」メニュー、歌詞ツールの画面、診断情報 |
| `src/content/timing-offset.js` | 歌詞の行の描画（`renderLines`）、タイミング調整、行のクリックで移動 |
| `src/content/tracking.js` | 今の行・今の語の追跡、行の波のスクロール、手のスクロール |
| `src/content/practice.js` | 全画面歌詞、曲ごとの表示設定（ふりがな・ローマ字・和訳）、歌詞の行の時刻 |
| `src/content/fullscreen-now.js` | 全画面の左側（ジャケット・再生位置・ボタン・音量）、止まったときに隠す、下の細い線 |
| `src/content/outro-next.js` | 曲の終わりの「次の曲」カードと残り時間のバー |
| `src/content/cover-sharpen.js` | ジャケットを 1200px の画像でくっきり（再生画面は srcset、全画面は practice.js から） |
| `src/content/track-search.js`・`providers.js`・`lyrics-storage.js`・`lyrics-prefetch.js` | 歌詞を探す・保存する・次の曲を先に探す |
| `src/content/readings.js`・`lyrics-translation.js` | ふりがな・カタカナ読み・ローマ字、和訳 |
| `src/content/glass-morph.js`・`pane-resize.js`・`glass-segment.js` | ガラスが伸びて開く動き、画面の伸び縮み、ガラスの粒の切り替え |
| `extension/apple-shell.js`・`.css` | Mac 風の画面（上のバー、サイドバー、動くジャケット背景） |
| `extension/player-bridge.js`・`bridge-channel.js` | YouTube Music 本体（ページ側）とのやり取り |
| `extension/button-springs.js`・`ink-center.js` | ボタンのばね、ボタンの文字を見た目の真ん中に |
| `extension/background.js`・`storage-broker.js` | 通信・保存の受け付け、元に戻す記録 |
| `extension/popup.*`・`backup.*`・`data-manager.js` | 設定画面、バックアップ画面 |
| `extension/style.css`・`liquid-glass.css`・`lyrics-motion.css` | 歌詞まわりの見た目、ガラス、動き |

新しい設定を足すとき：`state.js`・`settings.js`（読み込みと変更）・`popup.html`・`popup.js`（読み込みと保存）・`backup.js` の `SYNC_KEYS`・`backup-validation.js` の種類の一覧、の 6 か所。

## 7. 実機で確かめてほしいこと

- v3.8.5 の全画面：開いた直後の右上・左上のうっすら表示、マウスを止めると左の操作が消えて下に線・ジャケットが真ん中へ、歌詞の行にマウスを乗せると時刻。線の濃さ（白 40%）と時刻の文字の大きさは、気になれば調整する。
- v3.8.5 の拡張機能 OFF→ON：再生画面のジャケットが最初の ON と同じ大きさに戻るか（確認用ページには再生画面を囲む部分がなく再現できない）。
- v3.8.5 のジャケットの大きい画像：診断の「Player size」の img に `shown:1200px sharp:yes` と出れば効いている（実機で確認済み）。
- 一時停止中に曲の位置を動かしたとき、光る行がついてくるか（確認用ページでは再現できない）。
- 文字ごとの歌詞の重い曲（ガヴリールドロップキック、Better Lyrics Portato、144 行）：v3.8.4 で通常の画面は止まった回数 58 → 2 に。全画面もかなり軽くなった報告あり（「良くなった」）。

## 8. 作業の記録（v3.8.5 公開のあと）

- **2026-12-19 v3.8.5 を公開**（ユーザーがリリースを作成。ZIP 添付済み）。作業ブランチを main から始め直し、3.8.6-dev へ。v3.8.4〜v3.8.5 の間の作業の記録は docs/handover-history.md の最後へ移した。

- **2026-12-19 UI/UX の 3 案**（ユーザーの選択）
  - 「今の行へ」ボタン（案 1）は、もう「今の歌詞に戻る」（上のバー、戻るまでの輪つき。helpful-ui.js）と全画面の同じボタンがあった。案を出す前の確認で別の言葉で探して見落とした。ユーザーに伝えて相談中。案を出す前は、ボタンの文字だけでなく働き（`resumeTrackingAfterLyricsSeek` など）でも探す。
  - ジャケットを押すと全画面の歌詞（案 2）：practice.js。再生画面の大きいジャケット（動画のときは除く、拡張機能 ON のとき）を押すと `openPracticeFullscreen`。押した位置がジャケットの枠の中かで判断。Music Glass（music-glass.js）がジャケットのクリックをページ全体で止めているので、それより先に受ける window の capture で見張る（document どうしだと読み込み順しだいだった）。マウスの形は虫めがね（apple-shell.css、Music Glass の `cursor: default !important` より強い指定）。
  - 次の曲カードに歌詞の有無（案 3）：outro-next.js。先に見つかっていれば（または保存した歌詞・固定）「歌詞あり」、先に探して見つからなければ「歌詞なし」（lyrics-prefetch.js `prefetchedNoLyrics`）、まだ探している・先読みオフなら出さない。カードが出たあとで先読みが終わったら、タグと歌い出しの 1 行をその場で入れる（`refreshOutroNextLyrics`。先読みは最大 25 秒かかるので、短いアウトロではカードのほうが先に出る）。
  - プレビュー（作り物の「次に再生」と歌詞サイト）で、カードが出た直後は探し中でタグなし → 歌詞あり＋1 行／歌詞なし、ジャケットを押すと全画面・再生は止まらない・動画と OFF では開かない、を確認。テスト 452 件。

- **2026-12-20 全画面にも「…」メニュー**（ユーザーの要望）：practice.js `adoptPracticeMoreMenu`。全画面を開くと、歌詞の欄の `#ytmls-more` そのものを全画面の右上（× の左）へ移し、閉じるとき `returnPracticeMoreMenu` で元の場所へ戻す（中のボタンの働きはそのまま）。全画面はページ全体を覆ういちばん上の重なりなので、外に出る画面を開くもの（「歌詞の検索・編集」の組、タイミング調整、設定）は、全画面を閉じてから歌詞の欄の同じボタンを押し直す（`practiceMenuLeave`）。ふりがな・カタカナ読み・ローマ字・和訳・歌詞を読み込み直す・診断情報は全画面のまま。「全画面で表示」と A・A・A は全画面では隠す（全画面には A−/A+）。× と同じく近づいたときに出る（近さの判定に「…」も入れた）、メニューを開いている間は右上を出したまま、Esc はメニューを先に閉じる、メニューの高さは画面に合わせる（歌詞の欄は描かれていないので測れない）、「今の歌詞に戻る」は「…」のさらに左へ。プレビューで、移る・戻る、ローマ字は全画面のまま、Esc はメニューだけ、「歌詞を検索…」は全画面を閉じて検索の画面、開け閉めでメモリが増えないことを確認。テスト 453 件。
