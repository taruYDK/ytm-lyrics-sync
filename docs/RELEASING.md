# GitHubでの公開

このリポジトリは https://github.com/taruYDK/ytm-lyrics-sync を送信先に設定しています。

## ソースの更新

変更後は `npm run build` と `npm run check` を実行し、生成済みの `extension/content.js` も含めてコミットしてください。GitHub Desktopでこのリポジトリを選び、「Push origin」でコミットを送信します。

## リリースZIP

リリースZIPはソースのコミットに含めません。利用者がGitHub Releasesへ別途添付します。バージョンは `extension/manifest.json`（`version` と `version_name`）、`package.json`、README のバッジをそろえてください。

`extension/manifest.json` の `key` は拡張機能IDと保存領域を維持するため変更しないでください。本体のMITライセンスと `extension/vendor/` 内の第三者ライセンスを維持してください。


## バージョンの付け方（2026-12-18 から）

公開するたびに、**最後の数字を 1 つ上げます**。新機能があってもなくても、大きな更新でも小さな更新でも同じです。

- 例：v3.8.4 → v3.8.5 → v3.8.6 → … → v3.8.9 → **v3.9.0** → v3.9.1 → … → v3.9.9 → **v4.0.0**
- 最後の数字が 9 の次は、ひとつ上の数字を上げて、最後を 0 に戻します（10 にはしません）。
- 開発中の版は「次に出す版」に `-dev` を付けます（v3.8.4 を出したあとなら 3.8.5-dev）。正式版として出すまでは、開発版を何回作っても同じ番号のままです。
- 正式版として出すときに `-dev` を外します（3.8.5-dev → v3.8.5）。出したあとの開発版は、その次の番号に `-dev`（3.8.6-dev）。
- それより前（v3.8.4 まで）は、新機能で 2 つ目の数字を上げるなど、付け方がそろっていませんでした。

## リリースノート

各バージョンのリリースノートは `docs/releases/v<バージョン>.md` に置き、README の「更新内容」からリンクします。全体の変更履歴は `CHANGELOG.md` にまとめます。

## 自動チェック

`main` へのpushとPull Requestでは、GitHub Actions（`.github/workflows/check.yml`）が `npm run check` を実行します。
