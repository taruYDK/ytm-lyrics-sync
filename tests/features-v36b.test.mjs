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

test('page-wide layers come from layers.css, loaded first', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  const group = manifest.content_scripts.find(cs => (cs.css || []).includes('style.css'));
  assert.equal(group.css[0], 'layers.css');
  assert.match(read('extension/layers.css'), /--ytmls-z-fullscreen: 2147483640;/);
  // No raw page-wide z-index (30 and up) left in the screens' styles: they use the variables.
  for (const file of ['style.css', 'apple-shell.css', 'liquid-glass.css', 'music-glass.css']) {
    const raw = [...read('extension/' + file).matchAll(/z-index:\s*(\d+)/g)].map(m => Number(m[1])).filter(n => n >= 30);
    assert.deepEqual(raw, [], file);
  }
});

test('apple-shell.js is built from its parts', () => {
  const order = JSON.parse(read('src/apple-shell-order.json'));
  const built = read('extension/apple-shell.js');
  assert.match(built, /GENERATED by npm run build from src\/apple-shell\//);
  for (const file of order) assert.ok(built.includes(read('src/apple-shell/' + file)), file);
});

test('menu quick row: 小窓・全画面・検索・ループ at the top, their rows below hidden', () => {
  const js = read('src/content/quick-actions.js');
  for (const name of ["'mini'", "'fullscreen'", "'search'", "'loop'"]) assert.ok(js.includes(`quickMenuButton(row, ${name}`), name);
  assert.match(js, /classList\.add\('ytmls-quick-dup'\)/);
  assert.match(read('extension/liquid-glass.css'), /\.ytmls-menu-group > \.ytmls-tool-button\.ytmls-quick-dup/);
  // No inline hints inside the icon row.
  assert.match(read('src/content/helpful-ui.js'), /button\.closest\?\.\('\.ytmls-quick-row'\)/);
});

test('phrase search can be opened from the menu while the song is followed', () => {
  const STATE = {enabled: true, trackingEnabled: true, hasLyricsResult: true, lines: [{text: 'a'}]};
  const c = vm.createContext({STATE, listEl: {}, panelEl: null, String, Array, setTimeout});
  vm.runInContext(read('src/content/phrase-search.js'), c);
  assert.equal(c.phraseSearchWanted(), false);
  c.ensurePhraseSearch = () => {};
  assert.equal(c.togglePhraseSearch(), true);
  assert.equal(c.phraseSearchWanted(), true);
  assert.equal(c.togglePhraseSearch(), false);
  assert.equal(c.phraseSearchWanted(), false);
});

test('line repeat can start on a given line and waits for the seek there', () => {
  let now = 1000;
  const STATE = {hasSync: true, enabled: true, currentIndex: 0, lines: [{time: 1}, {time: 5}, {time: 9}]};
  const c = vm.createContext({STATE, performance: {now: () => now}, getAuthoritativeVideoId: () => 'v', setInterval: () => 1, clearInterval() {},
    listEl: null, lyricsToolsEl: null, Number, String, Boolean});
  vm.runInContext(read('src/content/line-loop.js'), c);
  c.updateLineLoopUi = () => {};
  assert.equal(c.startLineLoop(2), true);
  const loop = vm.runInContext('lineLoop', c);
  assert.equal(loop.from, 2);
  // seekAt is when the seek was asked for (now): the checks wait 450ms from it, not 600 + 450.
  assert.equal(loop.seekAt, now, 'the check waits for the seek to land');
  c.startLineLoop();
  assert.equal(vm.runInContext('lineLoop', c).from, 0);
  assert.equal(vm.runInContext('lineLoop', c).seekAt, 0);
});

test('share card can start from a given line', () => {
  assert.match(read('src/content/share-card.js'), /async function openShareCard\(startIndex\)/);
  assert.match(read('src/content/share-card.js'), /Number\.isInteger\(startIndex\) \? startIndex/);
});

test('mini player: a 2-line compact view and the usual one', () => {
  const js = read('src/content/side-lyrics.js');
  assert.match(js, /const MINI_PLAYER_SIZES = \{usual: \[420, 210\], compact: \[380, 104\]\}/);
  assert.match(js, /body\.compact \.art, body\.compact \.meta, body\.compact \.bottom \{ display: none; \}/);
  assert.match(js, /win\.resizeTo\(w, h\)/);
});

test('settings: changed settings and their categories get a dot', () => {
  const html = read('extension/popup.html');
  assert.match(html, /<script src="settings-changed\.js"><\/script>/);
  const c = vm.createContext({document: {addEventListener() {}, body: {}, getElementById: () => null, querySelectorAll: () => []}, chrome: {storage: {onChanged: {addListener() {}}}},
    MutationObserver: class { observe() {} }, setTimeout: () => 0, Object, String, Boolean, globalThis: {}});
  c.globalThis = c;
  vm.runInContext(read('extension/settings-changed.js'), c);
  const {STANDARD} = c.ytmlsSettingsChanged;
  // Every control named exists on the page.
  for (const id of Object.keys(STANDARD)) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.equal(STANDARD.fontSizeSelect, '32');
  assert.equal(STANDARD.reduceEffectsToggle, false);
});

test('no buttons on the lyrics line under the pointer (removed at the user\'s request)', () => {
  assert.doesNotMatch(read('src/content/quick-actions.js'), /ensureLineActions|ytmls-line-actions/);
  assert.doesNotMatch(read('extension/liquid-glass.css'), /#ytmls-line-actions/);
  assert.doesNotMatch(read('src/content/practice.js'), /ensureLineActions/);
});

test('phrase search: no focus ring on the text field, the pill shows focus instead', () => {
  const css = read('extension/style.css');
  assert.match(css, /#ytmls-panel #ytmls-phrase-search input:is\(:focus, :focus-visible\) \{ outline: none !important;/);
  assert.match(css, /#ytmls-phrase-search:focus-within \{/);
});

test('candidate list: recommendation on the small line under the name, a round pin button', () => {
  const js = read('src/content/lyrics-panel.js');
  assert.match(js, /sub\.className = "ytmls-candidate-sub";\n\s+sub\.append\(meta, badge\);/);
  assert.match(js, /pinButton\.title = isPinned \? "固定を解除"/);
  const css = read('extension/liquid-glass.css');
  assert.match(css, /歌詞候補: a quieter list/);
  assert.match(css, /\.ytmls-candidate-pin \{\n  flex: 0 0 34px !important; width: 34px !important;/);
});
