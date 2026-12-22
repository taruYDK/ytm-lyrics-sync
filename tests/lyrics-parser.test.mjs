import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const PROVIDER_HELPERS =
  "function trackKeyWanted(k){return Boolean(k)&&(k===STATE.lastTrackKey||Boolean(STATE.prefetchKeys&&STATE.prefetchKeys.has(k)));}function providerStatus(k,t){if(k===STATE.lastTrackKey&&typeof setStatus==='function')setStatus(t);}\n";
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../src/content/lyrics-parser.js', import.meta.url), 'utf8'), context);
const parse = text => JSON.parse(JSON.stringify(context.parseRichLrcWithWordRows(text)));
test('rich LRC: repeated tags retain words after chronological sorting', () => {
  const {lines} = parse('[00:10][00:30]A\n<A:10:11>\n[00:20]B\n<B:20:21>');
  assert.deepEqual(
    lines.map(l => [l.time, l.text, l.words[0]?.text, l.words[0]?.time, l.end]),
    [
      [10, 'A', 'A', 10, 20],
      [20, 'B', 'B', 20, 30],
      [30, 'A', 'A', 30, null]
    ]
  );
});
test('rich LRC: three-digit minutes and offsets also apply to words', () => {
  const {lines} = parse('[offset:1000]\n[100:00]long\n<long:6000:6001>');
  assert.equal(lines[0].words[0]?.time, 5999);
  assert.equal(lines[0].words[0]?.end, 6000);
});
test('rich LRC: malformed word times cannot produce NaN', () => {
  const result = parse('[00:10]A\n<A:1.2.3:11>');
  assert.equal(result.syncLevel, 'line');
  assert.deepEqual(result.lines[0].words, []);
});

test('LRC with [mm:ss:xx] timestamps is parsed and accepted as local lyrics', () => {
  const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const c = vm.createContext({});
  vm.runInContext(read('src/content/lyrics-parser.js') + (PROVIDER_HELPERS + read('src/content/providers.js')), c);
  const text = '[00:14:32]最初の歌詞\n[01:02:05]次の歌詞';
  assert.deepEqual(
    Array.from(c.parseLRC(text), l => [l.time, l.text]),
    [
      [14.32, '最初の歌詞'],
      [62.05, '次の歌詞']
    ]
  );
  assert.deepEqual(
    Array.from(c.parseInlineTimedLrc('[00:10:50]<00:10.50>A <00:11.00>B').lines, l => [l.time, l.text]),
    [[10.5, 'A B']]
  );
  const v = vm.createContext({});
  vm.runInContext(read('extension/shared/backup-validation.js'), v);
  assert.doesNotThrow(() => v.YTMLSBackupValidation.local({ytmlsLocalLyricsV200: {song: {rawLrc: text}}}));
});
