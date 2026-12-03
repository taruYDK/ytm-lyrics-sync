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
  const intervals = new Map(); let id = 0;
  const c = vm.createContext({
    Date, setInterval: fn => { intervals.set(++id, fn); return id; }, clearInterval: i => intervals.delete(i), setTimeout: () => 0, clearTimeout() {},
    getVideoElement: () => media, getAuthoritativeVideoId: () => 'v', requestPlayerToggle() {},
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
