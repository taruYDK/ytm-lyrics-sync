import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('settings page has one switch for the light mode (動きと効果を減らす)', () => {
  const html = read('extension/popup.html');
  assert.match(html, /id="reduceEffectsToggle"/);
  assert.match(html, /<script src="reduce-effects-popup\.js"><\/script>/);
  const js = read('extension/reduce-effects-popup.js');
  assert.match(js, /const key = 'musicGlassLightweight'/);
  // The background picture switch no longer turns the light mode off behind the user's back.
  assert.doesNotMatch(read('extension/music-glass-quick.js'), /musicGlassLightweight/);
  assert.doesNotMatch(read('extension/music-glass-popup-details.js'), /musicGlassLightweight/);
});

import vm from 'node:vm';
function sleepWorld({time = 10, duration = 200, paused = false} = {}) {
  const media = {paused, pauses: 0, pause() { this.paused = true; this.pauses++; }};
  // Stopping goes through the player (which fades the sound out): counted as a pause here.
  const toggle = () => media.pause();
  const intervals = new Map(); let id = 0;
  const c = vm.createContext({
    Date, setInterval: fn => { intervals.set(++id, fn); return id; }, clearInterval: i => intervals.delete(i), setTimeout: () => 0, clearTimeout() {},
    getVideoElement: () => media, getAuthoritativeVideoId: () => 'v', requestPlayerToggle: toggle,
    getAuthoritativePlaybackTime: () => c.time, getAuthoritativeDuration: () => duration,
    lyricsToolsEl: null, lyricsToolsPaneEl: null, lyricsToolsPaneMode: '', panelEl: null, setTextIfChanged() {}, setAttrIfChanged() {},
    time,
  });
  vm.runInContext(read('src/content/sleep-timer.js'), c);
  return {c, media, intervals};
}
test('sleep timer stops the music when its minutes are up', () => {
  const {c, media, intervals} = sleepWorld();
  vm.runInContext('setSleepTimer({mode: "minutes", minutes: 15, endsAt: Date.now() + 60000})', c);
  assert.equal(intervals.size, 1);
  vm.runInContext('checkSleepTimer()', c); assert.equal(media.pauses, 0, 'not yet');
  vm.runInContext('sleepTimer.endsAt = Date.now() - 1; checkSleepTimer()', c);
  assert.equal(media.pauses, 1); assert.equal(intervals.size, 0, 'and switches itself off');
  assert.equal(vm.runInContext('sleepTimer', c), null);
});
test('sleep timer set to the end of the song stops just before it ends', () => {
  const {c, media} = sleepWorld({time: 100, duration: 200});
  vm.runInContext('setSleepTimer({mode: "track"})', c);
  vm.runInContext('checkSleepTimer()', c); assert.equal(media.pauses, 0);
  c.time = 199.7; vm.runInContext('checkSleepTimer()', c); assert.equal(media.pauses, 1);
});

function loopWorld() {
  const seeks = [];
  const lines = [{time: 0}, {time: 10}, {time: 14}, {time: 20}];
  const c = vm.createContext({
    STATE: {lines, currentIndex: 1, hasSync: true, enabled: true, trackingEnabled: true},
    performance: {now: () => c.now}, now: 10000, time: 11,
    setInterval: () => 1, clearInterval() {}, getVideoElement: () => ({paused: false}), getAuthoritativeVideoId: () => 'v',
    getAuthoritativeDuration: () => 200, getAuthoritativePlaybackTime: () => c.time,
    playbackTimeForLyricsTime: t => t - 0.5, // the song's timing offset: lyrics run 0.5s ahead
    requestPlayerSeek: (id, t) => { seeks.push([id, t]); return true; },
    listEl: null, lyricsToolsEl: null, setTextIfChanged() {}, setAttrIfChanged() {}, setPropIfChanged() {},
  });
  vm.runInContext(read('src/content/line-loop.js'), c);
  return {c, seeks};
}
test('line repeat goes back to the line\'s start at its end, grows by a line, and ends when moved away', () => {
  const {c, seeks} = loopWorld();
  assert.equal(vm.runInContext('startLineLoop()', c), true);
  vm.runInContext('checkLineLoop()', c); assert.deepEqual(seeks, []);
  c.time = 13.46; vm.runInContext('checkLineLoop()', c);
  assert.deepEqual(seeks, [['v', 9.5]], 'to the line start (with the timing offset)');
  c.now += 500; c.time = 13; vm.runInContext('extendLineLoop(); checkLineLoop()', c);
  assert.equal(seeks.length, 1, 'two lines now: it runs on to the third line\'s start');
  c.time = 60; vm.runInContext('checkLineLoop()', c);
  assert.equal(vm.runInContext('lineLoop', c), null, 'a seek far away ends it');
});

function translationWorld(availability = 'available') {
  const created = [];
  const Translator = {
    availability: async ({sourceLanguage, targetLanguage}) => (targetLanguage === 'ja' ? availability : 'unavailable'),
    create: async options => { created.push(options.sourceLanguage); return {translate: async text => `訳:${text}`}; },
  };
  const LanguageDetector = {create: async () => ({detect: async () => [{detectedLanguage: 'es', confidence: 0.9}]})};
  const c = vm.createContext({globalThis: null, Translator, LanguageDetector, Map, Promise, Error, String, Number, setTimeout, clearTimeout});
  c.globalThis = c;
  vm.runInContext(read('src/content/lyrics-translation.js'), c);
  return {c, created};
}
test('translation: Japanese lyrics are left alone; others get the detected language and per-line translations', async () => {
  const {c, created} = translationWorld();
  const ja = await vm.runInContext('prepareLyricsTranslation([{text: "夜明け前の街を"}, {text: "Hold on"}])', c);
  assert.match(ja.error, /日本語の歌詞/);
  const ko = await vm.runInContext('prepareLyricsTranslation([{text: "사랑해요 너를"}])', c);
  assert.equal(ko.source, 'ko', 'Hangul is Korean without asking the detector');
  const es = await vm.runInContext('prepareLyricsTranslation([{text: "Bailando en la lluvia"}])', c);
  assert.deepEqual({...es}, {source: 'es', availability: 'available'});
  assert.equal(await vm.runInContext('translateLyricsLine("es", "Bailando")', c), '訳:Bailando');
  await vm.runInContext('translateLyricsLine("es", "Bailando")', c);
  assert.deepEqual(created, ['es'], 'one translator per language, results kept');
  assert.equal(vm.runInContext('lyricsLineNeedsTranslation("♪")', c), false);
  assert.equal(vm.runInContext('lyricsLineNeedsTranslation("君に Hold on")', c), false, 'kana: already Japanese');
});
test('translation: a language the browser cannot translate says so', async () => {
  const {c} = translationWorld('unavailable');
  const r = await vm.runInContext('prepareLyricsTranslation([{text: "Hold on, the light is coming"}])', c);
  assert.match(r.error, /対応していません/);
});

test('finding a song by its words: cache, pinned and local lyrics, folded kana, readings, names', () => {
  const c = vm.createContext({
    STATE: {
      lyricsCache: new Map([
        ['hoshi::a::abcdefghijk', {lines: [{text: 'きらめく星の下で'}, {text: '君を待っている'}], title: '星の歌', artist: '歌手A'}],
        ['x::y::no-video-id', {lines: [{text: '君を待っている'}]}],
      ]),
      pinnedLyrics: {zyxwvutsrqp: {title: 'Neon', artist: 'B', result: {lines: [{words: [{text: 'キミヲ'}, {text: 'マッテル'}]}]}}},
      localLyrics: {localsong01: {title: 'ローカル', artist: 'C', rawLrc: '[00:01.00]ＨＥＬＬＯ　ｗｏｒｌｄ\n[00:02.00]<00:02.00>さようなら'}},
    },
    practiceData: {}, JSON,
  });
  vm.runInContext(read('src/content/lyrics-finder.js'), c);
  const find = q => JSON.parse(vm.runInContext(`JSON.stringify(findSongsByLyrics(${JSON.stringify(q)}).map(s => s.videoId + ':' + s.line))`, c));
  assert.deepEqual(find('きみを'), ['zyxwvutsrqp:キミヲマッテル'], 'katakana found by hiragana; kanji needs its reading');
  vm.runInContext('lyricsFinderReadings.set("abcdefghijk", ["きらめくほしのしたで", "きみをまっている"])', c);
  assert.deepEqual(find('きみを').sort(), ['abcdefghijk:君を待っている', 'zyxwvutsrqp:キミヲマッテル']);
  assert.deepEqual(find('hello world'), ['localsong01:ＨＥＬＬＯ　ｗｏｒｌｄ'], 'full-width and case folded; times stripped');
  assert.deepEqual(find('星の歌'), ['abcdefghijk:きらめく星の下で'], 'the song name too');
  assert.deepEqual(find('あ'), [], 'one letter is too little');
});

test('bridge plays a found song through YouTube Music\'s navigation', () => {
  const player = {getVideoData: () => ({video_id: 'a'}), getCurrentTime: () => 1, getDuration: () => 100, getPlayerState: () => 1, querySelector: () => null};
  // (The same small event world as tests/performance.test.mjs.)
  const listeners = {}; let out = null, navigated = null;
  class EventTarget { addEventListener(t, fn) { (listeners[t] ||= []).push(fn); } dispatchEvent(e) { for (const fn of listeners[e.type] || []) fn(e); return true; } }
  class CustomEvent { constructor(type, init) { this.type = type; this._d = init?.detail; } get detail() { return this._d; } }
  const attrs = {};
  const document = Object.assign(new EventTarget(), {documentElement: {getAttribute: k => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: k => { delete attrs[k]; }}, getElementById: () => player, querySelector: () => null});
  const c = vm.createContext({window: {addEventListener() {}}, document, EventTarget, CustomEvent, JSON, crypto: {randomUUID: () => 'k'}, performance: {now: () => 0}, setTimeout: () => 1, clearTimeout() {}, Date});
  vm.runInContext(read('extension/player-bridge.js'), c);
  document.addEventListener('ytmls-bridge-out-k', e => { out = JSON.parse(e.detail); });
  document.addEventListener('yt-navigate', e => { navigated = e.detail.endpoint; });
  document.dispatchEvent(new CustomEvent('ytmls-bridge-in-k', {detail: JSON.stringify({type: 'play-video', payload: {videoId: 'abcdefghijk'}})}));
  assert.deepEqual(JSON.parse(JSON.stringify(navigated)), {watchEndpoint: {videoId: 'abcdefghijk'}});
  assert.deepEqual(out, {type: 'play-video-result', payload: {videoId: 'abcdefghijk', ok: true}});
  document.dispatchEvent(new CustomEvent('ytmls-bridge-in-k', {detail: JSON.stringify({type: 'play-video', payload: {videoId: 'bad id!'}})}));
  assert.equal(out.payload.ok, false);
});

test('your own English readings: cleaned to katakana, checked words, kept in the backup', async () => {
  const stored = {};
  const chrome = {runtime: {lastError: null}, storage: {sync: {get: (d, cb) => cb({...d, ...stored}), set: (v, cb) => { Object.assign(stored, v); cb(); }}, onChanged: {addListener() {}}}};
  const c = vm.createContext({chrome, Promise, Object, String, Error, JSON});
  vm.runInContext(read('src/content/english-readings.js'), c);
  assert.equal(vm.runInContext('cleanEnglishReading("らいと")', c), 'ライト');
  assert.equal(vm.runInContext('cleanEnglishReading("light")', c), '', 'letters are not a reading');
  assert.equal(vm.runInContext('validEnglishReadingWord("don\'t")', c), true);
  assert.equal(vm.runInContext('validEnglishReadingWord("__proto__")', c), false);
  await vm.runInContext('saveEnglishReadingOverrides({light: "ラァイト"})', c);
  assert.deepEqual(JSON.parse(JSON.stringify(stored)), {englishReadingOverrides: {light: 'ラァイト'}});
  assert.equal(vm.runInContext('englishReadingOverridesRevision', c), 1, 'the reading cache key changes');
  // The backup page accepts it, and refuses anything else under that name.
  const v = vm.createContext({globalThis: {}});
  vm.runInContext(read('extension/backup-validation.js'), v);
  const check = data => vm.runInContext(`globalThis.YTMLSBackupValidation.sync(${JSON.stringify(data)})`, v);
  check({englishReadingOverrides: {light: 'ライト', "don't": 'ドント'}});
  assert.throws(() => check({englishReadingOverrides: {light: '<b>'}}));
  assert.match(read('extension/backup.js'), /"englishReadingOverrides",/);
});

test('the dictionary\'s English readings give way to your own', async () => {
  const dict = {light: 'ライト', on: 'オン'};
  const c = vm.createContext({
    chrome: {runtime: {sendMessage: async () => ({ok: true, dictionary: dict})}},
    loadEnglishReadingOverrides: async () => ({light: 'ラァイト', other: 'アザー'}),
    Promise, Object, Array, Set, String, Error, JSON,
  });
  const source = read('src/content/readings.js');
  const start = source.indexOf('  // The dictionary\'s readings, with your own');
  const end = source.indexOf('\n  }', source.indexOf('async function getEnglishReadings')) + 4;
  vm.runInContext(source.slice(start, end), c);
  assert.deepEqual(JSON.parse(JSON.stringify(await vm.runInContext('getEnglishReadings(["Hold on, the light"])', c))), {light: 'ラァイト', on: 'オン'});
  assert.deepEqual(JSON.parse(JSON.stringify(await vm.runInContext('getEnglishReadings(["light"], {raw: true})', c))), dict);
});

test('progress bars: the lyrics line at a time (with the timing offset), ♪ in a long gap', () => {
  const lines = [{time: 10, end: 14, text: '一行目'}, {time: 14, end: 18, text: ''}, {time: 30, end: 34, text: '三行目'}];
  const c = vm.createContext({
    STATE: {enabled: true, hasSync: true, lines, displayedVideoId: 'v', trackTimingOffsets: {}},
    getAuthoritativeVideoId: () => 'v', getVideoElement: () => null, getAuthoritativeDuration: () => 100,
    timingOffsetSeconds: () => 1, playbackTimeForLyricsTime: t => t - 1,
    editableLineText: line => line.text, globalThis: {}, Object, JSON, String, Number, Math,
  });
  vm.runInContext(read('src/content/lyrics-at.js'), c);
  const at = s => vm.runInContext(`lyricsLineAtPlayback(${s})`, c);
  assert.equal(at(5), '', 'before the first line');
  assert.equal(at(9.5), '一行目', 'lyrics run 1s ahead of the player');
  assert.equal(at(14), '♪', 'an empty line');
  assert.equal(at(25), '♪', 'long after a line, before the next');
  assert.equal(at(29), '三行目');
  c.STATE.displayedVideoId = 'other';
  assert.equal(at(29), '', 'nothing for lyrics of another song');
});

test('pausing through the player fades the sound out first, puts the volume back, and can be turned off', () => {
  const timers = []; let now = 0;
  const media = {volume: 0.8, muted: false, paused: false};
  const calls = [];
  const player = {getVideoData: () => ({video_id: 'v'}), getCurrentTime: () => 1, getDuration: () => 100, getPlayerState: () => (media.paused ? 2 : 1),
    pauseVideo() { media.paused = true; calls.push('pause'); }, playVideo() { media.paused = false; calls.push('play'); }, querySelector: sel => (sel.includes('video') ? media : null)};
  const listeners = {};
  class EventTarget { addEventListener(t, fn) { (listeners[t] ||= []).push(fn); } dispatchEvent(e) { for (const fn of listeners[e.type] || []) fn(e); return true; } }
  class CustomEvent { constructor(type, init) { this.type = type; this._d = init?.detail; } get detail() { return this._d; } }
  const attrs = {};
  const document = Object.assign(new EventTarget(), {documentElement: {getAttribute: k => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: k => { delete attrs[k]; }}, getElementById: () => player, querySelector: () => null});
  const c = vm.createContext({window: {addEventListener() {}}, document, EventTarget, CustomEvent, JSON, Math, crypto: {randomUUID: () => 'k'}, performance: {now: () => now},
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, Date});
  vm.runInContext(read('extension/player-bridge.js'), c);
  const send = m => document.dispatchEvent(new CustomEvent('ytmls-bridge-in-k', {detail: JSON.stringify(m)}));
  const run = () => { while (timers.length) { now += 30; timers.shift()(); if (now > 3000) break; } };
  timers.length = 0;
  // A press (Space, the button): a short fade, stopped within about a quarter second.
  const began = now;
  send({type: 'toggle-playback', payload: {videoId: 'v'}});
  now += 100; timers.shift()();
  assert.ok(media.volume < 0.8 && !media.paused, 'getting quieter, still playing');
  run();
  assert.deepEqual(calls, ['pause']); assert.equal(media.volume, 0.8, 'volume put back once paused');
  assert.ok(now - began <= 300, `a press stops quickly (${now - began}ms)`);
  // The sleep timer: the long fade, still playing after half a second.
  media.paused = false; calls.length = 0; timers.length = 0;
  send({type: 'toggle-playback', payload: {videoId: 'v', fade: 'long'}});
  now += 500; timers.shift()();
  assert.ok(media.volume < 0.8 && media.volume > 0 && !media.paused, 'long fade still going');
  run();
  assert.deepEqual(calls, ['pause']); assert.equal(media.volume, 0.8);
  // Pressed again during the fade: keeps playing at its own volume.
  media.paused = false; calls.length = 0; timers.length = 0;
  send({type: 'toggle-playback', payload: {videoId: 'v'}}); now += 100;
  send({type: 'toggle-playback', payload: {videoId: 'v'}});
  assert.equal(media.volume, 0.8); assert.equal(media.paused, false); assert.deepEqual(calls, []);
  // Off: pauses at once.
  timers.length = 0;
  send({type: 'fade-config', enabled: false});
  send({type: 'toggle-playback', payload: {videoId: 'v'}});
  assert.deepEqual(calls, ['pause']);
});

test('listening history: counts a play after 30 seconds, adds up by day, summarizes by period', () => {
  let now = Date.parse('2026-12-03T12:00:00');
  const media = {paused: false, ended: false};
  const c = vm.createContext({
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } },
    STATE: {enabled: true}, getVideoElement: () => media, getAuthoritativeVideoId: () => 'abcdefghijk', getAuthoritativeDuration: () => 200,
    getAuthoritativePlaybackTime: () => media.time ?? 60,
    getTrackInfo: () => ({videoId: 'abcdefghijk', title: '星の歌', artist: '歌手A, 歌手B'}),
    chrome: {storage: {local: {get() {}, set() {}}}, runtime: {}}, setInterval: () => 1, clearInterval() {}, addEventListener() {}, document: {addEventListener() {}},
    Object, Math, String, Number, Map, Promise, JSON,
  });
  vm.runInContext(read('src/content/listening-history.js'), c);
  vm.runInContext('listeningLastFlush = Date.now(); listeningTick()', c); // the first tick only starts the clock
  for (let i = 0; i < 5; i++) { now += 5000; vm.runInContext('listeningTick()', c); }
  let day = JSON.parse(vm.runInContext('JSON.stringify(listeningPending.days)', c))['2026-12-03'];
  assert.deepEqual(day.abcdefghijk, [0, 25, 0], '25 seconds: not yet a play');
  now += 5000; vm.runInContext('listeningTick()', c);
  day = JSON.parse(vm.runInContext('JSON.stringify(listeningPending.days)', c))['2026-12-03'];
  assert.deepEqual(day.abcdefghijk, [1, 30, 0], 'no lyrics shown: not a play with lyrics');
  media.paused = true; now += 5000; vm.runInContext('listeningTick()', c);
  assert.equal(JSON.parse(vm.runInContext('JSON.stringify(listeningPending.days)', c))['2026-12-03'].abcdefghijk[1], 30, 'paused time is not counted');
  // The same song from its beginning again (repeat): another play once 30 seconds are heard.
  media.paused = false; media.time = 2;
  for (let i = 0; i < 7; i++) { now += 5000; media.time += 5; vm.runInContext('listeningLastFlush = Date.now(); listeningTick()', c); }
  assert.equal(JSON.parse(vm.runInContext('JSON.stringify(listeningPending.days)', c))['2026-12-03'].abcdefghijk[0], 2, 'played again counts again');
  vm.runInContext('listeningPending.days["2026-12-03"].abcdefghijk = [1, 30]', c);
  const data = {songs: {abcdefghijk: {t: '星の歌', a: '歌手A, 歌手B'}, old0000000a: {t: '古い曲', a: '歌手C'}},
    days: {'2026-12-01': {abcdefghijk: [2, 400]}, '2026-10-01': {old0000000a: [9, 2000]}}};
  const merged = vm.runInContext(`mergeListening(${JSON.stringify(data)}, listeningPending)`, c);
  const week = JSON.parse(JSON.stringify(vm.runInContext('listeningSummary', c)(merged, 'week', new Date(now))));
  assert.equal(week.songs.length, 1); assert.equal(week.songs[0].plays, 3); assert.equal(week.seconds, 430);
  assert.deepEqual(week.artists.map(a => a.name), ['歌手A'], 'first artist of the credit');
  const all = JSON.parse(JSON.stringify(vm.runInContext('listeningSummary', c)(merged, 'all', new Date(now))));
  assert.equal(all.songs[0].videoId, 'old0000000a', 'most plays first');
  // The small numbers: plays, days with music; older two-number entries count as no lyrics.
  assert.equal(week.plays, 3); assert.equal(week.lyricPlays, 0); assert.equal(week.activeDays, 2);
  assert.equal(all.plays, 12); assert.equal(all.activeDays, 3);
});

test('listening history: a play with the lyrics on screen is counted as one', () => {
  let now = Date.parse('2026-12-04T12:00:00');
  const media = {paused: false, ended: false, time: 1};
  const STATE = {enabled: true, hasLyricsResult: true, lines: [{text: 'a'}], displayedVideoId: 'abcdefghijk'};
  const c = vm.createContext({
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } },
    STATE, getVideoElement: () => media, getAuthoritativeVideoId: () => 'abcdefghijk', getAuthoritativeDuration: () => 200,
    getAuthoritativePlaybackTime: () => media.time, getTrackInfo: () => ({videoId: 'abcdefghijk', title: '星', artist: 'A'}),
    chrome: {storage: {local: {get() {}, set() {}}}, runtime: {}}, setInterval: () => 1, clearInterval() {}, addEventListener() {}, document: {addEventListener() {}},
    Object, Math, String, Number, Map, Promise, JSON,
  });
  vm.runInContext(read('src/content/listening-history.js'), c);
  vm.runInContext('listeningLastFlush = Date.now(); listeningTick()', c);
  for (let i = 0; i < 10; i++) { now += 5000; media.time += 5; vm.runInContext('listeningLastFlush = Date.now(); listeningTick()', c); }
  const entry = JSON.parse(vm.runInContext('JSON.stringify(listeningPending.days)', c))['2026-12-04'].abcdefghijk;
  assert.deepEqual(entry.slice(0, 1).concat(entry.slice(2)), [1, 1], 'one play, one with lyrics (not once per tick)');
  // Merging adds the third number and keeps older entries working.
  const merged = JSON.parse(JSON.stringify(vm.runInContext(`mergeListening({days: {'2026-12-04': {abcdefghijk: [2, 100]}}}, listeningPending)`, c)));
  assert.deepEqual(merged.days['2026-12-04'].abcdefghijk.filter((_, i) => i !== 1), [3, 1]);
});
