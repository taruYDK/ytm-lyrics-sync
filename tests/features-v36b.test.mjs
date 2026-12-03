import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

test('phrase search finds lines with kana, width and case folded', () => {
  const c = vm.createContext({STATE: {}, String, Array});
  vm.runInContext(read('src/content/lyrics-finder.js').split('// Every song with lyrics here')[0], c);
  vm.runInContext(read('src/content/phrase-search.js'), c);
  const lines = [{text: '夜明けのうた'}, {text: 'ヨアケ が来る'}, {text: 'Hello World'}, {words: [{text: 'よ'}, {text: 'あけ'}]}];
  assert.deepEqual(plain(c.phraseSearchFind(lines, 'よあけ')), [1, 3]);
  assert.deepEqual(plain(c.phraseSearchFind(lines, 'ＷＯＲＬＤ')), [2]);
  assert.deepEqual(plain(c.phraseSearchFind(lines, '  ')), []);
});

test('phrase search shows only in 読むモード with lyrics', () => {
  const STATE = {enabled: true, trackingEnabled: false, hasLyricsResult: true, lines: [{text: 'a'}]};
  const c = vm.createContext({STATE, listEl: {}, String, Array});
  vm.runInContext(read('src/content/phrase-search.js'), c);
  assert.equal(c.phraseSearchWanted(), true);
  STATE.trackingEnabled = true;
  assert.equal(c.phraseSearchWanted(), false);
});

test('unsynced lyrics: the timing button hands the lines to the 同期歌詞作成モード', () => {
  const STATE = {enabled: true, hasLyricsResult: true, hasSync: false, displayedVideoId: 'v', lines: [{text: '一行目'}, {text: ' '}, {text: '二行目'}], localLyricsDrafts: {}};
  let opened = null;
  const c = vm.createContext({STATE, String, getAuthoritativeVideoId: () => 'v', getTrackInfo: () => ({videoId: 'v', title: 't'}),
    renderSyncLyricsAuthoring: (info, rows) => { opened = {info, rows}; }});
  vm.runInContext(read('src/content/sync-starter.js'), c);
  assert.deepEqual(plain(c.unsyncedLyricsRows()), ['一行目', '二行目']);
  assert.equal(c.startSyncFromUnsynced(), true);
  assert.deepEqual(plain(opened.rows), ['一行目', '二行目']);
  assert.equal(STATE.localLyricsDrafts.v, '一行目\n二行目');
  STATE.hasSync = true;
  assert.deepEqual(plain(c.unsyncedLyricsRows()), [], 'not for synced lyrics');
  STATE.hasSync = false; STATE.displayedVideoId = 'other';
  assert.deepEqual(plain(c.unsyncedLyricsRows()), [], 'not for another song');
  // The LRC pane starts from these lines when nothing else is there.
  assert.match(read('src/content/lyrics-panel.js'), /\.rawLrc \|\| \(typeof unsyncedLyricsRows === "function" \? unsyncedLyricsRows\(\)\.join\("\\n"\) : ""\)/);
});

test('settings presets: three sets, the matching one is marked', () => {
  const html = read('extension/popup.html');
  for (const name of ['focus', 'karaoke', 'watch']) assert.match(html, new RegExp(`data-preset="${name}"`));
  assert.match(html, /<script src="settings-presets\.js"><\/script>/);
  const box = {querySelectorAll: () => []};
  const c = vm.createContext({document: {getElementById: id => (id === 'settingsPresets' ? box : null)}, chrome: {storage: {sync: {get() {}}, local: {get() {}}, onChanged: {addListener() {}}}, runtime: {}},
    sessionStorage: {getItem: () => null, removeItem() {}}, Object, Number, String, globalThis: {}});
  c.globalThis = c;
  vm.runInContext(read('extension/settings-presets.js'), c);
  const {PRESETS, matches} = c.ytmlsSettingsPresets;
  const karaokeSync = {...PRESETS.karaoke.sync}, karaokeLocal = {...PRESETS.karaoke.local};
  assert.equal(matches(PRESETS.karaoke, karaokeSync, karaokeLocal), true);
  assert.equal(matches(PRESETS.focus, karaokeSync, karaokeLocal), false);
  assert.equal(matches(PRESETS.karaoke, {...karaokeSync, fontSize: 32}, karaokeLocal), false);
  // Only display settings: never providers or saved data.
  for (const p of Object.values(PRESETS)) for (const key of [...Object.keys(p.sync), ...Object.keys(p.local)]) assert.doesNotMatch(key, /provider|Lyrics|^enabled$/i);
});

test('mini player opens from the usual screen too, hidden without Document Picture-in-Picture', () => {
  const js = read('src/content/side-lyrics.js');
  assert.match(js, /function ensureMiniPlayerControl\(\)/);
  assert.match(js, /button\.hidden !== hidden\) button\.hidden = hidden/);
  assert.match(js, /const hidden = !miniPlayerSupported\(\)/);
  assert.match(read('src/content/practice.js'), /ensureMiniPlayerControl\(\)/);
});
