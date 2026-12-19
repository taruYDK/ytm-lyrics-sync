# 開発・テスト

Node.js 20 以降が必要です。ビルドとテストに外部パッケージは不要です（確認用ページだけ Playwright を使います）。

```sh
npm run build   # src/ から extension/content.js を作る
npm run check   # 作った content.js が最新かの確認＋すべてのテスト
npm test        # テストだけ
```

`extension/content.js` は生成物です。直接編集せず、`src/` を変えてから `npm run build` してください。生成済みのファイルも一緒にコミットします（拡張機能を使うだけなら Node.js は不要です）。

公開の手順は [RELEASING.md](RELEASING.md)、今の状態・決まり・注意点は [../HANDOVER.md](../HANDOVER.md) を見てください。

## 構造

### ビルドしてまとめるもの（`src/` → `extension/content.js`）
- `src/content-order.json`：まとめる順番。
- `src/content/*.js`：歌詞まわりの機能を、ファイルごとに分けたもの。すべて 1 つの入れ物（関数のスコープ）にまとめるので、ほかのファイルの関数や変数をそのまま使える。まとめる順より後のファイルの関数は、`typeof X === 'function'` で確かめてから呼ぶ。
  - `state.js`・`settings.js`：状態と設定
  - `lyrics-panel.js`：歌詞の欄、「…」メニュー、歌詞ツールの画面、診断情報
  - `timing-offset.js`：歌詞の行の描画、行を押したときの移動、タイミング調整
  - `providers.js`・`track-search.js`・`lyrics-storage.js`・`lyrics-prefetch.js`：歌詞を探す・保存する・次の曲を先に探す
  - `tracking.js`：今の行・今の語の追跡とスクロール
  - `readings.js`・`lyrics-translation.js`：ふりがな・カタカナ読み・ローマ字、和訳
  - `practice.js`・`fullscreen-now.js`：曲ごとの表示設定、全画面歌詞
  - `outro-next.js`：曲の終わりの「次の曲」
  - `glass-morph.js`・`pane-resize.js`・`glass-segment.js`：ガラスの開く動き・伸び縮み・粒の切り替え
  - `main.js`：起動と 300ms ごとの見回り（tick）
- `src/core/*.mjs`：画面に関わらない計算（タイミング補正の補間 `timing.mjs`、歌詞の行の文字 `lrc.mjs`、英語の読み `readings.mjs`、ローマ字 `practice.mjs`）。テストから直接 import でき、ビルドのときは export を外して組み込む。
- `scripts/build.cjs`：依存パッケージなしのビルド。構文を確かめてから 1 つにまとめる。汎用のバンドラーではないので、新しい import やクラスを足すときはビルド側も合わせる。

### そのまま使うもの（`extension/`）
- `manifest.json`：拡張機能の設定（読み込むファイルの順番もここ）。
- `background.js`・`storage-broker.js`：通信と保存の受け付け（決まったページ・決まった方式だけ）、データ変更の取り消し記録。
- `player-bridge.js`・`bridge-channel.js`：YouTube Music 本体（ページ側）から再生位置などを受け取る。
- `apple-shell.js`・`.css`：Mac 風の画面。`music-glass.*`・`liquid-glass.*`：背景とガラス。
- `button-springs.js`・`ink-center.js`・`details-motion.js` など：ボタンのばね、文字の位置、開け閉めの動き。
- `popup.*`：設定画面。`backup.*`・`data-manager.js`・`backup-validation.js`：バックアップ画面と保存データの確かめ。
- `vendor/`：同梱の辞書（ライセンスは `vendor/README.md`）。

### テスト（`tests/*.test.mjs`）
Node 標準のテストランナーで動きます。計算（タイミング・読み・ローマ字）、通信の制限、保存の順番、バックアップの確かめ、生成物の一致、各機能の作り（ソースの形）を確かめます。合成データだけを使い、通信や利用者の保存データの削除はしません。

- `extension/` に `*-test.js` や `*.test.js` という名前のファイルを置かないでください（テストとして実行されてしまいます）。
- テスト用の偽のページには `getElementById` などが無いことがあるので、そういう呼び出しは `?.` で守ります。

## 確認用ページ

`scripts/preview/preview.mjs` は、YouTube Music を真似た仮のページに拡張機能を読み込んで、画面写真を撮ります（通信は不要）。

```sh
NODE_PATH=$(npm root -g) node scripts/preview/preview.mjs <出力先> [場面...]
```

場面の名前と、環境変数（`PREVIEW_LRC`・`PREVIEW_START`・`PREVIEW_SEED`・`PREVIEW_EVAL`・`PREVIEW_SCRIPT` など）は、ファイルの先頭に書いてあります。仮のプレイヤーは動画とは別に時間を進めるので、一時停止中のシークなどは再現できません。

## 実機での確認

本物の YouTube Music や歌詞の提供元の変更は、テストだけでは分かりません。変更したあとは、テスト用のブラウザーのプロフィールで次を確かめてください。

- 曲を流して歌詞が出て、行・語が追いかけること（「歌詞 → 関連 → 歌詞」とタブを行き来しても）
- 歌詞候補の選択・固定、ローカル歌詞の追加、タイミング調整
- 全画面歌詞の開け閉め
- 拡張機能を更新したあとの再読み込み
- 重さ：歌詞の「…」→「診断情報」を開いて 20 秒ほど使い、「詳しい情報をコピー」の `Perf:` の行を見る

各版の昔の検証記録（v2.4.2〜v2.7.6）は [handover-history.md](handover-history.md) の最後に移しました。
