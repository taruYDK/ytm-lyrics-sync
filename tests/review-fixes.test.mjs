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
  const c = vm.createContext({STATE, performance: {now: () => now}, setTimeout: fastTimeout, clearTimeout, SEARCH_DEADLINE_MS: 20000, SEARCH_DEADLINE_SHOWN_MS: 30000, cancelUnwantedRemoteFetches() {},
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
    // The quick search finds this song (a matching result, without timed lyrics).
    bestSearchResult: () => ({trackName: 'x'}), scoreResult: () => 0, parseLRC: () => [], URLSearchParams, Array, Math, String, Number});
  vm.runInContext(read('src/content/lyrics-parser.js').split('// ---------- LRC ----------')[0], c);
  vm.runInContext(read('src/content/providers.js').slice(read('src/content/providers.js').indexOf('// ---------- LRCLIB')).split('// ---------- Better Lyrics Kugou')[0], c);
  await c.fetchFromLrclib({title: 'Song (Official Music Video)', artist: 'Singer, Other', album: 'A'}, 200, 'k');
  assert.ok(urls.length <= 3 + 8, `${urls.length} requests`);
  assert.ok(!urls.some(u => u.includes('/search?track_name')), 'no spelled-differently search after quick hits');
  // Unrelated results only (nothing matches the song): the spelled-differently searches still run.
  urls.length = 0;
  c.bestSearchResult = () => null;
  await c.fetchFromLrclib({title: 'Song (Official Music Video)', artist: 'Singer, Other', album: 'A'}, 200, 'k');
  assert.ok(urls.some(u => u.includes('/search?track_name')), 'spelled-differently searches run after unrelated hits');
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

test('requests for a song no longer wanted are aborted in the background', () => {
  const content = read('src/content/remote-fetch.js');
  assert.match(content, /function cancelUnwantedRemoteFetches\(\)/);
  assert.match(content, /type: "YTMLS_FETCH_CANCEL", ids/);
  const bg = read('extension/background.js');
  assert.match(bg, /message\?\.type !== "YTMLS_FETCH_CANCEL"/);
  assert.match(bg, /cancellableFetches\.set\(cancelKey, controller\)/);
  assert.match(read('src/content/track-search.js'), /STATE\.searchCutoffKey = key;\n\s+STATE\.lastSearchTimedOut = key;\n\s+cancelUnwantedRemoteFetches\(\);/);
});

test('Better Lyrics sign-in: shared while in progress, expired or turned-off tokens removed', () => {
  const src = read('src/content/providers.js');
  assert.match(src, /if \(betterLyricsJwtInFlight\) return betterLyricsJwtInFlight;/);
  assert.match(src, /Expired: removed now/);
  assert.match(src, /enabled\.betterLyrics === false\) void storageLocalRemove\(BETTER_LYRICS_JWT_KEY\)/);
  assert.match(src, /\/\^\[\\w\.:-\]\{10,4096\}\$\/\.test\(token\)/);
});

test('player bridge keeps sampling after an error; Space works without the bridge', () => {
  assert.match(read('extension/player-bridge.js'), /try\{publish\(\);\}catch\(_\)\{\}finally\{schedule\(\);\}/);
  const src = read('src/content/player-bridge.js');
  let paused = false;
  const media = {get paused() { return paused; }, pause() { paused = true; }, play() { paused = false; return Promise.resolve(); }};
  const sent = [];
  const c = vm.createContext({STATE: {enabled: true}, performance, getVideoElement: () => media, ytmlsBridge: {send: m => sent.push(m), listen() {}}});
  vm.runInContext(src, c);
  c.requestPlayerToggle('v');
  assert.equal(paused, true, 'paused the media element directly');
  assert.equal(sent.length, 0);
  assert.equal(c.requestPlayerSeek('v', 10), false, 'no seek without the bridge');
});

test('Mac-like screen: a tap is sent only if nothing changed for 1.5 seconds', () => {
  const src = read('src/apple-shell/setup.js');
  assert.match(src, /function tapIfUnchanged\(el, changed\)/);
  assert.match(src, /if \(waited < 1500\)/);
  assert.match(read('src/apple-shell/queue.js'), /item\.dispatchEvent\(new CustomEvent\('tap', \{bubbles: true, cancelable: true, composed: true\}\)\);[\s\S]*?if \(trackState\(\) !== before\) return;/);
});

test('translation through the bridge: a quick check first, 3 minutes at most to prepare', () => {
  const src = read('src/content/lyrics-translation.js');
  assert.match(src, /op === 'prepare' \? 180000 : 30000/);
  assert.match(src, /lyricsTranslationViaBridge\('availability', \{source\}\)\n\s+\.then\(\(\) => lyricsTranslationViaBridge\('prepare'/);
});

test('YouTube Music calls: next/browse only, no redirects, at most 8 MiB read', async () => {
  const src = read('src/content/native-lyrics.js');
  assert.match(src, /new Set\(\['next', 'browse'\]\)/);
  assert.match(src, /redirect: 'error'/);
  const c = vm.createContext({TextDecoder, JSON, Uint8Array, Number, SyntaxError, Set, Error,
    fetch: async () => ({ok: true, status: 200, headers: {get: () => String(9 * 1024 * 1024)}, body: null, json: async () => ({})})});
  vm.runInContext(src.slice(src.indexOf('  const YTM_INTERNAL_ENDPOINTS'), src.indexOf('  async function fetchFromYouTubeMusic')), c);
  await assert.rejects(() => c.ytmInternalPost('player', 'X', '1', {}), /blocked endpoint/);
  const response = await c.ytmInternalPost('next', 'X', '1', {});
  await assert.rejects(() => response.json(), /too large/);
});

test('backup restore: limits on lines, edits and tracks; the skipped ones are named', () => {
  const c = vm.createContext({globalThis: {}});
  c.globalThis = c;
  vm.runInContext(read('extension/backup-validation.js'), c);
  const V = c.YTMLSBackupValidation;
  const lines = n => Array.from({length: n}, (_, i) => ({time: i, end: null, text: 'a'}));
  V.local({ytmlsPinnedLyricsV200: {v: {candidateId: 'c', result: {lines: lines(10)}}}});
  assert.throws(() => V.local({ytmlsPinnedLyricsV200: {v: {candidateId: 'c', result: {lines: lines(10001)}}}}));
  assert.match(read('extension/backup.js'), /recovered\.skipped\.slice\(0, 5\)/);
});

test('privacy: listening history, what is not backed up, and the notice', () => {
  const doc = read('docs/PRIVACY.md');
  for (const word of ['聴いた記録', '400日', 'バックアップには含めません', 'alwaysFetchMetadata', 'Lrclib-Client', '200MB', 'Better Lyrics をOFFにすると']) assert.ok(doc.includes(word), word);
  assert.match(read('src/content/listening-history.js'), /function noteListeningStarted\(\)/);
  assert.match(read('extension/popup.js'), /STORAGE_WARN_BYTES = 200 \* 1024 \* 1024/);
});

test('lyrics cache: at most about 5 MB, also when read back', () => {
  const src = read('src/content/lyrics-storage.js');
  assert.match(src, /LYRICS_CACHE_MAX_CHARS = 5 \* 1024 \* 1024/);
  const STATE = {lyricsCache: new Map()};
  const c = vm.createContext({STATE, JSON});
  const start = src.indexOf('  const LYRICS_CACHE_MAX_ENTRIES');
  const fnStart = src.indexOf('  function trimLyricsCache');
  vm.runInContext(src.slice(start, src.indexOf('\n  }\n', fnStart) + 4), c);
  const big = 'x'.repeat(1024 * 1024);
  for (let i = 0; i < 8; i++) STATE.lyricsCache.set('k' + i, {lines: [{text: big}]});
  c.trimLyricsCache();
  assert.ok(STATE.lyricsCache.size <= 5, String(STATE.lyricsCache.size));
  assert.ok(STATE.lyricsCache.has('k7'), 'the newest stays');
});

test('provider test: turned-off providers are not asked; a slow answer is not "offline"', () => {
  const src = read('extension/provider-check.js');
  assert.match(src, /disabled: '無効にしています（テストしません）'/);
  assert.match(src, /state: ms >= 11500 \? 'slow' : 'offline'/);
  assert.match(read('src/content/native-lyrics.js'), /Its own time limit for each of the two calls/);
});

test('keyboard: the lyrics are one Tab stop, arrows move between lines; the Up Next panel takes and gives back focus', () => {
  assert.match(read('src/content/timing-offset.js'), /div\.tabIndex = tabStopGiven \? -1 : 0;/);
  assert.match(read('src/content/tracking.js'), /function setRovingLyricsRow\(row\)/);
  assert.match(read('src/apple-shell/queue.js'), /queueReturnFocus/);
});

test('highlight: only rows around the old and new line are updated', () => {
  assert.match(read('src/content/tracking.js'), /Math\.max\(0, Math\.min\(previousIndex, idx\) - 3\)/);
});

test('Mac-like screen: a failed build gives the page back to YouTube Music', () => {
  assert.match(read('src/apple-shell/page-layout.js'), /if \(!shell\?\.isConnected \|\| !ui\.play\?\.isConnected\) \{/);
});

test('P2 small fixes', () => {
  assert.match(read('extension/player-bridge.js'), /const seen = new WeakSet\(\);/);
  assert.match(read('extension/player-bridge.js'), /finally \{ try \{ if \(detector\.destroy\) detector\.destroy\(\); \} catch \(_\) \{\} \}/);
  assert.match(read('src/content/lyrics-prefetch.js'), /message\.id && message\.id !== id/);
  assert.doesNotMatch(read('src/apple-shell/shuffle-repeat.js'), /video\.currentTime = Math\.max/);
  assert.match(read('extension/music-glass.js'), /else if \(lastArt === art && \(artFailures\.get\(art\) \|\| 0\) < 3\)/);
  assert.match(read('extension/storage-broker.js'), /typeof v === 'string' && v && !\['__proto__', 'prototype', 'constructor'\]\.includes\(v\)/);
  assert.match(read('src/content/settings.js'), /const storageFailed = Boolean\(chrome\.runtime\?\.lastError \|\| !data\);/);
  assert.match(read('src/content/remote-fetch.js'), /function sendRuntimeMessage\(message, timeoutMs = 20000\)/);
  assert.match(read('extension/readings-service.js'), /chrome\.runtime\.getContexts/);
  assert.match(read('src/content/settings.js'), /String\(info\.videoId \|\| ""\) === String\(STATE\.displayedVideoId \|\| ""\)/);
  assert.match(read('src/content/lyrics-panel.js'), /if \(!force && details && !details\.open\) return;/);
  assert.doesNotMatch(read('src/content/state.js'), /lyricsAutoOpenToken/);
  assert.doesNotMatch(read('src/apple-shell/side-menu.js'), /data-icon="\$\{/);
  assert.match(read('src/apple-shell/building.js'), /ui\.progress\.setAttribute\('role', 'slider'\)/);
  assert.match(read('docs/PRACTICE.md'), /和訳だけは Chrome 138 以降/);
  assert.match(read('extension/style.css'), /@media \(max-width: 640px\) \{\n  #ytmls-tools-pane/);
});

test('Better Lyrics old door: 403 is shown as reachable in the test, and not asked again for a while', () => {
  const check = read('extension/provider-check.js');
  assert.match(check, /probe\.authOk && \(response\.status === 401 \|\| response\.status === 403\)\) return \{state: 'auth'\}/);
  assert.match(read('src/content/providers.js'), /betterLyricsLegacyBlockedUntil = Date\.now\(\) \+ 6 \* 3600 \* 1000/);
});

test('candidate button turns its badge red when the search ended with no lyrics', () => {
  const panel = read('src/content/lyrics-panel.js');
  assert.match(panel, /const none = count === 0 && !STATE\.isSearching && !STATE\.hasLyricsResult/);
  assert.match(panel, /'data-state', none \? "none"/);
  assert.match(panel, /candidateButtonEl\) updateLyricsToolsUi\(\);/);
  assert.match(read('extension/liquid-glass.css'), /\[data-state="none"\] \.ytmls-count[\s\S]*?background: rgb\(255 100 90/);
});

test('a held pointer (queue drag handle) keeps 歌詞 from opening; a held queue row lifts and follows', () => {
  const auto = read('src/content/auto-open.js');
  assert.match(auto, /if \(pointerHeldNow\(\) \|\| document\.querySelector\('\.ytmls-tabs-segment\[data-dragging\]'\)\)/);
  assert.match(auto, /performance\.now\(\) - STATE\.pointerHeldAt < 60000/);
  assert.match(read('src/content-order.json'), /"queue-drag\.js"/);
  const drag = read('src/content/queue-drag.js');
  assert.match(drag, /requestAnimationFrame\(queueDragFrame\)/);
  // The real row is never moved (YouTube Music must find the other rows under the pointer at the drop).
  assert.doesNotMatch(drag, /row\.style\.(transform|translate)|--ytmls-queue-dy/);
  assert.match(drag, /function buildQueueGhost/);
  assert.match(drag, /function flipQueueNeighbours/);
  assert.match(drag, /queueSlideAnimations\.get\(el\)\?\.cancel\(\)/);
  assert.doesNotMatch(drag, /getAnimations/);
  assert.match(drag, /if \(!pending\.touch && !\(event\.buttons & 1\)\)/);
  assert.match(drag, /document\.addEventListener\('scroll', \(\) => \{ if \(queueDrag\) queueDrag\.scrolled = true; \}/);
  assert.match(drag, /if \(!own\) \{ drag\.line\.hidden = true; drag\.dropTop = null; return; \}/);
  assert.match(drag, /new MutationObserver\(onQueueOrderChanged\)/);
  assert.match(drag, /const mine = drag\.id === queueDragSerial && !queueDrag;/);
  assert.match(drag, /const threshold = pending\.touch \? 14 : 6;/);
  // Land solid, then signal (only when the row really moved), then fade.
  assert.match(drag, /scale: '0\.98', opacity: 1/);
  assert.match(drag, /\.indexOf\(row\) !== drag\.startIndex/);
  // The copy lands at the line (where the person put it), never at the real row's (maybe stale) place.
  assert.match(drag, /drag\.dropTop = gapIndex > ownIndex \? gapY - \(own\.bottom - own\.top\) : gapY;/);
  assert.match(drag, /\(drag\.dropTop \?\? top\) - top/);
  assert.doesNotMatch(drag.slice(drag.indexOf('function endQueueDrag')), /row\.getBoundingClientRect\(\)/);
  assert.match(read('extension/style.css'), /ytmusic-player-queue-item\.ytmls-queue-landed::after \{/);
  assert.match(drag, /1 - Math\.exp\(-dt \/ 45\)/);
  assert.match(auto, /!STATE\.pointerNativeDrag\) STATE\.pointerHeldAt = 0; \}, 150\)/);
  assert.match(drag, /setDragImage\(emptyDragImage\(\), 0, 0\)/);
  const css = read('extension/style.css');
  assert.match(css, /ytmusic-player-queue-item \.ytmls-queue-handle \{\s*position: absolute !important/);
  // Found by its place (an icon left of the artwork), not by a name.
  assert.match(drag, /if \(!r\.width \|\| !r\.height \|\| r\.right > artLeft \+ 2\) continue;/);
  assert.match(css, /\.ytmls-queue-ghost \{[\s\S]*?pointer-events: none/);
});

test('pausing with a fade puts YouTube Music volume setting and its saved copy back (reload keeps the volume)', () => {
  const src = read('extension/player-bridge.js');
  const start = src.indexOf('  let fadeOnPause = true');
  const end = src.indexOf('  listen.call(document, `ytmls-bridge-in-${key}`', start);
  const block = src.slice(start, end);
  const storage = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const local = storage(), session = storage();
  local.setItem('yt-player-volume', '{"data":"{\\"volume\\":80,\\"muted\\":false}"}');
  // YouTube Music's behaviour: a change of the media volume is saved as the setting.
  let setting = 80;
  const media = { muted: false, paused: false, _v: 0.48 };
  Object.defineProperty(media, 'volume', { get() { return this._v; }, set(v) { this._v = v; setting = Math.round(v * 100); local.setItem('yt-player-volume', `{"data":"{\\"volume\\":${setting}}"}`); } });
  const player = {
    querySelector: () => media, getVolume: () => setting, isMuted: () => false, unMute() {},
    setVolume(v) { setting = v; media._v = v / 100 * 0.6; local.setItem('yt-player-volume', 'by-player'); },
    pauseVideo() { media.paused = true; },
  };
  const timers = [];
  const ctx = { window: { localStorage: local, sessionStorage: session, addEventListener() {}, removeEventListener() {} },
    performance: { now: () => timers.clock || 0 }, setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {},
    readNumber: fn => { try { const v = Number(fn()); return Number.isFinite(v) ? v : null; } catch (_) { return null; } }, Math };
  vm.createContext(ctx);
  vm.runInContext('let volumeSaveCount = 0; function flushVolumeSave() {}\n' + block + '\nthis.fadeThenPause = fadeThenPause;', ctx);
  ctx.fadeThenPause(player, 250);
  timers.clock = 1000;
  while (timers.length) timers.shift()();
  assert.equal(media.paused, true);
  assert.equal(setting, 80);
  assert.equal(local.getItem('yt-player-volume'), '{"data":"{\\"volume\\":80,\\"muted\\":false}"}');
});

test('a volume set from the extension is saved where YouTube Music reads it after a reload', () => {
  const src = read('extension/player-bridge.js');
  assert.match(src, /player\.setVolume\(value\);[\s\S]*?rememberVolumeSetting\(player\);/);
  const start = src.indexOf('  let volumeSaveTimer = 0, volumeSaveCount = 0, volumeSavePending = null;');
  const end = src.indexOf('  // Pausing: the sound goes down first', start);
  const storage = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
  const local = storage(), session = storage();
  local.setItem('yt-player-volume', JSON.stringify({ data: JSON.stringify({ volume: 16, muted: false }), expiration: 1, creation: 1 }));
  const slider = { value: 16, events: [], dispatchEvent(e) { this.events.push(e.type); } };
  const timers = [];
  const ctx = { window: { localStorage: local, sessionStorage: session }, document: { querySelector: () => slider },
    CustomEvent: class { constructor(type) { this.type = type; } }, Date, JSON, Math,
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: () => { timers.length = 0; },
    readNumber: fn => { try { const v = Number(fn()); return Number.isFinite(v) ? v : null; } catch (_) { return null; } } };
  vm.createContext(ctx);
  vm.runInContext(src.slice(start, end) + '\nthis.rememberVolumeSetting = rememberVolumeSetting;', ctx);
  ctx.rememberVolumeSetting({ getVolume: () => 6, isMuted: () => false });
  timers.shift()();
  assert.equal(JSON.parse(JSON.parse(local.getItem('yt-player-volume')).data).volume, 6);
  assert.ok(JSON.parse(local.getItem('yt-player-volume')).expiration > Date.now());
  assert.equal(JSON.parse(JSON.parse(session.getItem('yt-player-volume')).data).volume, 6);
  // YouTube Music's own slider is left alone.
  assert.equal(slider.value, 16);
  assert.deepEqual(slider.events, []);
});

test('the extension keeps the volume itself and puts it back once after a reload', () => {
  const src = read('src/apple-shell/controls.js');
  assert.match(src, /const VOLUME_KEY = 'ytmlsVolumeV1';/);
  // Put back once, on the first snapshot; not if the person already moved it.
  assert.match(src, /if \(volumeRestoreDone \|\| !Number\.isFinite\(payload\.volume\)\) return;/);
  assert.match(src, /if \(volumeTouchedByUser \|\| !bridge\) return;/);
  // Held until playback started and 4s passed (YouTube Music applies its own volume late).
  assert.match(src, /return !volumePlayStartedAt \|\| now - volumePlayStartedAt < 4000;/);
  // Never saved before the saved one was put back; written 500ms after the last change.
  assert.match(src, /if \(!volumeRestoreReady \|\| volumeState\.volume === null\) return;/);
  assert.match(src, /chrome\.storage\.local\.set\(\{\[VOLUME_KEY\]: \{volume, muted\}\}\);/);
  // Snapshots come every ~34ms: saved 400ms after the first change, the timer is never restarted.
  assert.match(src, /if \(performance\.now\(\) - volumeDirtySince >= 400\) \{ saveVolumeNow\(\); return; \}/);
  assert.match(src, /if \(!volumeSaveTimer\) volumeSaveTimer = setTimeout\(saveVolumeNow, 450\);/);
  assert.match(src, /addEventListener\('pagehide', \(\) => \{ if \(volumeDirtySince\) saveVolumeNow\(\); \}/);
  assert.match(src, /if \(volumeFading\) \{ volumeDirtySince = 0;/);
  assert.match(read('extension/player-bridge.js'), /fading: !!fading,/);
  // A volume change during a fade keeps its new saved copy.
  assert.match(read('extension/player-bridge.js'), /if \(volumeSaveCount !== saveMark\) \{/);
});

test('the moving background is equally light on every page (no jump when the Now Playing page opens)', () => {
  assert.match(read('src/apple-shell/ambient.js'), /function ambientVeil\(\) \{\s*return \.28;\s*\}/);
});

test('the no-blur-while-moving rule is keyed to the Now Playing page, not to <html>; the motion is measured', () => {
  const css = read('extension/apple-shell.css');
  assert.match(css, /ytmusic-player-page\.ytmls-am-moving\[slot="player-page"\] \* \{/);
  assert.doesNotMatch(css, /html\.ytmls-am\.ytmls-am-page-moving ytmusic-player-page\[slot="player-page"\] \*/);
  const layout = read('src/apple-shell/page-layout.js');
  assert.match(layout, /page\?\.classList\.add\('ytmls-am-moving'\)/);
  assert.match(layout, /globalThis\.ytmlsPageMotionDiagnostics = \(\) => pageMotionReport;/);
});

test('final review fixes: transient layout miss, volume slider match, extension off, held pointer, listening flush', () => {
  const layout = read('src/apple-shell/page-layout.js');
  assert.match(layout, /if \(!layout\) \{ root\.classList\.remove\('ytmls-am'\); return; \}/);
  const controls = read('src/apple-shell/controls.js');
  assert.match(controls, /const YTM_VOLUME_SLIDER = 'ytmusic-player-bar :is\(#volume-slider, #expand-volume-slider\)';/);
  assert.doesNotMatch(controls, /\[id\*="volume" i\], tp-yt-paper-slider/);
  assert.match(controls, /if \(!extensionEnabled\) \{ volumeRestoreDone = true; return; \}\s*restoreVolumeOnce\(payload\);/);
  const auto = read('src/content/auto-open.js');
  assert.match(auto, /event\.pointerType === 'mouse' && event\.buttons === 0 && !STATE\.pointerNativeDrag\) STATE\.pointerHeldAt = 0;/);
  assert.match(read('src/content/listening-history.js'), /\} catch \(_\) \{ if \(generation === listeningClearGeneration\) mergeListeningBack\(pending\); resolve\(\); \}/);
});

test('integrated review: volume is saved only from a person after a restore; fade keeps a change made during it', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /if \(!volumeTouchedByUser\) \{ volumeDirtySince = 0;/);
  assert.match(c, /if \(volumeForeignValues\.size >= 2\) volumeTouchedByUser = true;/);
  assert.match(c, /const ready = \(\) => \{ if \(!readOk\) return;/);
  const b = read('extension/player-bridge.js');
  assert.match(b, /if \(volumeSaveCount !== saveMark\) \{[\s\S]*?player\.setVolume\(now\)[\s\S]*?return;\s*\}/);
  assert.match(b, /flushVolumeSave\(\);\s*const setting = readNumber/);
});

test('integrated review: a shared Better Lyrics sign-in that gave up is retried by a song still wanted; candidate collection has a time limit', () => {
  const p = read('src/content/providers.js');
  assert.match(p, /const shared = await betterLyricsJwtInFlight;\s*if \(shared \|\| !trackKeyWanted\(trackKey\)\) return shared;/);
  const t = read('src/content/track-search.js');
  assert.match(t, /const current = \(\) => !timedOut && key === STATE\.lastTrackKey/);
  assert.match(t, /raceSearchDeadline\(collecting,/);
});

test('integrated review P1: UI that got stuck, leaks, and the base parts', () => {
  const panel = read('src/content/lyrics-panel.js');
  assert.match(panel, /window\.addEventListener\("blur", endCandidatePress\);/);
  assert.equal((panel.match(/保存しました（曲が切り替わったため/g) || []).length, 2);
  const full = read('src/content/fullscreen-now.js');
  assert.match(full, /if \(practiceFullscreen !== box\) return;/);
  assert.match(full, /progress\.addEventListener\('pointercancel', \(\) => \{ if \(!seeking\) return; seeking = false;/);
  const share = read('src/content/share-card.js');
  assert.match(share, /const timer = setTimeout\(\(\) => resolve\(null\), 6000\);/);
  assert.ok(share.indexOf("addEventListener('click', closeShareCard)") < share.indexOf('await loadShareArtwork'));
  const controls = read('src/apple-shell/controls.js');
  assert.match(controls, /shuffleMode = !shuffleMode;/);
  assert.match(controls, /!\(lastSnapshot\.time >= time - 0\.3\)/);
  assert.match(read('src/apple-shell/setup.js'), /function forgetShell\(\) \{[\s\S]*?guideSignature = '';[\s\S]*?ui\.toast = null;/);
  assert.match(read('src/apple-shell/building.js'), /if \(!escapeListenerAdded\) \{ escapeListenerAdded = true;/);
  assert.match(read('src/apple-shell/side-menu.js'), /if \(!entry\.isConnected\) \{\s*const sectionsNow = guideSections\(\);/);
  assert.match(read('src/apple-shell/ambient.js'), /image\.onerror = \(\) => \{ layer\.remove\(\);/);
  assert.match(read('extension/empty-width.js'), /el\.removeAttribute\('id'\);/);
  const check = read('extension/provider-check.js');
  assert.match(check, /\(data\?\.data\?\.lyrics \?\? data\?\.lyrics\)\.trim\(\)/);
  assert.match(check, /\} finally \{\s*button\.disabled = false;/);
  assert.match(read('extension/readings-offscreen.js'), /request\.reply\(\{ok:false,error:'読み仮名処理に時間がかかりすぎました'\}\);\s*stopReadingWorker\(\);/);
  const broker = read('extension/storage-broker.js');
  assert.match(broker, /userUndo\.get\(message\.token\) \|\| await readUndoFromSession\(message\.token\)/);
  assert.match(broker, /readingSnapshot\(map\[item\.id\] \?\? null\) !== readingSnapshot\(JSON\.parse\(item\.after\)\)/);
});

test('integrated review P2: the smaller fixes stay in place', () => {
  const t = read('src/content/timing-offset.js');
  assert.match(t, /else if \(trackTimingPreview\) trackTimingPreview = null;/);
  assert.match(t, /if \(trackTimingPopoverListeners\) return;/);
  assert.match(t, /ghost\.inert = true;/);
  assert.match(read('src/content/lyrics-panel.js'), /if \(lyricsToolsPaneEl\.hidden && !lyricsToolsPaneEl\.firstChild && !lyricsToolsPaneMode\) return;/);
  assert.match(read('src/content/remote-fetch.js'), /if \(attempt >= 2 \|\| \(options\.trackKey && !trackKeyWanted\(options\.trackKey\)\)\) return result;/);
  assert.match(read('src/content/track-search.js'), /if \(STATE\.searchCutoffKey === key\) return;/);
  assert.match(read('src/content/track-search.js'), /async function checkTrackChangeInner\(\)/);
  assert.match(read('src/content/lyrics-prefetch.js'), /if \(prefetchCancel === myCancel\) prefetchCancel = null;/);
  assert.match(read('src/content/side-lyrics.js'), /if \(miniPlayerOpening\) \{ miniPlayerWantOpen = /);
  assert.doesNotMatch(read('src/content/side-lyrics.js'), /setAttribute\('aria-label', (lyricsButton|play)\.title\)/);
  assert.match(read('src/content/listening-history.js'), /let listeningFlushChain = Promise\.resolve\(\);/);
  assert.match(read('src/content/queue-drag.js'), /event\.target\.localName === QUEUE_ROW \? event\.target : null/);
  assert.match(read('src/content/fade-pause.js'), /stop\?\.\(\); send\(fadeOnPauseValue\);/);
  assert.match(read('src/apple-shell/side-menu.js'), /if \(location\.href === from && !location\.pathname\.startsWith\('\/search'\)\)/);
  assert.match(read('extension/background.js'), /url\.port \|\| url\.username/);
  assert.match(read('extension/settings-presets.js'), /uiVersion: Math\.max\(/);
  assert.match(read('extension/player-depth-scroll-guard.js'), /tp-yt-iron-dropdown,ytmusic-menu-popup-renderer/);
});

test('review round 2: new P1 and P2 fixes stay in place', () => {
  assert.match(read('src/apple-shell/queue.js'), /if \(!target\.isConnected\) \{\s*const fresh = queueItems\(\);/);
  assert.match(read('src/apple-shell/now-playing.js'), /ui\.progress\.addEventListener\('pointercancel', event => \{\s*if \(!seeking\) return;/);
  assert.match(read('extension/provider-check.js'), /resolve\(\{state: 'error', timedOut: true\}\), Math\.min\(15000, left\)/);
  assert.match(read('src/content/lyrics-panel.js'), /performance\.now\(\) - candidatePointerDownAt > 5000/);
  assert.match(read('extension/player-bridge.js'), /function flushVolumeSave\(\)/);
  assert.match(read('src/content/external-tab.js'), /if \(!externalLyricsButton\?\.isConnected \|\| !externalLyricsHost\?\.isConnected\)/);
  assert.match(read('src/content/external-tab.js'), /if \(!externalNativeLabelMayExist\) return;/);
  assert.match(read('src/content/lyrics-panel.js'), /if \(lyricsToolsPaneMode === "candidates"\) closeLyricsToolsPane\(\);/);
  assert.match(read('src/content/lyrics-panel.js'), /曲が切り替わっているため保存できません。もう一度開いてください。/);
  assert.match(read('src/content/remote-fetch.js'), /if \(error\?\.message === "timeout"\) return \{ ok: false, status: 0, data: null, timedOut: true \};/);
  assert.match(read('src/content/track-search.js'), /<= generationBefore \+ 1\) STATE\.isSearching = false;/);
  assert.match(read('src/content/side-lyrics.js'), /if \(!miniPlayerWantOpen\) \{ try \{ win\.close\(\); \} catch \(_\) \{\} return false; \}/);
  const listening = read('src/content/listening-history.js');
  assert.match(listening, /if \(generation !== listeningClearGeneration\) \{ resolve\(\); return; \}/);
  assert.match(listening, /if \(!Array\.isArray\(value\)\) continue;/);
  assert.match(read('src/content/phrase-search.js'), /STATE\.lines !== phraseSearchLines && input\.value/);
  const share = read('src/content/share-card.js');
  assert.ok(share.indexOf('artwork = await loadShareArtwork') > share.indexOf("querySelector('.ytmls-share-save').addEventListener"));
  assert.match(read('src/apple-shell/controls.js'), /if \(!volumeRestoreReady \|\| volumeGuardActive\(\) \|\| volumeFading \|\| !volumeTouchedByUser\) return;/);
  assert.match(read('extension/music-glass.js'), /artFailures\.delete\(art\);/);
  assert.match(read('src/apple-shell/ambient.js'), /if \(!loaded && layer\.isConnected\) image\.onerror\(\);/);
  assert.match(read('extension/data-manager.js'), /if \(revision !== savedTracksRevision\) return;/);
  assert.match(read('extension/popup.js'), /if \(revision !== providerSaveRevision\) return;/);
  assert.match(read('extension/player-bridge.js'), /thumbs\.slice\(0, 20\)\.filter/);
  assert.match(read('extension/player-bridge.js'), /bridgeTranslators\.size >= 4/);
  assert.match(read('extension/storage-broker.js'), /await rememberUndoInSession\(undoToken, undoItem\);/);
});

test('review round 3: new P2 fixes stay in place', () => {
  assert.match(read('src/content/timing-offset.js'), /div\.tabIndex = tabStopGiven \? -1 : 0;/);
  const panel = read('src/content/lyrics-panel.js');
  assert.match(panel, /if \(panelEl && listEl && !panelEl\.contains\(listEl\)\)/);
  assert.match(panel, /const setLocalBusy = busy => \{/);
  assert.match(panel, /if \(playing && playing !== videoId\) \{ closeLyricsToolsPane\(\); return; \}/);
  assert.match(read('src/content/lyrics-storage.js'), /if \(!STATE\.pinnedLyricsLoaded\) STATE\.pinnedLyrics = /);
  assert.match(read('src/content/state.js'), /if \(STATE\.collectKeys\?\.has\(trackKey\)\) return trackKey\.replace\(\/\^collect\\d\+::\/, ''\) === STATE\.lastTrackKey;/);
  assert.doesNotMatch(read('src/content/track-search.js'), /if \(STATE\.searchCutoffKey === key\) STATE\.searchCutoffKey = "";/);
  assert.match(read('src/content/practice.js'), /if \(practiceFullscreen\?\.inert\) \{ practiceFullscreenReopen = true; return; \}/);
  assert.match(read('src/content/listening-history.js'), /if \(isMap\(song\)\) out\.songs\[id\] = song;/);
  assert.match(read('src/content/side-lyrics.js'), /lyricsReadingGeneration, message\]\.join/);
  assert.match(read('src/apple-shell/queue.js'), /info\.title, info\.byline, info\.duration, info\.current, info\.art/);
  assert.match(read('src/apple-shell/ambient.js'), /let loaded = false;/);
  assert.match(read('extension/music-glass.js'), /if \(token !== generation \|\| backdrop !== canvas \|\| lastArt\) return;/);
  assert.match(read('extension/provider-check.js'), /for \(const tab of tabs\.slice\(0, 3\)\)/);
  assert.match(read('extension/player-bridge.js'), /!bridgeTranslatorsInUse\.get\(key\)/);
  assert.match(read('extension/backup.js'), /if \(await localRestoreLanded\(localData, partial\)\) return;/);
  assert.match(read('extension/popup.js'), /if \(revision !== readingSaveRevision\) return;/);
});

test('shuffle is a usual on / off: the song goes on, the rest is shown and played in a shuffled order', () => {
  const c = read('src/apple-shell/controls.js');
  const shuffle = c.slice(c.indexOf('    shuffle: () => {'), c.indexOf('    ytmShuffle: () => {'));
  assert.doesNotMatch(shuffle, /press\(|ytmShuffle\(/, 'YouTube Music own shuffle is not used');
  assert.match(shuffle, /chrome\.storage\.local\.set\(\{\[SHUFFLE_MODE_KEY\]: shuffleMode\}\)/);
  assert.match(c, /next: \(\) => \{ if \(shuffleMode && playNextShuffled\(\)\) return;/);
  assert.match(c, /if \(box\.style\.order !== order\) box\.style\.order = order;/);
  assert.match(c, /function shuffleRowBox\(item\)/);
  assert.match(c, /const lead = document\.hidden \? 1\.6 : 0\.7;/);
  assert.match(c, /before <= lastSnapshot\.time\)\) return;/, 'a seek to the end does not jump');
  assert.match(c, /return n > 1 \? `\$\{id\}\\n#\$\{n\}` : id;/, 'the same song twice is told apart');
  assert.match(read('src/apple-shell/album-buttons.js'), /if \(!shuffleMode && !ytmShuffleOn\(\)\)/);
  assert.match(read('extension/style.css'), /\.ytmls-shuffle-list > \.ytmls-shuffle-row, html\.ytmls-shuffle-on \.ytmls-shuffle-list > \.ytmls-shuffle-other \{ flex: none !important; \}/);
  assert.match(read('extension/style.css'), /html\.ytmls-shuffle-on \.ytmls-shuffle-list \{ display: flex !important; flex-direction: column !important; \}/);
  assert.match(read('src/apple-shell/building.js'), /button\('shuffle', 'シャッフル', 'shuffle', transport\.shuffle\)/);
});

test('review round 4: shuffle and the other new findings stay fixed', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /if \(!extensionEnabled\) \{ if \(root\.classList\.contains\('ytmls-shuffle-on'\)\) clearShuffleOrder\(\); \}/);
  assert.match(read('src/apple-shell/page-layout.js'), /if \(!extensionEnabled\) \{ try \{ clearShuffleOrder\(\); \} catch \(_\) \{\} \}/);
  assert.match(c, /shuffleJustPlayed\.push\(\{id: shuffleOrder\.shift\(\), until: performance\.now\(\) \+ 4000\}\);/);
  assert.match(c, /if \(id && id !== lastSongId\) shuffleJumpedFor = '';/);
  assert.match(c, /function shuffleCurrentIndex\(items\)/);
  assert.match(c, /if \(!chrome\.runtime\?\.lastError && !shuffleToggledHere\)/);
  assert.match(read('src/apple-shell/now-playing.js'), /ui\[name\]\.hidden = name === 'shuffle' \? false : !native;/);
  assert.match(read('src/content/track-search.js'), /const collectKey = `collect\$\{token\}::\$\{key\}`;/);
  assert.match(read('src/content/track-search.js'), /if \(cacheSource === "cache" && !cachedToApply\)/);
  assert.match(read('src/content/lyrics-storage.js'), /if \(!STATE\.storageChangedFields\?\.has\("lyricsEdits"\)\)/);
  assert.match(read('src/content/lyrics-prefetch.js'), /shuffleNextIndex\?\.\(\)/);
  assert.match(read('src/content/english-readings.js'), /!chrome\.runtime\.lastError && !englishReadingOverridesLoaded/);
  assert.match(read('src/content/practice.js'), /if\(!practiceChangedFirst\.local\)practiceData=/);
  assert.match(read('src/content/fullscreen-now.js'), /if \(event\.button !== 0\) return; seeking = true;/);
  assert.match(read('src/content/lyrics-panel.js'), /if \(!panelDocumentListeners\) \{/);
  assert.match(read('extension/backup.js'), /if \(blob\.size > MAX_BACKUP_BYTES && !window\.confirm/);
  assert.match(read('extension/backup.js'), /const untouched = keys\.filter/);
  assert.match(read('extension/data-manager.js'), /try \{ await mutateData\(\{action:"migrateReadings"\}\); \} catch \(_\) \{\}/);
  assert.match(read('extension/player-bridge.js'), /if \(bridgeTranslators\.get\(source\) === made\) bridgeTranslators\.delete\(source\);/);
});

test('shuffle takes every song but the one playing (also those above it); played ones go on top', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /let after = new Set\(ids\.filter\(\(id, index\) => index !== current && !just\.has\(id\) && !played\.has\(id\)\)\);/);
  assert.match(c, /const order = index === current \? '0' : String\(playedPlace\.get\(ids\[index\]\) \?\? place\.get\(ids\[index\]\) \?\? items\.length \+ 1\);/);
});

test('review round 5: the narrow leftovers are closed', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /before - lastSnapshot\.time > 5 && lastSnapshot\.time < 3\) shuffleJumpedFor = '';/);
  assert.match(c, /if \(!marked\.length\) return items\.findIndex\(\(item, index\) => byTitle\(index\)\);/);
  assert.match(read('src/content/settings.js'), /else data = \{\.\.\.data, \.\.\.syncChangesBeforeLoad\};/);
  assert.match(read('extension/storage-broker.js'), /try \{ YTMLSBackupValidation\.local\(\{\[key\]:\{\[id\]:map\[id\]\}\}\); \}/);
});

test('shuffle moves a song with a video version as one (its wrapper), and counts it once', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /let box = item\.closest\('ytmusic-playlist-panel-video-wrapper-renderer'\) \|\| item;/);
  assert.match(c, /function shuffleQueueItems\(\)/);
  assert.match(c, /globalThis\.ytmlsShuffleDiagnostics = /);
});

test('shuffle next presses the visible version row, and falls back to YouTube Music next when nothing moved', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /const hiddenInWrapper = item => \{/);
  assert.match(c, /if \(lastSnapshot\.videoId === songBefore && shuffleMode\) press\(barButton\('\.next-button'\)\);/);
});

test('a queue row is played through the page with YouTube Music own endpoint for it', () => {
  const b = read('extension/player-bridge.js');
  assert.match(b, /if \(message\.type === 'play-queue-item'\) \{/);
  assert.match(b, /dispatch\.call\(item, new CustomEventCtor\('yt-navigate', \{bubbles: true, composed: true, detail: \{endpoint: target\}\}\)\);/);
  assert.match(b, /delete watch\.index;/);
  assert.match(read('src/apple-shell/queue.js'), /bridge\.send\(\{type: 'play-queue-item', payload: \{index\}\}\);/);
});

test('shuffle only uses the person own list, never the 自動再生 suggestions under it', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /if \(item\.closest\('#automix-contents, \[id\*="automix" i\], ytmusic-automix-section, \.automix'\)\) return false;/);
  assert.match(c, /自動再生がオフ\|自動再生中/);
  assert.match(c, /if \(suggestionsHeading && \(suggestionsHeading\.compareDocumentPosition\(item\) & Node\.DOCUMENT_POSITION_FOLLOWING\)\) return false;/);
  assert.match(c, /child\.classList\.add\('ytmls-shuffle-other'\);/);
  assert.match(read('extension/style.css'), /\.ytmls-shuffle-list > \.ytmls-shuffle-other \{ flex: none !important; \}/);
});

test('repeat is pressed once: the player bar mode counts as a change, so オフ → すべて is not doubled to 1曲', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /pressChanging\(el, button => `\$\{repeatMode\(\)\}\|\$\{stateOf\(button\)\}`\);/);
});

test('shuffle with リピート：すべて starts a new shuffled round when every song has played', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /if \(!after\.size && ids\.length > 1 && repeatMode\(\) === 'all'\) \{/);
  assert.match(c, /repeat=\$\{repeatMode\(\)\}/);
});

test('リピート：すべて starts the second time round from the first song of the person own list', () => {
  const c = read('src/apple-shell/controls.js');
  assert.match(c, /const repeatAll = !shuffleMode && repeatMode\(\) === 'all';/);
  assert.match(c, /if \(items\.length < 2 \|\| current !== items\.length - 1\) return;\n\s+shuffleJumpedFor = lastSnapshot\.videoId;\n\s+playQueueItem\(items\[0\]\);/);
  assert.match(c, /shuffleRoundEndedOn = currentId;/);
  assert.match(c, /shuffleLastCurrent !== shuffleRoundEndedOn/);
});
