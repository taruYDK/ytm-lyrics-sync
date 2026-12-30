import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../extension/${path}`, import.meta.url), 'utf8');

test('覚えたふりがな: a word that could never be used is not taken', () => {
  const source = read('popup/reading-words.js');
  const from = source.indexOf('  const hiragana =');
  const wrong = vm.runInNewContext(`${source.slice(from, source.indexOf('  const tidy ='))}; wrong`);
  assert.equal(wrong('宇宙', 'そら'), '');
  assert.equal(wrong('love', 'ラヴ'), '');
  assert.equal(wrong('行く', 'ゆく'), '');
  assert.equal(wrong('行く', 'ユク'), '');
  assert.match(wrong('行く', 'ゆ'), /「く」まで/);
  assert.match(wrong('そら', 'そら'), /漢字か英語/);
  assert.match(wrong('', 'そら'), /言葉/);
  assert.match(wrong('宇宙', ''), /読み/);
});

test('覚えたふりがな: saved where the editor beside the lyrics keeps them, on top of what is stored', () => {
  const source = read('popup/reading-words.js');
  assert.match(source, /const ID = YTMLSSettings\.SHARED_READINGS_ID;/);
  assert.match(source, /expectedEntries: entries,/, 'a change made elsewhere meanwhile is not lost');
  assert.match(source, /const next = change\(before\);/, 'two saves in a row: the second keeps the first');
  const html = read('popup/popup.html');
  const at = name => html.indexOf(`${name}.js"></script>`);
  assert.ok(
    at('settings-view') > 0 && at('settings-view') < at('backup-view') && at('backup-view') < at('reading-words')
  );
});
