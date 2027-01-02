# 開発・テスト

Node.js 20 以降が必要です。ビルドとテストに外部パッケージは不要です（確認用ページだけ Playwright を使います）。

```sh
npm run build    # src/ から extension/page/content.js と apple-shell.js を作る
npm run check    # 作った2つが最新かの確認＋すべてのテスト
npm test         # テストだけ
npm run package  # 配布用のフォルダーを dist/ に作る
npm run format   # 書き方（字下げ・改行・引用符）をそろえる。Prettier を取りに行くのでネットが要る
```

`extension/page/content.js` と `extension/page/apple-shell.js` は生成物です。直接編集せず、`src/` を変えてから `npm run build` してください。生成済みのファイルも一緒にコミットします（拡張機能を使うだけなら Node.js は不要です）。

コードを変えたら `npm run format` で書き方をそろえてから `npm run build` します（決まりは `.prettierrc.json`、対象外は `.prettierignore`）。`prefer-const` の自動修正は使いません（ファイルをまたいで代入する変数が壊れます）。テストは `node:assert` ではなく `tests/assert.mjs` を使います。コードの形を確かめる `match` が、改行・空白・かっこの付け方の違いを気にしないためのものです。

公開の手順は [RELEASING.md](RELEASING.md)、今の状態・決まり・注意点は [HANDOVER.md](HANDOVER.md) を見てください。

## 構造

### ビルドしてまとめるもの（`src/` → `extension/page/content.js`・`extension/page/apple-shell.js`）
- `src/content-order.json`：まとめる順番。
- `src/content/*.js`：歌詞まわりの機能を、ファイルごとに分けたもの。すべて 1 つの入れ物（関数のスコープ）にまとめるので、ほかのファイルの関数や変数をそのまま使える。まとめる順より後のファイルの関数は、`typeof X === 'function'` で確かめてから呼ぶ。
  - `state.js`・`settings.js`：状態と設定
  - `lyrics-panel.js`：歌詞の欄と「…」メニュー。`lyrics-panel-build.js`：その組み立て。`lyrics-candidates.js`：歌詞候補と、「…」から開く画面の共通の部品（`openToolsPane`・`closeIfPaneOpen`・`paneButton`・`paneCloseButton`・`paneMessage`）。`candidate-peek.js`：候補にマウスを乗せたときの中身。`lyrics-panes.js`：歌詞の中を探す・検索・編集・追加の画面。`diagnostics.js`：診断情報
  - `auto-open.js`：歌詞タブを自動で開く。`external-tab.js`：YouTube Music に歌詞のない曲の、自前の歌詞タブと置き場所
  - `timing-offset.js`・`timing-popover.js`：タイミング調整の計算と保存、その小さな画面。`lyrics-lines.js`：歌詞の行の描画、行を押したときの移動
  - `providers.js`・`track-search.js`・`lyrics-storage.js`・`lyrics-prefetch.js`・`lyrics-show.js`：歌詞を探す・保存する・次の曲を先に探す・見つかった歌詞を画面へ
  - `playback-guard.js`：曲の変わり目の見張り
  - `tracking.js`：今の行・今の語の追跡とスクロール
  - `readings.js`・`lyrics-translation.js`：ふりがな・カタカナ読み・ローマ字、和訳。`lyrics-ease.js`：それを出し入れするときの動き
  - `practice.js`：曲ごとの表示設定と和訳の開始。`practice-menu.js`：「…」メニューの表示の切り替え、ジャケットを押す動き、行の時刻
  - `video-corner.js`：再生画面の動画から全画面へ（右下のボタンとダブルクリック）
  - `practice-fullscreen.js`・`practice-fullscreen-lyrics.js`・`fullscreen-now.js`・`fullscreen-video.js`・`fullscreen-melt.js`・`fullscreen-queue.js`：全画面の開け閉めと背景、全画面の歌詞、全画面の左側、後ろの動画の切り替え、「溶かす」のときのジャケット、次のコンテンツの一覧
  - `outro-next.js`：曲の終わりの「次の曲」。`cover-sharpen.js`：ジャケットを 1200px の画像でくっきり
  - `glass-morph.js`・`pane-resize.js`・`glass-segment.js`：ガラスの開く動き・伸び縮み・粒の切り替え
  - `player-motion.js`：押した行の光・合わせた行の波紋・探した言葉の光。`list-motion.js`：シャッフル・曲の追加と削除で行が動く、タブの中身のすべり。`picture-arrive.js`：開いたページのジャケットがふわっと出る。`cover-tilt.js`：大きいジャケットがマウスの方へ傾く・溶けたジャケットが少しずれる
  - `page-quiet.js`：触っていない間はボタンを隠す。`queue-left.js`：残りの曲数と時間。`to-current.js`：長いリストの「今の曲へ」。`queue-undo.js`：「次のコンテンツ」から消した曲を「元に戻す」（入れ直すのは `player-bridge.js`）。`skip-back.js`：「次へ」のすぐ後の「前へ」で、元の所から続ける。`side-lyrics.js`：再生バーに乗せたときの歌詞。`settings-overlay.js`：ページに重ねて出す設定。`helpful-ui.js`・`enhancements.js`：「今の歌詞に戻る」、文字の大きさの小・中・大など
  - `track-info.js`・`lyrics-parser.js`・`language-filter.js`・`native-lyrics.js`・`remote-fetch.js`：再生中の曲の情報、歌詞の読み取り、YouTube Music の歌詞、外との通信
  - `health.js`・`perf-probe.js`・`theme.js`：取り直しと自動の復旧、重さの計測、色
  - `after-reload.js`：ページの更新の前に曲・位置・画面を控え、更新の後に戻す。`long-songs.js`：長い曲を止めた所から続ける
  - `main.js`：起動と 300ms ごとの見回り（tick）
- `src/apple-shell/*.js`（順番は `src/apple-shell-order.json`）：Mac 風の画面。`state.js`（設定と土台）、`controls.js`（再生・音量のボタン）、`sidebar.js`、`now-playing.js`（上のバーの曲の表示とメニュー）、`hold-scan.js`（前へ・次への長押しで早送り・巻き戻し）、`toolbar.js`（ショートカットと上のバーの組み立て）、`ambient.js`（動くジャケット背景と、曲が変わるときのジャケットの入れ替わり）、`album-buttons.js`、`video.js`（動画の大きさと、曲 ⇄ 動画の動き）、`player-looks.js`（再生画面の形：置き場所の計算だけ。部品は上のバーのものをそのまま使う）、`cover-flight.js`（アルバムのジャケットが開いたページへ飛ぶ動き）、`page-tint.js`（アルバムの色がページの上から広がる）、`page.js`（再生画面を窓いっぱいに）。まとめて 1 つの入れ物になる。
- `src/core/*.mjs`：画面に関わらない計算（タイミング補正の補間 `timing.mjs`、歌詞の行の文字 `lrc.mjs`、英語の読み `readings.mjs`、ローマ字 `practice.mjs`）。テストから直接 import でき、ビルドのときは export を外して組み込む。
- `scripts/build.cjs`：依存パッケージなしのビルド。構文を確かめてから 1 つにまとめる。汎用のバンドラーではないので、新しい import やクラスを足すときはビルド側も合わせる。
- `scripts/open-selectors.cjs`：配布用のフォルダーを作るとき（`npm run package`）だけ、CSS の `:is(…)` を 1 つずつに開く。意味も強さも同じまま、ブラウザが当てる先を早く見つけられる。`extension/styles/` は読みやすいまま書いてよい（開いた形で動かすのは配布版だけなので、重さは配布用のフォルダーで測る）。

### そのまま使うもの（`extension/`）

| フォルダー | 中身 |
| --- | --- |
| `manifest.json` | 拡張機能の設定（読み込むファイルの順番もここ）。一番上に置く決まり |
| `page/` | YouTube Music のページで動くもの。`content.js`・`apple-shell.js` は生成物。`player-bridge.js`・`bridge-channel.js`：YouTube Music 本体から再生位置などを受け取る。`light-styles.js`：公式のスタイルのうち、画面全体を重くする 1 行を直す。`download-marks.js`：ダウンロード済みの ✓ が、戻るたびに増えるのを止める。`music-glass.js`・`liquid-glass.js`：背景とガラス。`page-change.js`：別のページへ移ったことを知らせる合図（`ytmls-page-changed`）。`button-springs.js`：ボタンのばね。`volume-memory.js`：音量の記憶。`reload-cover.js`：更新の後、元に戻るまでかぶせるジャケット色の幕。`reload-sound.js`：続きの位置に着くまで曲を無音にする。`space-playback.js`：Space での再生と、キーボードで選んだときだけ枠を出す印。`comments-toggle.js`・`update-notice.js`：コメント欄、「アップデートあり」。`display-class-settings.js`・`extra-motion.js`・`empty-width.js`・`player-depth-scroll-guard.js`：設定を印（class）にする・動きの入り切り・歌詞がないときの幅・再生画面を開いている間に後ろのページを動かさない |
| `styles/` | YouTube Music のページの見た目。`style.css`：歌詞まわり。`apple-shell.css`：Mac 風の画面。`music-glass.css`・`liquid-glass.css`：背景とガラス。`player-looks.css`：再生画面の形（歌詞の列は 3 つの形で共通＝`data-ytmls-column`、部品の置き方は形ごと＝`data-ytmls-look`）。`playing-screen.css`：再生バー・上のバー・再生画面の開き閉じ・動画の右下のボタン。`lyrics-motion.css`・`extra-motion.css`：歌詞の行の動き・そのほかの動き。`lyrics-position.css`・`theme.css`：歌詞の列の置き方・色 |
| `popup/` | 設定画面。見た目は `popup.css` の1つだけ（足すときも別のファイルを重ねず、当てはまる章の行を直す。`!important` は「隠す」「動きを減らす」などの決まった行だけ。テストが見張る）。`provider-list.js`：歌詞の提供元の並び。`settings-view.js`：設定に重ねて出す画面の枠（`backup-view.js` のバックアップと、`reading-words.js` の覚えたふりがなが使う） |
| `backup/` | バックアップと保存データの画面。`confirm.js`：削除・復元の確認。`after-change.js`：「元に戻す」と、復元のあとの再読み込みのボタン |
| `background/` | 裏方。`background.js`：通信の受け付け（決まったページ・決まった方式だけ）。`storage-broker.js`：保存の受け付けと、バックアップの画面の「元に戻す」の記録。`readings-*`：ふりがなの辞書を引く所 |
| `shared/` | 2 か所以上で使うもの。`settings-schema.js`：設定の一覧（初めの値・とれる値・バックアップに入れるか。設定を足すときはまずここ）。`backup-validation.js`：保存データの確かめ。`backup-download.js`：バックアップのファイルの保存と、保存できたかの確かめ。`details-motion.js`・`ink-center.js` など：開け閉めの動き、文字の位置 |
| `icons/`・`vendor/` | アイコン（元の絵は `docs/assets/icon/`）、同梱の辞書（ライセンスは `vendor/README.md`） |

HTML と `importScripts` には、そのファイルから見た場所（`../shared/…`）を書きます。`manifest.json`・`chrome.runtime.getURL`・`createDocument` には、`extension/` から見た場所（`popup/popup.html`）を書きます。リンク先があるかは `tests/layout.test.mjs` が確かめます。

### 設定を足すとき
1. `extension/shared/settings-schema.js` の一覧に 1 行足す。
2. `extension/popup/popup.html` にスイッチや選ぶ欄を足す（スイッチの id は「設定の名前＋Toggle」。最初がオンなら `checked`）。
3. 使う所を書く。歌詞のページで使うなら `src/content/state.js` の `PAGE_SETTINGS` にも名前を足す。
4. [SETTINGS.md](SETTINGS.md) の表に 1 行足す（足し忘れるとテストが止める）。

保存・読み込み・失敗したら戻す・バックアップは、一覧から自動で付きます。

### テスト（`tests/*.test.mjs`）
Node 標準のテストランナーで動きます。計算（タイミング・読み・ローマ字）、通信の制限、保存の順番、バックアップの確かめ、生成物の一致、各機能の作り（ソースの形）を確かめます。合成データだけを使い、通信や利用者の保存データの削除はしません。

- `extension/` の中（フォルダーの中も）に `*-test.js` や `*.test.js` という名前のファイルを置かないでください（テストとして実行されてしまいます）。
- 何ファイルかに分けた機能の中身を確かめるときは、`tests/sources.mjs` の `featureSource`（まとめて読む）を使います。
- 新しい修正には、なるべくテストを 1 つ足します。
- テスト用の偽のページには `getElementById` などが無いことがあるので、そういう呼び出しは `?.` で守ります。

## 確認用ページ

`scripts/preview/preview.mjs` は、YouTube Music を真似た仮のページに拡張機能を読み込んで、画面写真を撮ります（通信は不要）。

```sh
NODE_PATH=$(npm root -g) node scripts/preview/preview.mjs <出力先> [場面...]
```

場面の名前と、環境変数（`PREVIEW_LRC`・`PREVIEW_START`・`PREVIEW_SEED`・`PREVIEW_EVAL`・`PREVIEW_SCRIPT`・`PREVIEW_ZOOM` など）は、ファイルの先頭に書いてあります。仮のプレイヤーは動画とは別に時間を進めるので、一時停止中のシークなどは再現できません。

- 既知の警告は「next invalid-json」だけです。
- 自分の手で触って確かめるとき：`NODE_PATH=$(npm root -g) node scripts/preview/try-page.mjs` で `out/try-page.html` ができます（ffmpeg も使います）。拡張機能を入れなくても、Chrome か Edge で開くだけで動く 1 枚のページです。仮の曲 3 つ・設定・バックアップ・全画面・動画・更新のお知らせが試せ、保存した内容は開き直すと消えます。開いたページは通信しません（作るときだけ、字の形を Google Fonts から取ります）。拡張機能のファイルはそのまま入り、置き換える所は `swap` に並べてあります。
- 確認用ページの外枠・余白・列の大きさは、本物の診断情報（`Player size`・`columns`）の数字に合わせてあります。並び方を変える修正は、本物と作りが違うと見落とすので、新しい診断情報が届いたら見比べて直してください。
- 設定を変えて試すとき：`serviceWorkers()[0].evaluate(() => chrome.storage.sync.set({...}))`。
- 文字ごとの歌詞で試すとき：ローカル歌詞は行ごとに読まれるので、まとめた `extension/page/content.js` の `localLyricsResult` で `parseLRC(entry.rawLrc)` を `parseRichLrcWithWordRows(entry.rawLrc).lines` に、`"line"` を `"word"` に一時的に書き換えます（`npm run build` で元に戻ります）。形式は `[mm:ss.xx]行` の次の行に `<字:開始:終わり|…>`。

## 重さの測り方

- 実機：歌詞の「…」→「診断情報」を開くと計測が始まります。20 秒ほど使ってから「詳しい情報をコピー」。`Perf:` の行（遅いフレームの数・合計・最長、拡張自身の処理 `own=`、部品の数）と `Extension:`（版名）を見ます。
- 確認用ページ：Chrome の LoAF（long-animation-frame）、CDP のトレース（`invalidationTracking` で「何が全部のスタイルを計算し直させたか」が分かる）、CPU を 1/4 に（`Emulation.setCPUThrottlingRate`）。測るたびに数がぶれるので、前の版と同時に 2 回以上測って比べます。GPU の重さは測れません。

## 実機での確認

本物の YouTube Music や歌詞の提供元の変更は、テストだけでは分かりません。変更したあとは、テスト用のブラウザーのプロフィールで次を確かめてください。

- 曲を流して歌詞が出て、行・語が追いかけること（「歌詞 → 関連 → 歌詞」とタブを行き来しても）
- 歌詞候補の選択・固定、ローカル歌詞の追加、タイミング調整
- 全画面歌詞の開け閉め
- 拡張機能を更新したあとの再読み込み
- 重さ（上の「重さの測り方」）

各版の昔の検証記録（v2.4.2〜v2.7.6）は [handover-history.md](handover-history.md) の途中にあります。
