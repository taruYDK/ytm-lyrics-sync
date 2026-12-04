import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

test('one version: package.json, manifest version and version_name agree', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, manifest.version);
  assert.ok(manifest.version_name === manifest.version || manifest.version_name.startsWith(manifest.version + '-'), manifest.version_name);
  assert.match(read('src/content/lyrics-panel.js'), /version = manifest\.version_name \|\| manifest\.version/);
  assert.match(read('scripts/package.cjs'), /does not match manifest\.json/);
});

test('search time limit: a provider that never answers ends the search with a message', async () => {
  const statuses = [];
  const STATE = {manualSearchOverridesLoaded: true, pinnedLyricsLoaded: true, localLyricsLoaded: true, trackCandidateKey: '', trackCandidateSince: 0,
    lastTrackKey: null, searchGeneration: 0, lyricCandidates: [], providerEnabled: {youtubeMusic: true, betterLyrics: false, lrclib: false, unison: false, binilyrics: false, karalyr: false},
    lyricsCache: new Map(), videoIdChangedAt: 0, observedVideoId: '', manualSelectedCandidateId: '', hasLyricsResult: false, searchCutoffKey: ''};
  let now = 0;
  // The time limits pass at once; other timers as usual.
  const fastTimeout = (fn, ms) => (ms >= 20000 ? setTimeout(fn, 0) : setTimeout(fn, ms));
  const c = vm.createContext({STATE, performance: {now: () => now}, setTimeout: fastTimeout, clearTimeout, SEARCH_DEADLINE_MS: 20000, SEARCH_DEADLINE_SHOWN_MS: 30000,
    getVideoElement: () => null, getFreshPlayerSnapshot: () => ({videoId: 'song', playerState: 1}), getVideoId: () => 'song', getPlayerVideoIdFromDom: () => 'song',
    getTrackInfo: () => ({videoId: 'song', title: '曲', artist: '歌手'}), effectiveSearchInfo: i => i, titlesLikelySame: () => false,
    openLyricsTabForTrack() {}, getAuthoritativeVideoId: () => 'song', updateLyricsToolsUi() {}, localLyricsResult: () => null, getLocalLyricsEntry: () => null, getPinnedLyricsEntry: () => null,
    lyricsCacheKey: () => '', clearLyricsForNewTrack() { STATE.isSearching = true; }, getTrackDuration: async () => 200, inferTrackLanguage: () => 'ja',
    waitForNativeLyrics: async () => null, detectLyricsLanguageFromText: () => 'unknown', sanitizeCandidateForTrackLanguage: () => null, lyricsLanguageFit: () => -1,
    candidateRecommendationScore: () => 0, resultQuality: () => 1, lyricCandidateIdentity: r => r.id, upsertLyricsCandidate() {},
    applyLyricsResult() { return false; }, rememberLyricsInCache() {}, applySettings() {}, ensureLyricsMount() {}, renderLines() {},
    setStatus: text => statuses.push(text),
    fetchFromYouTubeMusic: () => new Promise(() => {})});
  vm.runInContext(read('src/content/track-search.js'), c);
  await c.checkTrackChange(); now = 1000; await c.checkTrackChange();
  assert.equal(STATE.isSearching, false, 'the search ended');
  assert.equal(STATE.searchCutoffKey, STATE.lastTrackKey, 'its providers are told to stop');
  assert.ok(statuses.some(text => /時間内に見つからなかった/.test(text)), statuses.join(' / '));
  assert.equal(STATE.candidateSearchKey, '', 'the candidate list may search again');
});

test('trackKeyWanted: a search past its time limit is no longer wanted, a look-ahead still is', () => {
  const STATE = {lastTrackKey: 'a', prefetchKeys: new Set(['p']), searchCutoffKey: ''};
  const src = read('src/content/state.js');
  const c = vm.createContext({STATE});
  vm.runInContext(src.slice(src.indexOf('function trackKeyWanted'), src.indexOf('// Provider progress shows')), c);
  assert.equal(c.trackKeyWanted('a'), true);
  STATE.searchCutoffKey = 'a';
  assert.equal(c.trackKeyWanted('a'), false);
  assert.equal(c.trackKeyWanted('p'), true);
  assert.equal(c.trackKeyWanted(''), false);
});

test('fetchRemote: no retry once the song is not wanted', async () => {
  let sent = 0, wanted = true;
  const c = vm.createContext({STATE: {}, chrome: {runtime: {id: 'x', sendMessage: async () => { sent++; wanted = false; throw new Error('lost'); }}},
    runtimeAvailable: () => true, trackKeyWanted: () => wanted, sleep: async () => {}, setTimeout, clearTimeout});
  vm.runInContext(read('src/content/remote-fetch.js'), c);
  const result = await c.fetchJson('https://lrclib.net/api/get', {trackKey: 'k'});
  assert.equal(sent, 1);
  assert.equal(result.cancelled, true);
});

test('LRCLIB: fewer tries, and the spelled-differently searches only when the quick ones found nothing', async () => {
  const urls = [];
  const c = vm.createContext({STATE: {}, trackKeyWanted: () => true, providerStatus() {}, refreshSearchingSubtext() {}, sleep: async () => {},
    fetchJson: async url => { urls.push(url); return {ok: true, data: url.includes('/search?q=') ? [{trackName: 'x'}] : null}; },
    bestSearchResult: () => null, scoreResult: () => 0, parseLRC: () => [], URLSearchParams, Array, Math, String, Number});
  vm.runInContext(read('src/content/lyrics-parser.js').split('// ---------- LRC ----------')[0], c);
  vm.runInContext(read('src/content/providers.js').slice(read('src/content/providers.js').indexOf('// ---------- LRCLIB')).split('// ---------- Better Lyrics Kugou')[0], c);
  await c.fetchFromLrclib({title: 'Song (Official Music Video)', artist: 'Singer, Other', album: 'A'}, 200, 'k');
  assert.ok(urls.length <= 3 + 8, `${urls.length} requests`);
  assert.ok(!urls.some(u => u.includes('/search?track_name')), 'no spelled-differently search after quick hits');
});

test('titles: the cleaned title is tried first; teaser and trailer are cleaned off', () => {
  const c = vm.createContext({});
  vm.runInContext(read('src/content/lyrics-parser.js').split('// ---------- LRC ----------')[0], c);
  assert.equal(c.titleVariants('Song (Official Music Video)')[0], 'Song');
  assert.equal(c.cleanTitle('Song (Teaser)'), 'Song');
});

test('broken lines are dropped or repaired before they reach the panel', () => {
  const c = vm.createContext({});
  const src = read('src/content/lyrics-storage.js');
  vm.runInContext(src.slice(src.indexOf('function normalizeLyricsLines'), src.indexOf('function applyLyricsResult')), c);
  const lines = plain(c.normalizeLyricsLines([null, 'text', {time: 'x', text: 5}, {time: 2, text: 'b', words: [null, {time: 'n'}, {time: 2.5, text: 'w'}]}]));
  assert.equal(lines.length, 2);
  assert.deepEqual([lines[0].time, lines[0].text], [null, '5']);
  assert.deepEqual(lines[1].words.map(w => w.text), ['w']);
  assert.deepEqual(plain(c.normalizeLyricsLines('nope')), []);
});

test('one failing part of the tick does not stop the rest', async () => {
  const STATE = {};
  const c = vm.createContext({STATE, globalThis: {}, performance});
  const src = read('src/content/main.js');
  vm.runInContext(src.slice(src.indexOf('  // One part of the tick failing'), src.indexOf('  function tickMeasured')), c);
  assert.equal(c.tickPart('a', () => { throw new Error('boom'); }), undefined);
  assert.match(STATE.lastTickError, /a: boom/);
  c.tickPart('b', () => Promise.reject(new Error('later')));
  await new Promise(r => setTimeout(r, 0));
  assert.match(STATE.lastTickError, /b: later/);
});

test('readings worker: one slow request fails alone; the first load waits longer', () => {
  const src = read('extension/readings-offscreen.js');
  assert.match(src, /function timeOutReadingRequest\(id\)/);
  assert.match(src, /readingWorkerReady \? READING_TIMEOUT_MS : READING_FIRST_LOAD_TIMEOUT_MS/);
  assert.doesNotMatch(src, /setTimeout\(stopReadingWorker,\s*30000\)/);
});

test('background: only GET/POST/HEAD, small bodies, no credentials in the address', () => {
  const src = read('extension/background.js');
  assert.match(src, /\["GET", "POST", "HEAD"\]\.includes\(method\)/);
  assert.match(src, /MAX_REQUEST_BODY_CHARS = 64 \* 1024/);
  assert.match(src, /url\.username \|\| url\.password/);
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.ok(!manifest.host_permissions.includes('https://www.lrclib.net/*'));
  assert.ok(!manifest.host_permissions.includes('https://karalyr.com/*'));
});
