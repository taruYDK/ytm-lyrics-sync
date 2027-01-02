import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource} from './sources.mjs';
const source = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');

function segment({motion = true, refuse = false, lensOn = false, opts} = {}) {
  const listeners = {};
  const timers = [];
  const frames = [];
  let now = 0;
  const clicks = [];
  const classSet = () => {
    const s = new Set();
    return {add: c => s.add(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)), contains: c => s.has(c)};
  };
  const buttons = ['小', '中', '大'].map((label, i) => {
    const b = {
      label,
      offsetLeft: 3 + i * 60,
      offsetWidth: 60,
      disabled: false,
      attrs: {'aria-pressed': String(i === 1)},
      classList: classSet(),
      getAttribute: k => b.attrs[k],
      closest: () => b,
      click() {
        clicks.push(label);
        if (refuse) return;
        for (const x of buttons) x.attrs['aria-pressed'] = String(x === b);
      }
    };
    return b;
  });
  const group = {
    dataset: {},
    classList: classSet(),
    children: [],
    prepend(el) {
      this.thumb = el;
    },
    querySelectorAll: () => buttons,
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    setPointerCapture(id) {
      this.captured = id;
    },
    offsetWidth: 186,
    closest: selector => (selector === 'ytmusic-app-layout' ? layout : menu),
    offsetHeight: 38,
    getBoundingClientRect: () => ({left: 0, top: 0})
  };
  // YouTube Music's own frame: says whether the playing screen is open.
  const layout = {attrs: new Set(['player-page-open']), hasAttribute: name => layout.attrs.has(name)};
  const menu = {open: true, addEventListener: (type, fn) => (menu[type] = fn)};
  const windowListeners = {};
  const lenses = [];
  const window = {
    addEventListener: (type, fn) => {
      (windowListeners[type] ||= new Set()).add(fn);
    },
    removeEventListener: (type, fn) => {
      windowListeners[type]?.delete(fn);
    }
  };
  const c = vm.createContext({
    window,
    document: {
      createElement: () => {
        const el = {
          style: {
            setProperty(k, v) {
              this[k] = v;
            }
          },
          hidden: false,
          isConnected: true,
          setAttribute() {},
          classList: {
            add(c) {
              el.out = c;
            }
          },
          remove() {
            el.isConnected = false;
            el.removed = true;
          }
        };
        return el;
      },
      documentElement: {
        classList: {contains: c => lensOn && c === 'ytmls-lg-lens'},
        append(el) {
          lenses.push(el);
        }
      }
    },
    MutationObserver: class {
      constructor(fn) {
        this.fn = fn;
      }
      observe(target) {
        target.changed = () => this.fn([{target}]);
      }
      disconnect() {
        layout.changed = null;
      }
    },
    ResizeObserver: class {
      constructor(fn) {
        group.resized = fn;
      }
      observe() {}
    },
    playerFeedbackEnabled: () => motion,
    setTimeout: fn => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: id => {
      timers[id - 1] = null;
    },
    requestAnimationFrame: fn => {
      frames.push(fn);
      return frames.length;
    },
    cancelAnimationFrame() {
      frames.length = 0;
    }
  });
  vm.runInContext(source, c);
  const api = c.attachGlassSegment(group, opts);
  const settle = (ms = 16) => {
    for (let i = 0; i < 400 && frames.length; i++) {
      now += ms;
      frames.shift()(now);
    }
  };
  // Moves, releases and cancels reach the window during a drag (as in the page, in the capture phase).
  const fire = (type, extra = {}) => {
    const e = {
      type,
      pointerId: 1,
      button: 0,
      target: extra.target || buttons[1],
      isTrusted: true,
      preventDefault() {
        e.prevented = true;
      },
      stopPropagation() {
        e.stopped = true;
      },
      ...extra
    };
    if (['pointermove', 'pointerup', 'pointercancel'].includes(type)) {
      for (const fn of [...(windowListeners[type] || [])]) fn(e);
    } else {
      listeners[type]?.(e);
    }
    return e;
  };
  const step = () => {
    if (frames.length) {
      now += 16;
      frames.shift()(now);
    }
  };
  const step32 = () => {
    if (frames.length) {
      now += 32;
      frames.shift()(now);
    }
  };
  return {
    api,
    context: c,
    lenses,
    group,
    buttons,
    clicks,
    layout,
    timers,
    settle,
    step,
    step32,
    fire,
    translate: () => Number(/translateX\(([-\d.]+)px\)/.exec(api.thumb.style.transform)[1])
  };
}

test('the playing screen closing under a press lets the bead go and picks nothing', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93});
  h.fire('pointermove', {clientX: 160});
  h.layout.changed();
  assert.equal(h.group.dataset.dragging, 'true', 'still open: goes on');
  h.layout.attrs.clear();
  h.layout.changed();
  assert.equal(h.group.dataset.dragging, undefined);
  assert.deepEqual(h.clicks, []);
  assert.equal(h.layout.changed, null, 'not watched any more');
});

test('glass bead starts on the chosen size', () => {
  const h = segment();
  assert.equal(h.translate(), 63);
  assert.equal(h.api.thumb.style.width, '60px');
  assert.ok(h.group.classList.contains('ytmls-glass-segment'));
});

test('pressing lifts the bead at once; sliding moves it centered under the pointer and release picks the size there', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93});
  assert.equal(h.group.captured, 1, 'the pointer is captured right away');
  assert.equal(h.group.dataset.dragging, 'true', 'pressing lifts it at once, before any move (like iOS)');
  assert.equal(h.timers.filter(Boolean).length, 0, 'no hold timer');
  h.fire('pointermove', {clientX: 140});
  h.fire('pointermove', {clientX: 160});
  h.settle();
  assert.ok(h.translate() > 100, 'follows the pointer');
  assert.ok(h.buttons[2].classList.contains('ytmls-seg-under'), 'the label under the bead is lifted');
  h.fire('pointerup', {clientX: 160});
  assert.deepEqual(h.clicks, ['大']);
  assert.equal(h.group.dataset.dragging, undefined);
  assert.ok(h.fire('click', {target: h.group}).stopped, 'the native click after a drag is swallowed');
  h.settle();
  assert.equal(h.translate(), 123);
});

test('a tap picks the size it was released on; holding still and letting go changes nothing else', () => {
  const tap = segment();
  tap.fire('pointerdown', {clientX: 33, target: tap.buttons[0]});
  tap.fire('pointerup', {clientX: 33, target: tap.group});
  assert.deepEqual(tap.clicks, ['小'], 'chosen by the tap itself (the captured pointer would not click)');
  assert.ok(tap.fire('click', {target: tap.group}).stopped, 'no second, native click');
  tap.settle();
  assert.equal(tap.translate(), 3, 'the bead slides to the tapped size');

  const still = segment();
  still.fire('pointerdown', {clientX: 93});
  still.fire('pointerup', {clientX: 93});
  assert.deepEqual(still.clicks, [], 'a tap on the chosen size keeps it');

  // The browser taking the drag over (selection, native drag, touch scroll) still picks the size
  // the bead was slid to, instead of sending it back.
  const cancelled = segment();
  cancelled.fire('pointerdown', {clientX: 93});
  cancelled.fire('pointermove', {clientX: 120});
  cancelled.fire('pointermove', {clientX: 150});
  cancelled.fire('pointercancel');
  assert.deepEqual(cancelled.clicks, ['大'], 'slid from Medium to Large, then cancelled: Large');
  assert.match(vm.runInContext('glassLensReport.lastEnd', cancelled.context), /^pointercancel 93->150$/);
  const unmoved = segment();
  unmoved.fire('pointerdown', {clientX: 93});
  unmoved.fire('pointercancel');
  assert.deepEqual(unmoved.clicks, [], 'cancelled without sliding: nothing changes');
});

test('pulled past an end, the bead stays inside the track and squashes against the wall', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93});
  h.fire('pointermove', {clientX: 300}); // far past the right end (last slot starts at 123)
  h.settle();
  assert.equal(h.translate(), 123, 'does not leave the track');
  assert.ok(h.api.state.sq > 0.1, 'squashed against the wall');
  assert.equal(h.api.thumb.style.transformOrigin, 'right center', 'pressed to the right wall');
  const [sx, sy] = /scale\(([\d.]+), ([\d.]+)\)/.exec(h.api.thumb.style.transform).slice(1).map(Number);
  assert.ok(sx < 1 && sy > 1 && sy <= 1.1, `narrower and a little taller (${sx}, ${sy})`);
  h.fire('pointerup', {clientX: 300});
  assert.deepEqual(h.clicks, ['大']);
  h.settle();
  assert.equal(h.translate(), 123);
  assert.equal(h.api.state.sq, 0, 'and un-squashes');
  // The left wall works the same way.
  h.fire('pointerdown', {clientX: 153});
  h.fire('pointermove', {clientX: -200});
  h.settle();
  assert.equal(h.translate(), 3);
  assert.equal(h.api.thumb.style.transformOrigin, 'left center');
  h.fire('pointerup', {clientX: -200});
  assert.deepEqual(h.clicks, ['大', '小']);
});

test('a fast move into an end bounces off the wall inside the track', () => {
  const h = segment();
  const xs = [];
  const squash = [];
  h.fire('pointerdown', {clientX: 93, target: h.buttons[1]});
  h.fire('pointerup', {clientX: 93, target: h.buttons[1]});
  h.buttons[2].click();
  h.api.sync(); // e.g. a tap on Large: the bead flies right
  for (let i = 0; i < 160; i++) {
    h.step();
    xs.push(h.translate());
    squash.push(h.api.state.sq);
  }
  assert.ok(Math.max(...xs) <= 123, 'never past the wall');
  assert.ok(Math.max(...squash) > 0.02, 'squashes on impact');
  // The bounce can happen between two frames, so look for: close to the wall, then back off it.
  const hit = xs.findIndex(x => x >= 121.5);
  assert.ok(hit >= 0 && xs.slice(hit).some(x => x < xs[hit] - 1), 'rebounds from the wall');
  assert.equal(xs.at(-1), 123);
});

test('settling into an end bounces back from the wall (springy)', () => {
  const h = segment();
  const positions = [];
  h.fire('pointerdown', {clientX: 33, target: h.buttons[0]});
  h.fire('pointerup', {clientX: 33, target: h.buttons[0]});
  h.fire('click', {target: h.buttons[0]});
  // Step the animation and record where the bead goes.
  for (let i = 0; i < 120; i++) {
    h.step();
    positions.push(h.translate());
  }
  assert.ok(Math.min(...positions) >= 3, 'stays inside the track');
  const hit = positions.findIndex(x => x <= 4.5);
  assert.ok(hit >= 0 && positions.slice(hit).some(x => x > positions[hit] + 1), 'bounces off the left wall');
  assert.equal(positions.at(-1), 3, 'and comes to rest on it');
});

test('settling between the walls overshoots a little before resting', () => {
  const h = segment();
  h.buttons[0].attrs['aria-pressed'] = 'true';
  h.buttons[1].attrs['aria-pressed'] = 'false';
  h.api.sync(false);
  h.buttons[1].click();
  h.fire('click', {target: h.buttons[1]});
  const xs = [];
  for (let i = 0; i < 160; i++) {
    h.step();
    xs.push(h.translate());
  }
  assert.ok(Math.max(...xs) > 63 + 1, 'passes Medium once');
  assert.equal(xs.at(-1), 63);
});

test('the bead goes under the finger: release picks the size under the pointer, wherever the bead was grabbed', () => {
  const h = segment();
  // Grab Medium near its left edge and slide so the finger is over Large.
  h.fire('pointerdown', {clientX: 66});
  h.fire('pointermove', {clientX: 150});
  h.settle();
  assert.ok(Math.abs(h.translate() + 30 - 150) < 2, 'centered under the pointer');
  h.fire('pointerup', {clientX: 150});
  assert.deepEqual(h.clicks, ['大']);
});

test('choices of different widths: a press picks the one it is on, also at its very ends', () => {
  // 次のコンテンツ, 歌詞, 関連コンテンツ: near the wide ones' ends the middle of the narrow 歌詞 is closer.
  const widths = [136, 70, 136];
  for (const [from, to] of [
    [1, 0],
    [0, 1],
    [1, 2],
    [2, 1],
    [0, 2]
  ]) {
    for (const share of [0.02, 0.3, 0.5, 0.7, 0.98]) {
      const t = segment();
      t.buttons.forEach((b, i) => {
        b.offsetLeft = 3 + widths.slice(0, i).reduce((sum, w) => sum + w, 0);
        b.offsetWidth = widths[i];
        b.attrs['aria-pressed'] = String(i === from);
      });
      const chosen = t.buttons[to];
      const clientX = chosen.offsetLeft + chosen.offsetWidth * share;
      t.fire('pointerdown', {clientX, target: chosen});
      t.step();
      t.fire('pointerup', {clientX, target: chosen});
      t.settle();
      assert.deepEqual(t.clicks, [chosen.label], `${from} → ${to} at ${share}`);
      assert.equal(t.translate(), chosen.offsetLeft);
    }
  }
});

test('holding still on slow frames: the bead stays under the finger (no drift or shake)', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93});
  const positions = [];
  for (let i = 0; i < 40; i++) {
    h.step32();
    positions.push(h.translate());
  }
  for (const x of positions.slice(5)) assert.ok(Math.abs(x - 63) < 1, `stays at 63 (${x})`);
});

test('診断情報 reports what the last drag did with the drop', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93, pointerType: 'mouse'});
  const report = vm.runInContext('glassLensReport.lastDrag', h.context);
  assert.match(report, /^mouse: no drop \(not allowed here\)$/, report);
  const panel = featureSource('lyrics-panel');
  assert.match(
    panel,
    /`Glass lens: \$\{typeof glassLensDiagnostics === "function" \? glassLensDiagnostics\(\) : "n\/a"\}`/
  );
});

test('at a wall the drop squashes against the wall like the bead, and the bead steps aside', () => {
  const source = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /if \(side === 'left'\) left = rect\.left \+ state\.x;\s*else if \(side === 'right'\) left = rect\.left \+ state\.x \+ state\.w - width;/
  );
  assert.match(source, /placeLens\(sx, sy, side\);/);
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(css, /\[data-lens="true"\] > \.ytmls-seg-thumb \{ opacity: 0;/);
});

test('while dragging the bead stays right behind a moving finger and never overshoots it', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 33, target: h.buttons[0]});
  const lags = [];
  let x = 33;
  for (let i = 0; i < 12; i++) {
    x += 8;
    h.fire('pointermove', {clientX: x});
    h.step();
    lags.push(x - 30 - h.translate());
  }
  // 8px per 16ms frame is 500px/s: the bead trails by only a few pixels and never runs ahead.
  for (const lag of lags.slice(4)) assert.ok(lag >= 0 && lag < 14, `lag ${lag.toFixed(1)}px`);
  // Stop: it settles under the finger without passing it.
  const after = [];
  for (let i = 0; i < 30; i++) {
    h.step();
    after.push(h.translate());
  }
  assert.ok(Math.max(...after) <= x - 30 + 0.5, 'no overshoot past the finger');
});

test('a choice that is not taken (the song is still loading) sends the bead back to the size in use', () => {
  const h = segment({refuse: true});
  h.fire('pointerdown', {clientX: 93});
  h.fire('pointermove', {clientX: 150});
  h.fire('pointerup', {clientX: 150});
  assert.deepEqual(h.clicks, ['大'], 'it was tried');
  h.settle();
  assert.equal(h.translate(), 63, 'back on Medium, which is still the size in use');
});

test('the drag keeps following when the page takes the pointer capture, and ends where it is released', () => {
  const h = segment();
  h.fire('pointerdown', {clientX: 93});
  h.fire('lostpointercapture');
  assert.equal(h.group.dataset.dragging, 'true', 'losing the capture does not end the drag');
  h.fire('pointermove', {clientX: 150});
  h.fire('pointerup', {clientX: 150});
  assert.deepEqual(h.clicks, ['大']);
  assert.match(vm.runInContext('glassLensReport.lastEnd', h.context), /^pointerup 93->150$/);
});

test('release: the drop glides to the chosen size, shrinks into the bead with a short squash, then swaps', () => {
  const h = segment({lensOn: true});
  h.fire('pointerdown', {clientX: 93});
  for (let i = 0; i < 30; i++) h.step();
  const drop = h.lenses[0];
  assert.ok(drop, 'pressing lifts a drop');
  const lifted = parseFloat(drop.style.height);
  assert.ok(lifted > 32 * 1.25, `lifted taller than the bead (${lifted})`);
  h.fire('pointermove', {clientX: 140});
  h.fire('pointerup', {clientX: 140});
  assert.ok(!drop.out, 'not dropped on release');
  const heights = [];
  const lefts = [];
  for (let i = 0; i < 120 && !drop.out; i++) {
    h.step();
    heights.push(parseFloat(drop.style.height));
    lefts.push(parseFloat(drop.style.translate));
  }
  assert.ok(Math.min(...heights) < 32 - 1, `squashes a little as it lands (${Math.min(...heights).toFixed(1)})`);
  assert.ok(Math.abs(lefts.at(-1) - 123) < 1, `lands on Large (${lefts.at(-1)})`);
  assert.ok(Math.abs(heights.at(-1) - 32) < 0.5, 'ends exactly the size of the bead');
  assert.equal(drop.out, 'ytmls-seg-lens-out', 'then cross-fades into the bead');
  assert.equal(h.group.dataset.lens, undefined);
});

test('options let the bead run on other controls (YouTube Music tabs): own choices, activation and late selection', () => {
  const activated = [];
  const h = segment({
    refuse: true,
    opts: {
      isDisabled: b => b.label === '小',
      activate: b => activated.push(b.label),
      settleMs: 300,
      enabled: () => true
    }
  });
  h.settle();
  // While a press is handled, the page's own mouse handling does not see it (it would pick a tab too).
  h.fire('pointerdown', {clientX: 93});
  assert.ok(h.fire('mousedown').stopped, 'the page does not also act on the press');
  h.fire('pointermove', {clientX: 160});
  h.fire('pointerup', {clientX: 160});
  assert.deepEqual(activated, ['大'], 'activate picks it, not a click');
  assert.deepEqual(h.clicks, []);
  h.settle();
  assert.equal(h.translate(), 123, 'waits for a page that selects later instead of jumping back at once');
  for (const fn of h.timers.splice(0)) fn?.();
  h.settle();
  assert.equal(h.translate(), 63, 'not taken after the wait: back to the choice in use');
  // A disabled choice is never activated.
  h.fire('pointerdown', {clientX: 33, target: h.buttons[0]});
  h.fire('pointerup', {clientX: 33, target: h.group});
  assert.deepEqual(activated, ['大']);
  for (const fn of h.timers.splice(0)) fn?.();
  assert.equal(h.fire('mousedown').stopped, undefined, 'outside a press the page handles the mouse as usual');
});

test('switched off (theme off), a press does nothing', () => {
  const h = segment({opts: {enabled: () => false}});
  h.fire('pointerdown', {clientX: 160});
  assert.equal(h.group.dataset.dragging, undefined);
  assert.equal(h.group.captured, undefined);
});

test('曲 / 動画 switch gets the same glass segmented control (selection from playback-mode)', () => {
  const src = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(src, /function ensureYtmAvToggleGlass\(\)/);
  assert.match(src, /mode\.startsWith\('ATV'\)/);
  assert.match(src, /observe\(toggle, \{attributes: true, attributeFilter: \['playback-mode', 'toggle-disabled'\]\}\)/);
  assert.match(
    fs.readFileSync(new URL('../src/content/main.js', import.meta.url), 'utf8'),
    /tickPart\("ensureYtmAvToggleGlass", ensureYtmAvToggleGlass\)/
  );
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(css, /ytmusic-av-toggle\.ytmls-av-glass \.ytmls-av-segment \{/);
  assert.match(css, /\.ytmls-av-segment > \.ytmls-seg-thumb \{/);
});

test("YouTube Music's tabs and 曲/動画 switch take presses only while the Now Playing page is open and visible", () => {
  const src = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(src, /if \(event\.button !== 0 \|\| !enabled\(\) \|\| !canPress\(\) \|\|/);
  assert.match(
    src,
    /if \(!\(layout \? layout\.pressable : canPress\(\)\)\) \{ hideLens\(\); return; \}/,
    'checked once per glide (measure), not every frame'
  );
  assert.match(src, /pressable: canPress\(\)/);
  assert.equal((src.match(/canPress: \(\) => ytmPlayerControlShown\(group\)/g) || []).length, 2);
  assert.match(src, /checkVisibility\(\{opacityProperty: true, visibilityProperty: true\}\)/);
});

test("songs without YouTube Music lyrics: the tabs' bead moves to 歌詞 while the extension's lyrics are open", () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  const seg = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  const tab = fs.readFileSync(new URL('../src/content/external-tab.js', import.meta.url), 'utf8');
  assert.match(tab, /classList\.add\('ytmls-external-lyrics-open'\)/);
  assert.match(
    seg,
    /if \(ytmExternalLyricsOpen\(\) && tab\.parentElement\?\.querySelector\(':scope > \.ytmls-external-native-label'\)\) return ytmExternalLyricsTab\(tab\);/
  );
  assert.match(seg, /if \(ytmExternalLyricsTab\(tab\)\) return false;/, 'that tab can be chosen with the bead');
  assert.match(
    css,
    /html\.music-glass #ytmls-external-tab, html\.music-glass #ytmls-external-tab\[aria-expanded="true"\] \{ border-bottom: 0 !important; background: transparent !important;/,
    'no second pill: the bead shows it'
  );
});

test('player tabs: only the glass bead shows the choice (no glass on a tab still marked from before)', () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  const seg = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(
    css,
    /tp-yt-paper-tab:is\(\[aria-selected="true"\], \.iron-selected\) \{ background: transparent !important; box-shadow: none !important; \}/
  );
  assert.doesNotMatch(
    css,
    /tp-yt-paper-tab:is\(\[aria-selected="true"\], \.iron-selected\) \{\s*color: #fff !important;\s*background: rgb\(255 255 255 \/ \.14\)/
  );
  assert.match(
    seg,
    /tp-yt-paper-tab\[aria-selected="true"\]'\)\) return tab\.getAttribute\('aria-selected'\) === 'true';/,
    'aria-selected decides over a left-behind iron-selected'
  );
  assert.match(
    seg,
    /if \(!state\.dragging\) \{ state\.lift = state\.liftTarget = 0; state\.vlift = 0; hideLens\(\); \}/,
    'an instant move puts the drop away'
  );
});

test('「曲／動画」ボタン hidden: a song on its video goes to the song side, once; a video-only one is left', () => {
  const src = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  const cut = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
  const run = ({show = false, enabled = true, mode = 'OMV_PREFERRED', off = false, follows = false} = {}) => {
    let clicks = 0;
    const toggle = {
      getAttribute: () => mode,
      hasAttribute: name => off && name === 'toggle-disabled',
      querySelector: q => (q === '.song-button' ? song : video)
    };
    const button = name => ({
      closest: () => toggle,
      classList: {contains: c => c === name},
      hasAttribute: () => false,
      getAttribute: () => null,
      click() {
        clicks++;
        if (follows) mode = 'ATV_PREFERRED';
      }
    });
    const song = button('song-button');
    const video = button('video-button');
    const c = vm.createContext({
      STATE: {enabled, showAvToggle: show},
      ytmPart: () => ({querySelector: () => toggle}),
      getAuthoritativeVideoId: () => 'one'
    });
    vm.runInContext(cut('function ytmAvSelected', 'function ensureYtmAvToggleGlass'), c);
    for (let i = 0; i < 3; i++) c.keepSongSide();
    return clicks;
  };
  assert.equal(run({follows: true}), 1);
  assert.equal(run(), 1, 'not pressed again and again when nothing follows');
  assert.equal(run({mode: 'ATV_PREFERRED'}), 0);
  assert.equal(run({off: true}), 0, 'only a video: kept');
  assert.equal(run({show: true}), 0);
  assert.equal(run({enabled: false}), 0);
});

test('gone while it is pressed (the menu or the fullscreen lyrics closed): the drop goes, the release chooses nothing', () => {
  const gone = {
    hidden: h => {
      h.group.offsetWidth = 0;
      h.group.resized();
    },
    closed: h => h.leave.abort(),
    menu: h => {
      const menu = h.group.closest();
      menu.open = false;
      menu.toggle();
    }
  };
  for (const [name, go] of Object.entries(gone)) {
    const leave = new AbortController();
    const h = segment({lensOn: true, opts: {signal: leave.signal}});
    h.leave = leave;
    h.fire('pointerdown', {clientX: 93});
    h.step();
    assert.equal(h.lenses.length, 1, name);
    go(h);
    assert.equal(h.lenses[0].out, 'ytmls-seg-lens-out', name);
    assert.equal(h.group.dataset.dragging, undefined, name);
    h.fire('pointermove', {clientX: 160});
    h.fire('pointerup', {clientX: 160});
    h.settle();
    assert.deepEqual(h.clicks, [], name);
    assert.equal(h.lenses.length, 1, name);
    // Back again: it can be pressed as before.
    h.group.offsetWidth = 186;
    h.group.resized();
    h.fire('pointerdown', {clientX: 93});
    h.fire('pointermove', {clientX: 160});
    h.fire('pointerup', {clientX: 160});
    assert.deepEqual(h.clicks, ['大'], name);
  }
});
