# 引き継ぎメモ

歌詞シンクロ（YouTube Music 向けの同期歌詞の拡張機能）を続けて作業する人が、最初に読むメモです。今の状態・きまり・手順・気をつけることだけをまとめています。

- これまでの作業の細かい記録（なぜそうなったか）：[handover-history.md](handover-history.md)（2026-12-21 まで）
- 公開した版ごとの変更：[CHANGELOG.md](../CHANGELOG.md)、[releases/](releases/)
- 作り・開発の説明：[DEVELOPMENT.md](DEVELOPMENT.md)、公開の手順：[RELEASING.md](RELEASING.md)

新しく作業したときは、下の「作業の記録」に短く足してください（何を・なぜ・どう確かめたか）。長くなったら、古いものを handover-history.md の最後へ移します。

---

## 1. やり取りのきまり（ユーザーの要望）

- **説明はすべて日本語**。最後の報告だけでなく、作業の途中に出す短い一言（「〜を調べます」「テストが通りました」など）も日本語で書く。英語は使わない。
- 専門用語を避けた、やさしい日本語にする。
- 変更のたびに：テスト → このメモの更新 → コミットとプッシュ → 開発版 ZIP を作って渡す → 日本語で報告。
- ユーザーのメールアドレスなどの個人情報は、外のサービスへ送らない。
- GitHub のコミットメッセージも日本語で書く（2026-12-18 から。それより前のものは英語のまま）。
- このきまりは、毎回自動で読み込まれる [CLAUDE.md](../CLAUDE.md) にも書いてある（2026-12-18、英語の報告が続いたため追加）。

## 2. 今の状態（2026-12-22）

| 項目 | 状態 |
| --- | --- |
| 公開中の版 | **v3.8.6**（2026-12-22、リリース「v3.8.6 — 次の曲カードを押して進む、曲ごとの音量をそろえる」） |
| 作業中の版 | **3.8.7-dev**（v3.8.6 のあとの変更。下の「作業の記録」） |
| 作業ブランチ | `claude/github-content-review-ub7w55`（v3.8.6 の main から始め直した） |
| テスト | `npm run check` で 508 件すべて成功 |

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
- 版の付け方・公開の流れ・書き換える場所・リリースノートとタイトルの書き方・配布用 ZIP は、すべて [RELEASING.md](RELEASING.md) にまとめてある。公開するときはそれに沿う。
- 要点：公開のたびに最後の数字を 1 つ上げる（3.8.9 の次は 3.9.0）。開発版は次に出す番号＋`-dev`、正式版で `-dev` を外す。次に出すのは **v3.8.7**。

## 4. 作業の手順

### ビルドとテスト
- `src/content/*.js` は 1 つの `extension/page/content.js` に、`src/apple-shell/*.js` は `extension/page/apple-shell.js` にまとめて使う（並び順は `src/content-order.json`・`src/apple-shell-order.json`）。**src を変えたら `npm run build`**、確認は `npm run check`（まとめた物が最新か＋`node --test`）。まとめた 2 つもコミットする（直接は編集しない）。
- ファイルどうしは同じ入れ物の中なので、ほかのファイルの関数は `typeof X === 'function'` で確かめてから呼ぶ。
- `extension/` に `*-test.js` / `*.test.js` という名前のファイルを置かない（テストとして実行されてしまう）。
- 書き方は `npm run format`（Prettier、決まりは `.prettierrc.json`）でそろえる。順番は format → build → check。`prefer-const` の自動修正は使わない（ファイルをまたいで代入する変数が壊れる）。
- テストの確かめは `tests/assert.mjs` から読む（改行・空白・かっこの付け方の違いを気にしない `match`）。
- 「…」から開く画面は、`src/content/lyrics-candidates.js` の `openToolsPane`・`closeIfPaneOpen`・`paneButton`・`paneCloseButton`・`paneMessage` を使って作る。
- テストは `tests/*.test.mjs`。新しい修正には、なるべくテストを 1 つ足す（ソースの形を確かめるものが多い。テスト用の偽のページには `getElementById` などが無いことがあるので、`?.` で守る）。

### 開発版 ZIP（解凍するとすぐ manifest.json が出る形）
1. `npm run package` → `dist/ytm-lyrics-sync-v3_8_6` ができる（フォルダー名は公開した版）。
2. その中の `manifest.json` の `version_name` を `3.8.7-dev` に、`README.md` の 1 行目を `# 歌詞シンクロ v3.8.7-dev（開発版）` にする。
3. `rm -f out/ytm-lyrics-sync-v3.8.7-dev.zip && (cd dist/ytm-lyrics-sync-v3_8_6 && zip -qr ../../out/ytm-lyrics-sync-v3.8.7-dev.zip .)`
4. チャットに添付して渡す（`out/` は .gitignore 済み）。
- 正式版の ZIP は、版を上げてから同じ手順で `out/ytm-lyrics-sync-vX.Y.Z.zip`。

### 確認用ページ（プレビュー）
- `NODE_PATH=$(npm root -g) node scripts/preview/preview.mjs <出力先> [場面…]`：YouTube Music を真似た仮のページに拡張機能を入れてスクリーンショットを撮る（全部で 61 枚）。既知の警告は「next invalid-json」だけ。
- 環境変数：`PREVIEW_LRC`（歌詞）、`PREVIEW_START`（始める秒）、`PREVIEW_COVER=yellow|red`、`PREVIEW_SEED`（local storage に入れる JSON）、`PREVIEW_EVAL`（ページで動かす JS）、`PREVIEW_SCRIPT`（`run(tab, log)` を持つモジュール）、`PREVIEW_SCALE`、`PREVIEW_TAB=queue`、`PREVIEW_GUIDE=full`。
- 仮のプレイヤーは動画と別に自分で時間を進めるので、「一時停止中のシーク」などは再現できない。
- ローカル歌詞は行ごとに読まれる。**文字ごとの歌詞で試すとき**は、まとめた `extension/page/content.js` の `localLyricsResult` で `parseLRC(entry.rawLrc)` を `parseRichLrcWithWordRows(entry.rawLrc).lines` に、`"line"` を `"word"` に一時的に書き換える（`npm run build` で元に戻る）。形式は `[mm:ss.xx]行` の次の行に `<字:開始:終わり|…>`。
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
- **書き換えた直後に位置や `innerText` を読まない・`scrollTo` しない**。そのたびに画面全体の測り直しが起きる。曲の変わり目は YouTube Music 側もまとめて書き換えた直後なので、1 回が 100ms を超えることがある（実機で合わせて 0.7 秒止まった）。文字だけなら `textContent`、上へ戻すのは `resetLyricsScrollPosition`（同じ処理の中で何度呼んでも 1 回だけ動く）。
- 歌詞を追う毎フレームの処理は、一時停止中・歌詞を出していないときは止める（300ms ごとの tick と、play・seeked で再開）。
- 拡張機能自身の処理はふだん 1 秒あたり 1% 前後。重いと感じるときは、たいてい描画（スタイル・レイアウト・層・塗り）側。

## 6. どこに何があるか（主なもの）

`extension/` は役割ごとのフォルダーに分けてある（2026-12-22 から）：`page/`（YouTube Music のページで動くもの）、`styles/`（そのページの見た目）、`popup/`（設定画面）、`backup/`（バックアップの画面）、`background/`（裏方と、ふりがなの辞書を引く所）、`shared/`（2 か所以上で使うもの）、`icons/`、`vendor/`（同梱の辞書）。`manifest.json` だけは一番上に置く決まり。これより前の記録に出てくる場所は、分ける前のもの。
- 場所の書き方：HTML と `importScripts` は**そのファイルから見た場所**（`../shared/…`）、`manifest.json`・`chrome.runtime.getURL`・`createDocument` は **`extension/` から見た場所**（`popup/popup.html`）。`tests/layout.test.mjs` が、全部のフォルダーのリンク先があるかを確かめる。

| 場所 | 中身 |
| --- | --- |
| `extension/shared/settings-schema.js` | **設定の一覧**（初めの値・とれる値・バックアップに入れるか）。ページ・設定画面・バックアップが同じ一覧を使う |
| `src/content/state.js`・`settings.js` | 状態と設定の読み込み・変更の反映 |
| `src/content/lyrics-panel.js`・`lyrics-panel-build.js` | 歌詞の欄と「…」メニュー（置く・更新する／組み立てる） |
| `src/content/lyrics-candidates.js`・`lyrics-panes.js`・`diagnostics.js` | 歌詞候補、言葉を探す・検索・編集・追加の画面、診断情報 |
| `src/content/timing-offset.js`・`timing-popover.js` | タイミング調整（計算と保存／再生バーのボタンと小さな画面） |
| `src/content/lyrics-lines.js` | 歌詞の行の描画（`renderLines`）、行のクリックで移動 |
| `src/content/tracking.js` | 今の行・今の語の追跡、行の波のスクロール、手のスクロール |
| `src/content/practice.js`・`practice-menu.js` | 曲ごとの表示設定（ふりがな・ローマ字・和訳）と「…」メニューの切り替え、ジャケットを押す動き、歌詞の行の時刻 |
| `src/content/practice-fullscreen.js`・`practice-fullscreen-lyrics.js` | 全画面の開け閉め・背景・ジャケットが飛ぶ動き、全画面の歌詞 |
| `src/content/fullscreen-now.js` | 全画面の左側（ジャケット・再生位置・ボタン・音量）、止まったときに隠す、下の細い線 |
| `src/content/outro-next.js` | 曲の終わりの「次の曲」カードと残り時間のバー |
| `src/content/cover-sharpen.js` | ジャケットを 1200px の画像でくっきり（再生画面は srcset、全画面は practice.js から） |
| `src/content/track-search.js`・`providers.js`・`lyrics-storage.js`・`lyrics-prefetch.js`・`lyrics-show.js` | 歌詞を探す・保存する・次の曲を先に探す・見つかった歌詞を画面へ |
| `src/content/playback-guard.js` | 曲の変わり目の見張り（前の曲の時刻で歌詞が動かないようにする） |
| `src/content/readings.js`・`lyrics-translation.js` | ふりがな・カタカナ読み・ローマ字、和訳 |
| `src/content/glass-morph.js`・`pane-resize.js`・`glass-segment.js` | ガラスが伸びて開く動き、画面の伸び縮み、ガラスの粒の切り替え |
| `src/apple-shell/*.js`・`extension/styles/apple-shell.css` | Mac 風の画面（上のバー、サイドバー、動くジャケット背景） |
| `extension/page/player-bridge.js`・`extension/page/bridge-channel.js` | YouTube Music 本体（ページ側）とのやり取り |
| `extension/page/button-springs.js`・`extension/shared/ink-center.js` | ボタンのばね、ボタンの文字を見た目の真ん中に |
| `extension/background/`（`background.js`・`storage-broker.js` など） | 通信・保存の受け付け、元に戻す記録 |
| `extension/popup/`・`extension/backup/` | 設定画面（歌詞の提供元の並びは provider-list.js）、バックアップ画面（設定の中に重ねて出す：popup/backup-view.js。削除・復元の確認は backup/confirm.js） |
| `extension/styles/style.css`・`liquid-glass.css`・`lyrics-motion.css` | 歌詞まわりの見た目、ガラス、動き |
| `extension/styles/playing-screen.css` | YouTube Music の再生バー・上のバー・再生画面の開き閉じの見た目 |

新しい設定を足すとき：(1) `extension/shared/settings-schema.js` の一覧に 1 行、(2) `extension/popup/popup.html` にスイッチや選ぶ欄（スイッチの id は「設定の名前＋Toggle」。最初がオンなら `checked`）、(3) 使う所。歌詞のページで使うなら `state.js` の `PAGE_SETTINGS` にも名前を足す。保存・読み込み・失敗したら戻す・バックアップは一覧から自動で付き、`tests/settings.test.mjs` が全部の設定を確かめる。

## 7. 実機で確かめてほしいこと

- v3.8.5 の全画面：開いた直後の右上・左上のうっすら表示、マウスを止めると左の操作が消えて下に線・ジャケットが真ん中へ、歌詞の行にマウスを乗せると時刻。線の濃さ（白 40%）と時刻の文字の大きさは、気になれば調整する。
- v3.8.5 の拡張機能 OFF→ON：再生画面のジャケットが最初の ON と同じ大きさに戻るか（確認用ページには再生画面を囲む部分がなく再現できない）。
- v3.8.5 のジャケットの大きい画像：診断の「Player size」の img に `shown:1200px sharp:yes` と出れば効いている（実機で確認済み）。
- 一時停止中に曲の位置を動かしたとき、光る行がついてくるか（確認用ページでは再現できない）。
- 文字ごとの歌詞の重い曲（ガヴリールドロップキック、Better Lyrics Portato、144 行）：v3.8.4 で通常の画面は止まった回数 58 → 2 に。全画面もかなり軽くなった報告あり（「良くなった」）。

## 8. 作業の記録（v3.8.6 公開のあと）

- **2026-12-22 v3.8.6 を公開**（ユーザーが取り込み依頼 #22 を取り込み、リリースを作成。添付の ZIP は渡した物と同じ中身と確認）。作業ブランチを main から始め直し、3.8.7-dev へ。ここまでの作業の記録は handover-history.md の最後へ移した。
- **2026-12-22 行の時刻がふりがなと重なる**：ユーザーの写真（歌詞の行にマウスを乗せると出る時刻「0:18」が「かげ」に重なる）。全画面ではふりがなが行の上の余白まで伸びるのに、時刻はその余白の決まった場所に出していた（見本ページで 6.4px 重なり。再生画面も 1〜2px しか空いていなかった）。→ マウスが乗った時に、ふりがなの実際の位置を見て、そのすぐ上に出す（practice-menu.js `placeLineTime`、`--ytmls-time-top`）。文字の大きさ 3 種類 × 行の間隔 3 種類と、全画面 × 行の間隔 3 種類の 12 通りのうち、測れた 11 通りで、ふりがなとは 2〜3px、上の行とは 9px 以上空く（中・広めだけは、測る時に行が動いてマウスが外れた）。ふりがなのない行は前のまま。テスト 501 件。
- **2026-12-22 上の直しを v3.8.6 に入れて差し替え**（ユーザーの判断）：版の番号は 3.8.6 のまま、main に取り込み、リリースの ZIP を新しい物に替える（作業はユーザー）。番号が同じなので、先に 3.8.6 を入れた人には「アップデートあり」は出ない。次の開発版は 3.8.7-dev のまま。
- **2026-12-22 バックアップ画面の見直し**：ユーザーから「バックアップの HTML でおかしい点は？」。本物のブラウザーで開いて確かめて直した所：(1) 「さらに表示」が、出す曲がなくても出たままだった（`.more` の `display` が `hidden` に勝っていた → `[hidden]` は必ず隠す）。(2) 知らせの文に色と余白が付いていなかった（`showStatus` が `status` のクラスを消していた）。明るい画面でも読める濃さの緑・赤にした。(3) 一度も変えていない設定が書き出されず、書き出したあとに変えた設定が復元で戻らなかった → 全部の設定を書き出す（`settingsForBackup`）。前に書き出したファイルには入っていないので、その設定は今のまま残る。(4) お気に入りが 0 曲のとき「保存した曲はまだありません」と出ていた。(5) 削除の結果が画面のずっと上に出て見えなかった → 下の帯（`#listStatus`）に出す。(6) 説明に、お気に入りと手動検索の条件を足した。最近・お気に入り・名前順を矢印キーで選べるようにした。テスト 503 件。v3.8.6 には入っていない（次の 3.8.7）。
- **2026-12-22 バックアップ画面の曲の一覧を短く**（ユーザーの案と、合わせて選んだ 2 つ）：(1) 最初は 10 曲（前は 50 曲）、「さらに50曲を表示（残り○曲）」で 50 曲ずつ。検索・並べ方を変えると 10 曲に戻る。(2) 「すべて選択」は、まだ出していない曲も含めて全部（`matchingTrackIds`）。検索中・お気に入りの時はその中の全部。(3) 下の削除の帯は、曲を選んだ時だけ出す。削除の結果などの知らせだけの時は、ボタンなしで出し、次の操作で消える。本物のブラウザーで 10 曲・120 曲・検索・全部選ぶ・削除を確認。テスト 504 件。
- **2026-12-22 バックアップを設定の中で**（ユーザー「いちいち別のサイトに行くのめんどくさい」）：「お気に入り・編集履歴を見る」「バックアップを作る・戻す」を押すと、別のタブではなく設定の右側に重ねて出す（popup/backup-view.js。中身は同じ backup.html を枠で読む）。「‹ データ・更新」・Esc・左の項目・検索で戻る。Ctrl などを押しながらなら今までどおりタブで開く。復元したあとに戻ると、設定を読み直して新しい値を出す。復元・削除の途中で戻っても、枠を残すので最後まで進む。YouTube Music の中の設定からも開けるよう、manifest の web_accessible_resources に backup.html を足した（YouTube Music だけ）。ブラウザーの確認の窓は枠の中では当てにならないので、自前の確認（backup/confirm.js。削除は最初に「キャンセル」が選ばれている）に替えた。**アイコンから開いた小さい窓だけは、復元の「ファイルを選択…」でタブを開く**（ファイルを選ぶ窓が出ると小さい窓が閉じて、選んだファイルが消えることがあるため）。本物のブラウザーで、YouTube Music の見本ページからの書き出し・復元・取り消し・削除・戻る、アイコンからの窓、暗い画面を確認。テスト 505 件。
- **2026-12-22 不具合の確認（バックアップを設定の中でした後）**：見つけて直した 2 つ：(1) 復元のあと、左の別の項目を押すと、その項目ではなく「データ・更新」に戻った → 選んだ項目で読み直す。(2) 復元の途中で「‹ データ・更新」で戻ると、復元は終わっているのに設定と曲数が古いままだった → 終わった合図（`ytmls-backup-idle`）で読み直す。ほかに、確認中に離れる・連打・せまい幅・こわれたファイル・検索から開く・Ctrl を押しながら、は問題なし。残る小さな点：復元した直後に戻らず左の検索に打ち始めると、設定を読み直すので最初の 1 文字が消える。35 の操作・設定画面・リンク・曲の一覧の確認も問題なし。テスト 505 件。
- **2026-12-22 バックアップの「元に戻す」・中身の表示・再読み込みボタン**（出した案 3 つを「3つまとめて」）：(1) 削除・復元のあとに「元に戻す」。storage-broker.js が、変わった分だけ（曲ごと・設定ごとに変更前と変更後）を chrome.storage.session の `ytmlsBackupUndoV1` に 1 時間置く。戻すのは、削除・復元した時のままの物だけで、そのあとに変えた曲や設定は新しい方を残す（件数を知らせる）。戻せるのは最後の 1 回分。10MB を超えると置けず、「元に戻す」は出ない（削除・復元はできる）。YouTube Music を再読み込みしても、バックアップ画面を開き直せば戻せる。(2) 復元の確認に、書き出した日時と曲数（今の曲数も）を出す。(3) 「YouTube Musicを再読み込み」ボタン（YouTube Music を開いている時だけ）。最初は青い文字だけで、押せると分かりにくいと言われ（写真）、「保存できました」と合わせて枠のあるボタン（`.button`）にした。ページに `YTMLS_RELOAD_PAGE` を送り、ページ側の今までの仕組みで「再読み込みしますか？」を出さずに再読み込みする。返事のないタブは chrome.tabs.reload。画面の部品は backup/after-change.js。テスト 508 件。
