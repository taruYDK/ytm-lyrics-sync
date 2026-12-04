const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
const version = manifest.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid version');
// One version everywhere: package.json and the manifest's version agree, and version_name is that
// version, optionally with a suffix (3.6.0-dev for a development build).
const packageVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (packageVersion !== version) throw Error(`package.json ${packageVersion} does not match manifest.json ${version}`);
const versionName = manifest.version_name || version;
if (versionName !== version && !versionName.startsWith(version + '-')) throw Error(`version_name ${versionName} does not start with ${version}`);
// The source commit, so a ZIP can be traced back to the repository (its src/ and tests).
let commit = '';
try { commit = require('node:child_process').execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(); } catch (_) {}
// Validate before touching the existing distribution, including direct script invocation.
const { spawnSync } = require('node:child_process');
for (const args of [[path.join(root, 'scripts/build.cjs'), '--check'], ['--test']]) {
  const result = spawnSync(process.execPath, args, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
const dist = path.join(root, 'dist');
const target = path.resolve(dist, 'ytm-lyrics-sync-v' + version.replaceAll('.', '_'));
if (path.dirname(target) !== dist) throw Error('Unsafe output path');
// Reject symlinks before clearing only this version's generated package.
if (fs.existsSync(dist) && fs.lstatSync(dist).isSymbolicLink()) throw Error('dist must not be a symlink');
if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw Error('Package must not be a symlink');
fs.rmSync(target, {recursive: true, force: true});
fs.cpSync(path.join(root, 'extension'), target, {recursive: true});
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(target, 'LICENSE'));
fs.copyFileSync(path.join(root, 'docs/PRIVACY.md'), path.join(target, 'PRIVACY.md'));
fs.writeFileSync(path.join(target, 'README.md'), '# YT Music 歌詞シンクロ v' + versionName + '\n\n新機能の使い方は PRACTICE.md を参照してください。\n\nChrome/Edgeの拡張機能管理画面で開発者モードをONにし、このmanifest.jsonのあるフォルダーを読み込んでください。更新時は拡張機能を削除せず、既存フォルダーに上書きして再読み込みしてください。\n\n配布前に開発用リポジトリで生成物の一致確認と自動テストを実行しています。このZIPは配布用のためテストを含みません。content.js と apple-shell.js は src/ から組み立てた生成ファイルです（直すときはリポジトリの src/ を直し、npm run build）。\n\n' + (commit ? 'ソース: https://github.com/taruYDK/ytm-lyrics-sync のコミット ' + commit + '（src/・テスト・package.json はこちら）\n\n' : '') + '使い方・変更履歴: https://github.com/taruYDK/ytm-lyrics-sync\n');
fs.copyFileSync(path.join(root, 'docs/MUSIC-GLASS.md'), path.join(target, 'MUSIC-GLASS.md'));
fs.copyFileSync(path.join(root, 'docs/PRACTICE.md'), path.join(target, 'PRACTICE.md'));
// The ZIP next to the folder, named by version_name (ytm-lyrics-sync-v3.6.0-dev.zip).
const zipFile = path.join(dist, 'ytm-lyrics-sync-v' + versionName + '.zip');
fs.rmSync(zipFile, {force: true});
const zipped = require('node:child_process').spawnSync('zip', ['-qr', zipFile, '.'], {cwd: target, stdio: 'inherit'});
console.log('Package ready: ' + target + (zipped.status === 0 ? '\nZIP: ' + zipFile : '\n(zip command not available: ZIP not made)'));
