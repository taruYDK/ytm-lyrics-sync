import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const code = fs.readFileSync(new URL('../extension/page/volume-memory.js', import.meta.url), 'utf8');

function store(init = {}) {
  const m = new Map(Object.entries(init));
  return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m};
}
function harness({own, ytm} = {}) {
  let now = 0;
  const timers = [];
  const sent = [];
  const listeners = [];
  const senders = [];
  const events = {};
  const local = store({
    ...(own ? {ytmlsVolumeMemoryV1: JSON.stringify(own)} : {}),
    ...(ytm
      ? {'yt-player-volume': JSON.stringify({data: JSON.stringify(ytm), expiration: 1, creation: 1, extra: 'keep'})}
      : {})
  });
  const session = store();
  const bridge = {
    listen: fn => listeners.push(fn),
    onSend: fn => senders.push(fn),
    send(m) {
      sent.push(m);
      senders.forEach(fn => fn(m));
    }
  };
  const ctx = vm.createContext({
    localStorage: local,
    sessionStorage: session,
    JSON,
    Math,
    Number,
    Date,
    Element: class {},
    performance: {now: () => now},
    setTimeout: (fn, ms) => {
      timers.push({fn, at: now + ms});
      return timers.length;
    },
    clearTimeout: id => {
      if (timers[id - 1]) timers[id - 1].fn = null;
    },
    addEventListener: (t, fn) => {
      events[t] = fn;
    },
    document: {hidden: false, addEventListener() {}}
  });
  ctx.globalThis = ctx;
  ctx.ytmlsBridge = bridge;
  vm.runInContext(code, ctx);
  const tick = ms => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter(t => t.fn && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      const fn = next.fn;
      next.fn = null;
      fn();
    }
    now = end;
  };
  const snap = (volume, muted = false, playerState = 1) =>
    listeners.forEach(fn => fn({type: 'snapshot', payload: {volume, muted, playerState}}));
  const own_ = () => JSON.parse(local.getItem('ytmlsVolumeMemoryV1') || 'null');
  return {ctx, local, session, sent, snap, tick, own: own_, line: () => ctx.ytmlsVolumeMemory.debugLine(), bridge};
}

test("volume memory: written into YouTube Music's own saved volume before it starts", () => {
  const h = harness({own: {volume: 6, muted: false}, ytm: {volume: 16, muted: false}});
  const entry = JSON.parse(h.local.getItem('yt-player-volume'));
  assert.deepEqual(JSON.parse(entry.data), {volume: 6, muted: false});
  assert.equal(entry.extra, 'keep', 'its other fields stay');
  assert(entry.expiration > Date.now() + 29 * 24 * 3600 * 1000);
  assert.deepEqual(JSON.parse(JSON.parse(h.session.getItem('yt-player-volume')).data), {volume: 6, muted: false});
  assert.match(h.line(), /remembered=6 ytmBefore=16 primed=true/);
});

test('volume memory: already right at start, nothing is set; later changes are remembered', () => {
  const h = harness({own: {volume: 6, muted: false}});
  h.snap(6, false, -1);
  h.tick(100);
  h.snap(6);
  h.tick(700);
  h.snap(6);
  h.tick(5000);
  h.snap(6);
  assert.equal(h.sent.length, 0);
  assert.match(h.line(), /phase=live\(already right\)/);
  h.snap(20);
  h.tick(300);
  assert.equal(h.own().volume, 6, 'waits for the change to settle');
  h.tick(300);
  assert.equal(h.own().volume, 20);
});

test('volume memory: YouTube Music applies its own volume after start, it is put back (twice at most)', () => {
  const h = harness({own: {volume: 6, muted: false}});
  h.snap(16);
  h.tick(700);
  h.snap(16);
  assert.deepEqual(JSON.parse(JSON.stringify(h.sent.at(-1))), {
    type: 'set-volume',
    payload: {volume: 6},
    fromVolumeMemory: true
  });
  h.tick(300);
  h.snap(6);
  h.tick(1500);
  h.snap(16); // YouTube Music again
  assert.equal(h.sent.length, 2);
  h.tick(1100);
  h.snap(16);
  h.tick(1100);
  h.snap(16);
  assert.equal(h.sent.length, 2, 'no third time');
  h.tick(5000);
  h.snap(16);
  assert.match(h.line(), /phase=live\(watch over\)/);
  assert.equal(h.own().volume, 6, "not overwritten by YouTube Music's start volume during the check");
});

test('volume memory: the person changing the volume ends the check and their value is kept', () => {
  const h = harness({own: {volume: 6, muted: false}});
  h.snap(16);
  h.tick(100);
  h.bridge.send({type: 'set-volume', payload: {volume: 40}}); // the extension's slider
  h.snap(40);
  h.tick(700);
  h.snap(40);
  assert.equal(h.sent.filter(m => m.fromVolumeMemory).length, 0);
  assert.equal(h.own().volume, 40);
});

test('volume memory: remembers from the first sight when nothing is saved yet; mute comes back too', () => {
  const h = harness();
  h.snap(33, true);
  h.tick(600);
  assert.deepEqual({volume: h.own().volume, muted: h.own().muted}, {volume: 33, muted: true});
  const g = harness({own: {volume: 30, muted: true}});
  g.snap(50, true);
  g.tick(700);
  g.snap(50, true);
  // set-volume unmutes, so mute is pressed again after it.
  assert.deepEqual(
    g.sent.map(m => m.type),
    ['set-volume', 'toggle-mute']
  );
});

test('volume memory: a change while a song plays is saved, though the player reports it many times a second', () => {
  const h = harness();
  h.snap(50);
  h.tick(600);
  for (let i = 0; i < 30; i++) {
    h.snap(20);
    h.tick(34);
  }
  assert.equal(h.own().volume, 20);
});
