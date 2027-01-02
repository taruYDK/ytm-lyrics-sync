import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../src/content/long-songs.js', import.meta.url), 'utf8');

function page(places = {}) {
  const store = {ytmlsLongSongPlaces: places};
  const shown = [];
  const seeks = [];
  const state = {snap: null, ad: false};
  const context = vm.createContext({
    STATE: {enabled: true},
    reloadNote: null,
    skippingBackTo: '',
    runtimeAvailable: () => true,
    advertisementIsOn: () => state.ad,
    getFreshPlayerSnapshot: () => state.snap,
    fullscreenNowTime: s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
    requestPlayerSeek: (...to) => seeks.push(to),
    showLyricsPop: pop => {
      if (!shown.includes(pop)) shown.push(pop);
    },
    leaveLyricsPop: pop => (pop.gone = true),
    chrome: {
      storage: {
        local: {
          get: async () => structuredClone(store),
          set: async value => Object.assign(store, structuredClone(value))
        }
      }
    },
    document: {
      createElement: () => ({
        kids: [],
        on: {},
        setAttribute() {},
        addEventListener(type, run) {
          this.on[type] = run;
        },
        append(...kids) {
          this.kids.push(...kids);
        }
      })
    }
  });
  vm.runInContext(source, context);
  const at = async (videoId, currentTime, duration, type = 'timeupdate') => {
    state.snap = {videoId, currentTime, duration};
    context.keepLongSongPlace({type});
    for (let i = 0; i < 8; i++) await null;
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  return {at, shown, seeks, state, context, places: () => store.ytmlsLongSongPlaces};
}

test('a long song: where it was left is kept, and offered the next time it starts', async () => {
  const p = page();
  await p.at('long', 1, 1300);
  assert.equal(p.shown.length, 0, 'nothing to go on from');
  await p.at('long', 30, 1300);
  assert.deepEqual(p.places(), {}, 'not its first minute');
  await p.at('long', 750, 1300);
  await p.at('long', 753, 1300);
  assert.equal(p.places().long, 750, 'not at every moment');
  await p.at('long', 754, 1300, 'pause');
  assert.equal(p.places().long, 754);
  await p.at('short', 200, 240);
  assert.deepEqual(Object.keys(p.places()), ['long'], 'usual songs are not kept');
  await p.at('long', 0, 1300);
  assert.equal(p.shown.length, 1);
  assert.match(p.shown[0].kids[0].innerHTML, /<b>12:34<\/b> から続ける/);
  assert.match(p.shown[0].kids[0].innerHTML, /stroke-dasharray="58 100"/, 'the ring: as far as it was heard');
  p.shown[0].kids[0].on.click();
  assert.deepEqual(p.seeks, [['long', 754]]);
  assert.ok(p.shown[0].gone);
  await p.at('long', 1290, 1300);
  assert.deepEqual(p.places(), {}, 'heard to its end: forgotten');
});

test('a long song: not pressed, the offer goes by itself and the song plays on', async () => {
  const p = page({long: 700});
  await p.at('long', 1, 1300);
  await p.at('long', 2, 1300);
  assert.equal(p.shown.length, 1);
  await p.at('long', 21, 1300);
  assert.ok(p.shown[0].gone);
  assert.equal(p.places().long, 700, 'kept until another place takes over');
  assert.equal(p.seeks.length, 0);
});

test('a long song: no offer after a reload, for a song begun in its middle, in an advertisement', async () => {
  const p = page({a: 700, b: 700, c: 700});
  p.context.STATE.enabled = true;
  vm.runInContext('reloadNote = {}', p.context);
  await p.at('a', 1, 1300);
  vm.runInContext('reloadNote = null', p.context);
  await p.at('b', 400, 1300);
  p.state.ad = true;
  await p.at('c', 1, 1300);
  assert.equal(p.shown.length, 0);
});

test('a long song: no offer while it goes back to its place by itself (前へ right after 次へ)', async () => {
  const p = page({long: 700});
  p.context.skippingBackTo = 'long';
  await p.at('long', 1, 1300);
  assert.equal(p.shown.length, 0);
});

test('a long song: the offer goes when the extension is turned off', async () => {
  const p = page({long: 700});
  await p.at('long', 1, 1300);
  p.context.STATE.enabled = false;
  await p.at('long', 2, 1300);
  assert.ok(p.shown[0].gone);
});

test('a long song: only the last fifty are kept', async () => {
  const p = page(Object.fromEntries(Array.from({length: 50}, (_, i) => [`s${i}`, 100])));
  await p.at('new', 300, 1300);
  assert.equal(Object.keys(p.places()).length, 50);
  assert.equal(p.places().new, 300);
  assert.equal(p.places().s0, undefined);
});
