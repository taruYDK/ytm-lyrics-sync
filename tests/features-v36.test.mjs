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
