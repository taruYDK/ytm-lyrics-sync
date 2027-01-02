// 前へ／次へ の長押し（早送り・巻き戻し）と、前の曲の小さなカード
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

function bench({time = 60, duration = 200} = {}) {
  let now = 0;
  let id = 0;
  const timers = new Map();
  const later = (run, ms, every) => (timers.set(++id, {run, at: now + ms, every}), id);
  const listeners = [];
  const el = {
    isConnected: true,
    closest: () => null,
    addEventListener: (type, run) => listeners.push({type, run}),
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({left: 0, width: 40, bottom: 40})
  };
  const sought = [];
  const tips = [];
  const c = vm.createContext({
    performance: {now: () => now},
    setTimeout: (run, ms) => later(run, ms),
    setInterval: (run, ms) => later(run, ms, ms),
    clearTimeout: key => timers.delete(key),
    clearInterval: key => timers.delete(key),
    addEventListener: () => {},
    removeEventListener: () => {},
    lastSnapshot: {videoId: 'a'},
    video: {seeking: false},
    playbackPosition: () => ({time, duration}),
    seekPlayback: to => sought.push(to),
    showTip: text => tips.push(text),
    hideTip: () => tips.push(null),
    tipAbove: () => null,
    formatTime: String
  });
  vm.runInContext(read('apple-shell/hold-scan.js'), c);
  const fire = (type, more = {}) => {
    const event = {button: 0, pointerId: 1, detail: 1, stopped: false, preventDefault() {}, ...more};
    event.stopImmediatePropagation = () => (event.stopped = true);
    for (const item of listeners) if (item.type === type) item.run(event);
    return event;
  };
  const wait = ms => {
    const until = now + ms;
    for (;;) {
      const [key, next] = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0] || [];
      if (!next) break;
      now = next.at;
      if (next.every) next.at += next.every;
      else timers.delete(key);
      next.run();
    }
    now = until;
  };
  return {c, el, sought, tips, fire, wait, timers};
}

test('a short press changes the song; a hold runs through it and its click does not', () => {
  const b = bench();
  b.c.bindHoldScan(b.el, 1);
  b.fire('pointerdown');
  b.wait(200);
  b.fire('pointerup');
  assert.equal(b.fire('click').stopped, false);
  b.wait(2000);
  assert.deepEqual(b.sought, []);

  b.fire('pointerdown');
  b.wait(450 + 500);
  assert.deepEqual(b.sought, [62.5, 65, 67.5]);
  b.fire('pointerup');
  assert.equal(b.tips.at(-1), null, 'the time goes');
  assert.equal(b.fire('click').stopped, true);
  assert.equal(b.fire('click').stopped, false, 'only that one click (the next may be a key)');
  b.wait(2000);
  assert.equal(b.sought.length, 3, 'nothing more once let go');
  assert.equal(b.timers.size, 0);
});

test('a hold broken off without a click (touch): the next key press works', () => {
  const b = bench();
  b.c.bindHoldScan(b.el, 1);
  b.fire('pointerdown');
  b.wait(900);
  b.fire('pointercancel');
  assert.equal(b.timers.size, 0);
  assert.equal(b.fire('click', {detail: 0}).stopped, false);
});

test('it stops at the two ends of the song, and when the song changes', () => {
  const end = bench({time: 190});
  end.c.bindHoldScan(end.el, 1);
  end.fire('pointerdown');
  end.wait(5000);
  assert.equal(end.sought.at(-1), 198, 'not over the end into the next song');
  const count = end.sought.length;
  end.wait(1000);
  assert.equal(end.sought.length, count, 'the end is not asked for again and again');
  end.c.lastSnapshot.videoId = 'b';
  end.wait(300);
  assert.equal(end.timers.size, 0);
  assert.equal(end.sought.length, count);

  const back = bench({time: 6});
  back.c.bindHoldScan(back.el, -1);
  back.fire('pointerdown');
  back.wait(3000);
  assert.equal(back.sought.at(-1), 0);
});

test('a player still busy is not asked again; the place it was let go at is', () => {
  const b = bench();
  b.c.bindHoldScan(b.el, 1);
  b.fire('pointerdown');
  b.c.video.seeking = true;
  b.wait(450 + 500);
  assert.deepEqual(b.sought, []);
  b.fire('pointerup');
  assert.deepEqual(b.sought, [67.5]);
});

test('no length (live): the press stays a press', () => {
  const b = bench({duration: NaN});
  b.c.bindHoldScan(b.el, 1);
  b.fire('pointerdown');
  b.wait(2000);
  b.fire('pointerup');
  assert.equal(b.fire('click').stopped, false);
});

test('前の曲 card: the song before, and whether one press is enough', () => {
  const js = read('apple-shell/now-playing.js');
  const part = js.slice(js.indexOf('function besideInQueue'), js.indexOf('function showPeek'));
  const song = (title, selected) => ({
    closest: () => null,
    hasAttribute: () => selected,
    querySelector: selector =>
      ({
        '.song-title': {textContent: title},
        '.byline': {textContent: '歌手 • 名盤'},
        img: {src: 'https://i/' + title}
      })[selector]
  });
  let time = 3;
  let items = [song('一', false), song('二', true), song('三', false)];
  let repeat = 'off';
  const c = vm.createContext({
    document: {querySelector: () => null, querySelectorAll: () => items},
    hideTip() {},
    clearTimeout() {},
    repeatMode: () => repeat,
    playbackPosition: () => ({time})
  });
  vm.runInContext(`let peekEl = null, peekTimer = 0;${part};globalThis.label = peekLabel;`, c);
  assert.equal(c.besideInQueue(-1).title, '一');
  assert.equal(c.besideInQueue(1).title, '三');
  assert.equal(c.label(-1), '前の曲');
  time = 20;
  assert.equal(c.label(-1), '2回押すと前の曲');
  assert.equal(c.label(1), '次に再生');
  items = [song('一', true), song('二', false)];
  assert.equal(c.besideInQueue(-1), null, 'nothing before the first');
  items = [song('一', false), song('二', true)];
  repeat = 'all';
  assert.equal(c.besideInQueue(1).title, '一');
  assert.equal(c.besideInQueue(-1).title, '一');
});

test('the fullscreen buttons are held the same way', () => {
  const js = read('content/fullscreen-now.js');
  assert.match(js, /bindHoldScan\?\.\(button, direction\);/);
  assert.match(js, /addSkip\('prev', '前へ', -1\);[\s\S]*addSkip\('next', '次へ', 1\);/);
});
