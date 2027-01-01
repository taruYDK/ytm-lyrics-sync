import test from 'node:test';
import assert, {countCode} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource, SETTINGS} from './sources.mjs';

const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');

function offscreen() {
  const workers = [];
  const timers = new Map();
  let nextTimer = 0;
  let listener = null;
  class Worker {
    constructor() {
      this.sent = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message) {
      this.sent.push(message);
    }
    terminate() {
      this.terminated = true;
    }
  }
  const context = {
    Worker,
    setTimeout: (fn, ms) => {
      const id = ++nextTimer;
      timers.set(id, {fn, ms});
      return id;
    },
    clearTimeout: id => timers.delete(id),
    chrome: {
      runtime: {
        id: 'ext',
        onMessage: {
          addListener: fn => {
            listener = fn;
          }
        }
      }
    }
  };
  vm.runInNewContext(read('background/readings-offscreen.js'), context);
  const replies = [];
  const ask = text => {
    const i = replies.length;
    replies.push(null);
    listener({type: 'YTMLS_READING_WORKER', text}, {id: 'ext'}, answer => {
      replies[i] = answer;
    });
  };
  const fire = id => {
    const t = timers.get(id);
    timers.delete(id);
    t.fn();
  };
  return {workers, timers, replies, ask, fire};
}

test('readings: a request that runs out of time fails alone; the others go to a fresh worker', () => {
  const t = offscreen();
  t.ask('〇');
  t.workers[0].onmessage({data: {id: t.workers[0].sent[0].id, ok: true, tokens: []}}); // the dictionary is loaded
  t.replies.length = 0;
  t.ask('一');
  t.ask('二');
  t.ask('三');
  assert.equal(t.workers.length, 1);
  const firstTimer = [...t.timers.keys()][0];
  t.fire(firstTimer);
  assert.equal(t.replies[0].ok, false, 'the late one fails');
  assert.equal(t.replies[1], null, 'the second is still waiting');
  assert.equal(t.replies[2], null, 'the third is still waiting');
  assert.equal(t.workers[0].terminated, true, 'the stuck worker is stopped');
  assert.equal(t.workers.length, 2, 'a new worker');
  assert.deepEqual(
    t.workers[1].sent.map(m => m.text),
    ['二', '三'],
    'the waiting ones are sent again'
  );
  t.workers[1].onmessage({data: {id: t.workers[1].sent[0].id, ok: true, tokens: []}});
  assert.equal(t.replies[1].ok, true);
  assert.equal(t.timers.size, 1, 'only the third still has a time limit');
});

test('readings: the worker crashing still fails every waiting request', () => {
  const t = offscreen();
  t.ask('一');
  t.ask('二');
  t.workers[0].onerror();
  assert.equal(t.replies[0].ok, false);
  assert.equal(t.replies[1].ok, false);
  assert.equal(t.timers.size, 0);
});

test('背景の設定を初期値に戻す also brings ジャケット背景 back to 動く', () => {
  const src = read('popup/music-glass-popup-details.js');
  const defaults = Function(`${src.match(/const defaults = (\{[^}]*\});/)[0]} return defaults;`)();
  assert.equal(defaults.musicGlassArtwork, true);
  assert.equal(defaults.appleAmbientEnabled, true);
});

test('settings search: clicking a category does not first switch back to the old one', () => {
  const src = read('popup/settings-search.js');
  assert.match(src, /function clear\(restore = true\)/);
  assert.match(src, /if \(restore\) content\.scrollTop = before;/);
  assert.match(
    src,
    /const plain = event\.button === 0 && !event\.ctrlKey && !event\.metaKey && !event\.shiftKey && !event\.altKey;/
  );
  assert.match(
    src,
    /clear\(!\(plain && event\.target\?\.closest\?\.\('a\[href\^="#settings-"\]'\)\)\)/,
    'a ctrl/⌘ click goes back to where the page was'
  );
});

test('no duplicated aria attributes left', () => {
  const shell = read('page/apple-shell.js');
  assert.doesNotMatch(shell, /(setAttribute\('aria-label', [^\n]*\);)\n\s*\1/);
  const content = read('page/content.js');
  assert.doesNotMatch(content, /(setAttribute\('aria-label', label\);)\n\s*\1/);
  assert.doesNotMatch(content, /'外部歌詞を表示・検索'/);
});

test('every round × is a drawn icon, centred with no padding', () => {
  assert.match(featureSource('lyrics-panel'), /paneX\.innerHTML = '<svg viewBox="0 0 12 12"/);
  assert.doesNotMatch(featureSource('lyrics-panel'), /paneX\.textContent = "×"/);
  assert.match(featureSource('timing'), /class="ytmls-track-offset-close" aria-label="閉じる"><svg/);
  assert.match(read('page/update-notice.js'), /aria-label="このバージョンの通知を閉じる"><svg/);
  assert.match(
    read('styles/style.css'),
    /\.ytmls-pane-x, \.ytmls-track-offset-close, #ytmls-update-notice \.ytmls-update-close, #ytmls-settings-overlay \.ytmls-settings-close\) \{\n\s*display: grid !important; place-items: center !important; padding: 0 !important;/
  );
});

function springs({reduced = false, width = 34, motionOff = false} = {}) {
  const listeners = {};
  const animations = [];
  const button = {
    nodeType: 1,
    offsetWidth: width,
    disabled: false,
    isConnected: true,
    hovered: false,
    scale: 'none',
    getAttribute: () => null,
    contains(node) {
      return node === this;
    },
    closest(sel) {
      return sel === 'button, summary' ? this : null;
    },
    matches(sel) {
      return sel === ':hover'
        ? this.hovered
        : sel === ':focus-visible'
          ? !!this.focused
          : sel.includes('.ytmls-am-btn');
    },
    visible: true,
    getClientRects() {
      return this.visible ? [1] : [];
    },
    animate(frames, options) {
      const a = {
        frames,
        options,
        cancelled: false,
        cancel() {
          this.cancelled = true;
        }
      };
      animations.push(a);
      button.scale = frames.at(-1).scale;
      return a;
    }
  };
  const context = {
    document: {
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
      documentElement: {classList: {contains: name => name === 'ytmls-extra-motion-disabled' && motionOff}}
    },
    addEventListener() {},
    matchMedia: () => ({matches: reduced}),
    getComputedStyle: el => ({scale: el.scale}),
    requestAnimationFrame: fn => fn(),
    globalThis: {}
  };
  context.globalThis = context;
  vm.runInNewContext(read('page/button-springs.js'), context);
  const fire = (type, extra = {}) =>
    listeners[type]?.({target: button, relatedTarget: null, pointerType: 'mouse', button: 0, pointerId: 1, ...extra});
  return {button, animations, fire};
}

test('button springs: hover wobbles width and height out of step and settles at a small swell', () => {
  const t = springs();
  t.fire('pointerover');
  t.button.hovered = true;
  const hover = t.animations.at(-1);
  const pairs = hover.frames.map(f => f.scale.split(' ').map(Number));
  assert.deepEqual(pairs.at(-1), [1.06, 1.06], 'ends 6% larger on a 34px button');
  assert.ok(
    pairs.some(([x, y]) => Math.abs(x - y) > 0.01),
    'the two axes are on different springs'
  );
  assert.ok(Math.max(...pairs.map(p => p[1])) > 1.06, 'it overshoots and comes back (a spring, not an ease)');
  assert.equal(hover.options.fill, 'forwards');
});

test('button springs: press goes in fast, letting go springs back; leaving returns to rest and clears', () => {
  const t = springs();
  t.fire('pointerover');
  t.button.hovered = true;
  t.fire('pointerdown');
  const press = t.animations.at(-1);
  assert.equal(press.options.duration, 90);
  assert.equal(press.frames.at(-1).scale, '0.86 0.86');
  t.fire('pointerup');
  assert.equal(
    t.animations.at(-1).frames.at(-1).scale,
    '1.0600 1.0600',
    'still under the pointer: back to the hover swell'
  );
  t.button.hovered = false;
  t.fire('pointerout');
  const rest = t.animations.at(-1);
  assert.equal(rest.frames.at(-1).scale, '1.0000 1.0000');
  rest.onfinish();
  assert.equal(rest.cancelled, true, 'nothing left on the button at rest');
});

test('button springs: wide buttons move a few pixels, and nothing moves with reduced motion', () => {
  const wide = springs({width: 160});
  wide.fire('pointerover');
  assert.equal(wide.animations.at(-1).frames.at(-1).scale, '1.0250 1.0250');
  const still = springs({reduced: true});
  still.fire('pointerover');
  still.fire('pointerdown');
  assert.equal(still.animations.length, 0);
});

test('readings: a timeout while the dictionary is still loading fails every waiting request at once', () => {
  const t = offscreen();
  t.ask('一');
  t.ask('二');
  t.ask('三');
  t.fire([...t.timers.keys()][0]);
  assert.deepEqual(
    t.replies.map(r => r?.ok),
    [false, false, false]
  );
  assert.equal(t.workers.length, 1, 'no restart that would load the dictionary again');
  assert.equal(t.timers.size, 0);
});

test('button springs: the extension motion switch stops them; touch, pen and disabled buttons settle back', () => {
  const off = springs({motionOff: true});
  off.fire('pointerover');
  off.fire('pointerdown');
  assert.equal(off.animations.length, 0, '見た目と動き: motion off');
  const touch = springs();
  touch.button.hovered = true; // Chrome keeps :hover on a tapped element
  touch.fire('pointerdown', {pointerType: 'touch'});
  touch.fire('pointerup', {pointerType: 'touch'});
  assert.equal(touch.animations.at(-1).frames.at(-1).scale, '1.0000 1.0000', 'a tap ends at rest, not swollen');
  const dis = springs();
  dis.fire('pointerover');
  dis.button.hovered = true;
  dis.fire('pointerdown');
  dis.button.disabled = true;
  dis.fire('pointerup');
  assert.equal(dis.animations.at(-1).frames.at(-1).scale, '1.0000 1.0000', 'disabled by its own click: back to rest');
  const away = springs();
  away.fire('pointerover');
  away.button.disabled = true;
  away.fire('pointerout');
  assert.equal(
    away.animations.at(-1).frames.at(-1).scale,
    '1.0000 1.0000',
    'turned disabled under the pointer: leaving still settles'
  );
});

function lensPage({stored = {}, reducedMotion = false} = {}) {
  const listeners = {};
  const classes = new Set();
  const timers = [];
  const context = {
    document: {
      documentElement: {
        classList: {
          toggle: (k, v) => {
            v ? classes.add(k) : classes.delete(k);
          },
          contains: k => classes.has(k)
        }
      },
      addEventListener: (t, fn) => {
        const prev = listeners[t];
        listeners[t] = prev
          ? e => {
              prev(e);
              fn(e);
            }
          : fn;
      },
      getElementById: () => null
    },
    matchMedia: () => ({matches: reducedMotion, addEventListener() {}}),
    setTimeout: fn => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout() {},
    chrome: {
      storage: {
        local: {get: (d, cb) => cb({...d, ...stored})},
        onChanged: {
          addListener: fn => {
            context.onChanged = fn;
          }
        }
      }
    },
    globalThis: {}
  };
  context.globalThis = context;
  vm.runInNewContext(read('shared/switch-lens.js'), context);
  const box = {
    list: new Set(),
    classList: {
      add(k) {
        box.list.add(k);
      },
      remove(k) {
        box.list.delete(k);
      }
    }
  };
  const input = {matches: sel => sel.includes('.switch input'), closest: () => box};
  return {classes, box, timers, flip: () => listeners.change({target: input}), context, listeners};
}

test('switch lens: on by default, a flip gives the switch the lens class for a moment', () => {
  const t = lensPage();
  assert.equal(t.classes.has('ytmls-switch-lens'), true);
  t.flip();
  assert.equal(t.box.list.has('is-lens'), true);
  t.timers.at(-1)();
  assert.equal(t.box.list.has('is-lens'), false, 'gone after 200 ms');
});

test('switch lens: with アニメーション off or reduced motion, the switches stay as before; the old switch of its own counts no more', () => {
  for (const options of [{stored: {ytmlsExtraMotionEnabled: false}}, {reducedMotion: true}]) {
    const t = lensPage(options);
    assert.equal(t.classes.has('ytmls-switch-lens'), false);
    t.flip();
    assert.equal(t.box.list.has('is-lens'), false);
  }
  const t = lensPage();
  t.context.onChanged({ytmlsExtraMotionEnabled: {newValue: false}}, 'local');
  assert.equal(t.classes.has('ytmls-switch-lens'), false, 'turning it off takes effect at once');
  assert.equal(lensPage({stored: {ytmlsSwitchLens: false}}).classes.has('ytmls-switch-lens'), true);
});

test('switch lens: styles only under html.ytmls-switch-lens, loaded in the settings and on YouTube Music', () => {
  // The swell sits in transform after the knob's own move, so the lens stays on its track.
  assert.match(
    read('popup/popup.css'),
    /\.switch\.is-lens input:checked \+ \.slider::before \{ transform: translateX\(18px\) scale\(1\.3, 1\.4\); \}/
  );
  assert.doesNotMatch(
    read('styles/liquid-glass.css'),
    /\.ytmls-menu-switch::after/,
    'the menu has ✓ items, no switch knobs'
  );
  assert.doesNotMatch(read('popup/popup.css'), /scale: 1\.5 1\.3/);
  assert.match(read('popup/popup.html'), /<script src="..\/shared\/switch-lens\.js"><\/script>/);
  assert.ok(JSON.parse(read('manifest.json')).content_scripts.some(c => c.js?.includes('shared/switch-lens.js')));
});

test('slider lens: settings, timing and volume knobs are a wide lens only while held, stretched by speed', () => {
  const stretch =
    /scale\(calc\((2|1\.6) \* \(1 \+ var\(--ytmls-lens-stretch, 0\)\)\), calc\((1\.75|1\.6) \* \(1 - var\(--ytmls-lens-stretch, 0\) \* \.45\)\)\)/;
  assert.match(
    read('popup/popup.css'),
    /html\.ytmls-switch-lens input\[type=\"range\"\]:not\(:disabled\):is\(:active, \.is-lens\)::-webkit-slider-thumb \{\s*transform: scale\(\s*calc\(2 \*/
  );
  assert.match(
    read('styles/liquid-glass.css'),
    /\.ytmls-track-offset-range:not\(:disabled\):is\(:active, \.is-lens\)::-webkit-slider-thumb \{\s*transform: scale\(\s*calc\(2 \*/
  );
  assert.match(
    read('styles/apple-shell.css'),
    /\.ytmls-am-volume-slider:is\(\.is-dragging, \.is-lens\) \.ytmls-am-volume-knob \{[^}]*width: 16px;[^}]*transform: scale\(calc\(1\.6 \*/
  );
  for (const name of ['popup/popup.css', 'styles/liquid-glass.css', 'styles/apple-shell.css'])
    assert.match(read(name), stretch, name);
});

test('slider lens: dragging fast stretches the lens, stopping or letting go fills it out again', () => {
  const t = lensPage();
  const props = new Map();
  const cls = new Set();
  const slider = {
    style: {setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k)},
    disabled: false,
    querySelector: () => null,
    classList: {add: k => cls.add(k), remove: k => cls.delete(k), contains: k => cls.has(k)},
    matches: sel => sel.includes('input[type="range"]')
  };
  const target = {closest: sel => (sel.includes('input[type="range"]') ? slider : null)};
  t.listeners.pointerdown({button: 0, target, clientX: 100, timeStamp: 0});
  t.listeners.pointermove({clientX: 140, timeStamp: 16});
  t.listeners.pointermove({clientX: 180, timeStamp: 32});
  const fast = Number(props.get('--ytmls-lens-stretch'));
  assert.ok(fast > 0.2 && fast <= 0.35, `fast drag stretches (${fast})`);
  t.listeners.pointermove({clientX: 181, timeStamp: 48});
  assert.ok(Number(props.get('--ytmls-lens-stretch')) < fast, 'slowing down eases it');
  t.timers.at(-1)();
  assert.equal(props.get('--ytmls-lens-stretch'), '0.000', 'stopped: back to the round lens');
  t.listeners.pointerup();
  assert.equal(props.has('--ytmls-lens-stretch'), false, 'let go: nothing left on the slider');
  const off = lensPage({stored: {ytmlsExtraMotionEnabled: false}});
  off.listeners.pointerdown({button: 0, target, clientX: 0, timeStamp: 0});
  off.listeners.pointermove({clientX: 80, timeStamp: 16});
  assert.equal(props.has('--ytmls-lens-stretch'), false, 'setting off: no stretch');
});

test('button springs: two fingers, keyboard presses, focus, and a button its own click hides', () => {
  const two = springs();
  const other = Object.assign(Object.create(Object.getPrototypeOf(two.button)), two.button, {scale: 'none'});
  // finger 1 on the button, finger 2 taps another; finger 1 lifting releases its own button
  two.fire('pointerdown', {pointerType: 'touch', pointerId: 1});
  two.fire('pointerdown', {pointerType: 'touch', pointerId: 2, target: other});
  two.fire('pointerup', {pointerType: 'touch', pointerId: 2, target: other});
  two.fire('pointerup', {pointerType: 'touch', pointerId: 1});
  assert.equal(two.button.scale, '1.0000 1.0000', 'the first button is released too');
  const key = springs();
  key.fire('keydown', {key: ' '});
  assert.equal(key.animations.at(-1).frames.at(-1).scale, '0.86 0.86', 'Space presses it in');
  key.fire('keyup', {key: ' '});
  assert.equal(key.animations.at(-1).frames.at(-1).scale, '1.0000 1.0000');
  const focus = springs();
  focus.button.focused = true;
  focus.fire('pointerover');
  focus.fire('pointerout');
  assert.equal(focus.animations.at(-1).frames.at(-1).scale, '1.0600 1.0600', 'keyboard focus keeps the swell');
  const hide = springs();
  hide.fire('pointerover');
  hide.button.hovered = true;
  hide.fire('pointerdown');
  hide.button.visible = false;
  hide.fire('pointerup');
  assert.equal(hide.animations.at(-1).cancelled, true, 'hidden by its own click: nothing left on it');
});

test('readings: only the request the worker is on is timed, not the ones still waiting their turn', () => {
  const t = offscreen();
  t.ask('〇');
  t.workers[0].onmessage({data: {id: t.workers[0].sent[0].id, ok: true}});
  t.replies.length = 0;
  for (const text of ['一', '二', '三']) t.ask(text);
  assert.equal(t.timers.size, 1, 'one timer, for the head of the queue');
  // The first two are answered slowly but in time; the third has its own full limit from then on.
  t.workers[0].onmessage({data: {id: t.workers[0].sent[1].id, ok: true}});
  t.workers[0].onmessage({data: {id: t.workers[0].sent[2].id, ok: true}});
  assert.equal(t.timers.size, 1);
  assert.equal(t.replies[2], null, 'the third is still waiting, not failed');
  assert.equal(t.workers.length, 1, 'no restart');
});

test('readings page: an open one is found with getContexts (or uncontrolled clients) and never asked for twice', async () => {
  const run = async ({contexts = null, clientsList = [], createError = null, sendFailures = 0}) => {
    let created = 0;
    let matchArgs = null;
    let handler;
    let sends = 0;
    const chrome = {
      runtime: {
        id: 'self',
        getURL: p => 'chrome-extension://self/' + p,
        onMessage: {
          addListener: f => {
            handler = f;
          }
        },
        sendMessage: async () => {
          sends++;
          if (sendFailures-- > 0) throw new Error('Could not establish connection. Receiving end does not exist.');
          return {ok: true};
        }
      },
      offscreen: {
        createDocument: async () => {
          created++;
          if (createError) {
            contexts = [{}];
            throw new Error(createError);
          }
        }
      }
    };
    if (contexts) chrome.runtime.getContexts = async () => contexts;
    const c = vm.createContext({
      setTimeout: fn => setTimeout(fn, 0),
      chrome,
      clients: {
        matchAll: async args => {
          matchArgs = args;
          return clientsList;
        }
      },
      fetch: async () => ({ok: true, json: async () => ({})})
    });
    vm.runInContext(read('background/readings-service.js'), c);
    const answer = await new Promise(r => handler({type: 'YTMLS_JAPANESE_TOKENS', text: 'あ'}, {id: 'self'}, r));
    return {created, matchArgs, answer, sends};
  };
  assert.equal((await run({contexts: [{}]})).created, 0, 'getContexts sees the open page');
  assert.equal((await run({contexts: []})).created, 1);
  const old = await run({clientsList: [{url: 'chrome-extension://self/background/readings-offscreen.html'}]});
  assert.equal(old.created, 0);
  assert.equal(old.matchArgs.includeUncontrolled, true);
  const raced = await run({contexts: [], createError: 'Only a single offscreen document may be created.'});
  assert.equal(raced.answer.ok, true, 'opened meanwhile: carries on');
  const slow = await run({contexts: [{}], sendFailures: 2});
  assert.equal(slow.answer.ok, true, 'a page not listening yet is asked again');
  assert.equal(slow.sends, 3);
});

test('one page observer each: the layout watcher marks the motion and fits the page; empty-width marks only on the attributes it reads', () => {
  const shell = read('page/apple-shell.js');
  assert.doesNotMatch(shell, /function observePageOpen/);
  assert.match(
    shell,
    /if \(records\.some\(record => record\.attributeName === 'player-page-open'\)\) markPageMoving\(\);\n\s*fitPlayerPage\(\);/
  );
  const ew = read('page/empty-width.js');
  assert.equal((ew.match(/new MutationObserver\(/g) || []).length, 2, 'the panel observer and one page observer');
  assert.doesNotMatch(ew, /new MutationObserver\(syncPageMarks\)/);
  const manifest = JSON.parse(read('manifest.json'));
  const css = manifest.content_scripts.flatMap(c => c.css || []);
  for (const gone of ['empty-title-size.css', 'external-close.css', 'tab-focus.css', 'lyrics-panel-lift.css']) {
    assert.ok(!css.includes(gone), gone);
  }
  assert.match(read('styles/lyrics-position.css'), /\(was tab-focus\.css\)/);
});

test('button group: pointing at any button of the top-bar capsule swells the whole capsule a little', () => {
  const src = read('page/button-springs.js');
  assert.match(src, /const GROUPS = 'html\.ytmls-am \.ytmls-am-controls';/);
  assert.match(src, /springTo\(body, 1 \+ Math\.min\(\.03, 3 \/ \(body\.offsetWidth \|\| 100\)\), ACROSS, DOWN\)/);
  assert.match(
    src,
    /if \(!body \|\| body\.contains\(event\.relatedTarget\)\) return;\n\s*if \(still\(\)\) rest\(body\); else springTo\(body, 1, PRESS\);/,
    'settles only when the pointer leaves the capsule'
  );
  // Where no capsule is to be seen, only the button pointed at moves.
  assert.match(src, /const UNSEEN = 'html\[data-ytmls-look\]\.ytmls-am-page-open \*';/);
  assert.match(src, /if \(body && !body\.matches\(UNSEEN\)/);
});

test('settings search: a clear drop buds off when typing, melts back when emptied, and clears the search', () => {
  const src = read('popup/settings-search.js');
  assert.match(src, /clearButton\.className = 'search-clear';/);
  assert.match(src, /input\.addEventListener\('input', \(\) => \{ run\(\); syncClear\(\); \}\);/);
  assert.match(
    src,
    /clearButton\.addEventListener\('click', \(\) => \{ input\.value = ''; clear\(\); syncClear\(\); input\.focus\(\); \}\);/
  );
  assert.match(src, /prefers-reduced-motion: reduce/);
  const css = read('popup/popup.css');
  assert.match(css, /\.sidebar-search input::-webkit-search-cancel-button \{ display: none; \}/);
  assert.match(
    css,
    /(?:^|[}\/]\s*)\[hidden\] \{ display: none !important; \}/,
    'the clear button hides although it sets display: grid'
  );
});

test('review fixes: visible clear ×, live motion switch, ready only on a real answer', () => {
  assert.match(
    read('popup/popup.css'),
    /\.search-clear \{[^}]*background: var\(--mac-sub\); color: var\(--mac-window\);/
  );
  assert.match(
    read('popup/settings-search.js'),
    /chrome\.storage\.onChanged\.addListener\(\(changes, area\) => \{ if \(area === 'local' && changes\.ytmlsExtraMotionEnabled\)/
  );
  assert.match(
    read('background/readings-offscreen.js'),
    /if \(event\.data\?\.ok !== false\) readingWorkerReady = true;/
  );
});

test('readings: a failed dictionary load does not count as ready, so a later timeout still fails everything together', () => {
  const t = offscreen();
  t.ask('〇');
  t.workers[0].onmessage({data: {id: t.workers[0].sent[0].id, ok: false, error: 'dictionary'}});
  t.replies.length = 0;
  t.ask('一');
  t.ask('二');
  t.fire([...t.timers.keys()][0]);
  assert.deepEqual(
    t.replies.map(r => r?.ok),
    [false, false]
  );
  assert.equal(t.workers.length, 1, 'not restarted into another load');
});

test('switch lens: glass from the press, held while pressed, and for 450 ms after the flip or let-go', () => {
  const t = lensPage();
  const el = {
    list: new Set(),
    disabled: false,
    classList: {
      add(k) {
        el.list.add(k);
      },
      remove(k) {
        el.list.delete(k);
      },
      contains: k => el.list.has(k)
    },
    matches: () => false,
    querySelector: () => null
  };
  const target = {closest: sel => (sel.includes('.switch') ? el : null)};
  const before = t.timers.length;
  t.listeners.pointerdown({button: 0, target});
  assert.equal(el.list.has('is-lens'), true, 'glass as soon as it is pressed');
  assert.equal(t.timers.length, before, 'no time limit while held');
  t.listeners.pointerup({});
  assert.equal(el.list.has('is-lens'), true, 'still glass right after the let-go');
  t.timers.at(-1)();
  assert.equal(el.list.has('is-lens'), false, 'then it settles');
  assert.match(read('shared/switch-lens.js'), /const LENS_MS = 450, SLIDER_LENS_MS = 300;/);
});

test('switch drag: the track colour follows the side the knob would land on, also for an on switch slid to off', () => {
  const css = read('popup/popup.css');
  assert.match(css, /\.switch\.is-drag-on:not\(#_\) \.slider \{ background: #34c759; \}/);
  assert.match(css, /\.switch\.is-drag-off:not\(#_\) \.slider \{ background: rgb\(120 120 128 \/ \.32\); \}/);
  assert.doesNotMatch(css, /^\.switch\.is-drag-off \.slider \{/m, 'the weaker old rule is gone');
});

test('switch hold: the glass capsule and its wobble only with the glass setting on; off, the plain knob slides', () => {
  const css = read('popup/popup.css');
  assert.match(css, /html\.ytmls-switch-lens \.switch\.is-lifted:not\(#_\) \.slider::before \{\n\s*width: 50px/);
  assert.match(css, /html\.ytmls-switch-lens \.switch\.is-landing:not\(#_\) \.slider::before \{/);
  assert.match(
    css,
    /(?:^|[}\/]\s*)\.switch\.is-lifted:not\(#_\) \.slider::before \{\s*width: 38px;\s*transition:\s*translate 0s/,
    'off: the plain knob, following at once'
  );
});

test('scroll edge and adaptive contrast: a deeper shade under the top bar once scrolled, a darker capsule tint over a bright background', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(
    js,
    /if \(edgeQueued \|\| !target \|\| \(target !== document\.scrollingElement && target\.id !== 'content'\)\) return;/,
    'only the page scroll, once a frame'
  );
  assert.match(
    css,
    /html\.ytmls-am\.ytmls-am-scrolled:not\(\.ytmls-am-page-open\) \.ytmls-am-toolbar::after \{ opacity: 1; \}/
  );
  assert.doesNotMatch(
    css.slice(css.indexOf('/* Scroll edge'), css.indexOf('/* Adaptive contrast')),
    /backdrop-filter/,
    'no blur behind scrolling rows'
  );
  assert.match(
    js,
    /const bright = root\.classList\.contains\('ytmls-am-bright-backdrop'\) \? light > \.3 : light > \.36;/,
    'on and off levels apart (no flicker)'
  );
  assert.match(js, /luma \+= \(\.2126 \* data\[i\] \+ \.7152 \* data\[i \+ 1\] \+ \.0722 \* data\[i \+ 2\]\) \/ 255;/);
  assert.match(
    css,
    /html\.ytmls-am\.ytmls-am-bright-backdrop :is\(\.ytmls-am-capsule, \.ytmls-am-menu, \.ytmls-am-account\) \{ background: rgb\(0 0 0 \/ \.2\); \}/
  );
});

test('review fixes: the bright tint clears when the background is unknown or gone, scroll edge set from the page after navigating', () => {
  const js = read('page/apple-shell.js');
  assert.match(
    js,
    /if \(typeof light !== 'number'\) \{ root\.classList\.remove\('ytmls-am-bright-backdrop'\); return; \}/
  );
  assert.match(
    js,
    /\.at\(-1\) === layer\) markBrightBackdrop\(ambientShownLight\(layer\)\);/,
    'only the newest background decides'
  );
  assert.match(js, /const scrolled = Math\.max\(page\?\.scrollTop \|\| 0, content\?\.scrollTop \|\| 0\) > 8;/);
  assert.doesNotMatch(read('styles/lyrics-motion.css'), /see external-close\.css/);
  assert.match(
    read('popup/switch-drag.js'),
    /addEventListener\('pointerup', event => \{ if \(press && event\.pointerId === press\.id\) end\(true\); \}, true\);/
  );
});

test('account menu: under our account button, right edges lined up, in clear dark glass', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(js, /button\('account', 'アカウント', 'account', \(\) => \{\n\s*placeAccountMenu\(\);/);
  assert.match(
    js,
    /root\.style\.setProperty\('--ytmls-am-account-right', `\$\{Math\.max\(8, Math\.round\(innerWidth - box\.right\)\)\}px`\);/
  );
  assert.match(
    css,
    /tp-yt-iron-dropdown:has\(ytmusic-multi-page-menu-renderer\) \{\n\s*left: auto !important; right: var\(--ytmls-am-account-right, 12px\) !important; top: var\(--ytmls-am-account-top, 64px\) !important;/
  );
  assert.match(
    css,
    /html\.ytmls-am ytmusic-multi-page-menu-renderer \{[^}]*backdrop-filter: blur\(30px\) saturate\(170%\);/
  );
});

test('account menu: no scroll bars, nothing sideways, still scrolls in a short window', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /html\.ytmls-am ytmusic-multi-page-menu-renderer, html\.ytmls-am ytmusic-multi-page-menu-renderer \* \{\n\s*scrollbar-width: none !important; overflow-x: hidden !important;/
  );
  assert.match(css, /width: auto !important; min-width: 280px;/, 'its width follows the contents');
  assert.match(
    css,
    /tp-yt-iron-dropdown:has\(ytmusic-multi-page-menu-renderer\) ytmusic-multi-page-menu-renderer \{ max-height: calc\(100vh - var\(--ytmls-am-account-top, 64px\) - 12px\) !important; \}/
  );
});

test('home and browse pages: headings 24px everywhere, words no larger than this screen’s, covers untouched', () => {
  const css = read('styles/apple-shell.css').replace(/\s+/g, ' ');
  const size = (selector, px) =>
    assert.match(css, new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[^}]*font-size: ${px}px`));
  size('ytmusic-carousel-shelf-basic-header-renderer :is(.title, .title a):not(#_)', 24);
  size('ytmusic-two-row-item-renderer :is(.title, .title a):not(#_)', 15);
  size('ytmusic-two-row-item-renderer :is(.subtitle, .subtitle a):not(#_)', 14);
  size('ytmusic-responsive-list-item-renderer :is(.title, .title a):not(#_)', 15);
  // Only the explore page's four large buttons (with an icon): the genres' text stays as it is.
  size('ytmusic-navigation-button-renderer button:has(> yt-icon):not(#_)', 16);
  assert.match(css, /ytmusic-navigation-button-renderer button > yt-icon ~ yt-formatted-string:not\(#_\)/);
});

test('account menu: the wrappers around it draw nothing and do not scroll; one highlight per row', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /tp-yt-iron-dropdown:has\(ytmusic-multi-page-menu-renderer\) :is\(#contentWrapper, \.dropdown-content\):not\(ytmusic-multi-page-menu-renderer\) \{\n\s*background: transparent !important;[^}]*overflow: visible !important; scrollbar-width: none !important;/
  );
  assert.doesNotMatch(
    css,
    /tp-yt-iron-dropdown:has\(ytmusic-multi-page-menu-renderer\) \*/,
    'the wrapper by name, no descendant rule across the page'
  );
  // After a :has(), "any child" (> *, > :not(…)) has every part of the page restyled when one is added.
  for (const name of fs.readdirSync(new URL('../extension/styles/', import.meta.url))) {
    for (const [selectors] of read(`styles/${name}`).matchAll(/[^{}]*:has\([^{}]*(?=\{)/g)) {
      assert.doesNotMatch(selectors, /:has\((?:[^()]|\([^()]*\))*\)[^,{]*> (?:\*|:not\([^)]*\))(?:,|\s*$)/, name);
    }
  }
  assert.match(css, /:hover tp-yt-paper-item \{ background: rgb\(255 255 255 \/ \.1\) !important; \}/);
  assert.match(
    css,
    /ytmusic-multi-page-menu-renderer ytd-compact-link-renderer \{\s*background: transparent !important;\s*\}/,
    'YouTube Music lights the row itself too, with square corners'
  );
  assert.match(
    css,
    /ytmusic-toggle-menu-service-item-renderer\) :is\(a, #endpoint\) \{\n\s*padding: 0 !important; background: transparent !important;/
  );
});

test('account menu: its rows are those of the song menus (32px, a 16px icon at 10px, 13px words)', () => {
  const css = read('styles/apple-shell.css').replace(/\s+/g, ' ');
  const menu = 'html\\.ytmls-am ytmusic-multi-page-menu-renderer';
  assert.match(
    css,
    /tp-yt-paper-item \{ min-height: 32px !important; height: auto !important; padding: 0 10px !important;/
  );
  assert.match(css, new RegExp(`${menu} yt-icon \\{ width: 16px !important; height: 16px !important;`));
  assert.match(css, new RegExp(`${menu} #content-icon \\{[^}]*margin-right: 12px !important;`));
  assert.match(css, new RegExp(`${menu} :is\\(yt-formatted-string, \\.title\\) \\{ font-size: 13px !important;`));
  assert.match(css, new RegExp(`${menu} ytd-account-item-section-renderer #header \\{[^}]*border: 0 !important;`));
  assert.doesNotMatch(css, /#4da3ff/, 'the accent colour, as in the notices, not YouTube blue');
});

test('account menu: closing shrinks it back toward the button over 200 ms instead of vanishing', () => {
  const js = read('page/apple-shell.js');
  assert.match(js, /const MENU_CLOSE_MS = 200;/);
  assert.match(js, /watchMenuClosing\('ytmusic-multi-page-menu-renderer'\)/);
  assert.match(
    js,
    /dropdown\.style\.setProperty\('display', 'block', 'important'\);\n\s*dropdown\.style\.pointerEvents = 'none';/,
    'kept showing, not clickable, while it closes'
  );
  assert.match(js, /\{opacity: 0, transform: 'scale\(\.9\) translateY\(-6px\)'\}/);
  assert.match(
    js,
    /else if \(!held\(\)\) \{ finish\(\); open = true; \}/,
    'opened again meanwhile (its own display over ours): the closing stops'
  );
  assert.match(
    js,
    /if \(hidden\) dropdown\.style\.setProperty\('display', 'block', 'important'\);/,
    'hidden again meanwhile: still held for the closing'
  );
  assert.match(
    js,
    /const still = root\.classList\.contains\('ytmls-extra-motion-disabled'\) \|\| matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches;/
  );
});

test('selection glide: the sidebar and the settings categories slide their highlight from the old item, loaded where they are used', () => {
  const glide = read('shared/selection-glide.js');
  assert.match(glide, /globalThis\.ytmlsGlide = \(list, fromRect, toItem\) =>/);
  assert.match(
    glide,
    /toItem\.style\.transition = 'none';[\s\S]*const to = toItem\.getBoundingClientRect\(\)/,
    'transition off before reading the highlight'
  );
  assert.match(glide, /still\(\) \|\| typeof toItem\.animate/, 'off with motion off or reduced motion');
  assert.match(read('page/apple-shell.js'), /globalThis\.ytmlsGlide\?\.\(ui\.nav, was, now\)/);
  assert.match(read('popup/popup-navigation.js'), /globalThis\.ytmlsGlide\?\.\(nav,wasRect,links\[index\]\)/);
  assert.match(
    read('popup/popup.html'),
    /<script src="..\/shared\/selection-glide\.js"><\/script>\n<script src="popup-navigation\.js"><\/script>/
  );
  const manifest = JSON.parse(read('manifest.json'));
  const js = manifest.content_scripts.flatMap(c => c.js || []);
  assert.ok(
    js.indexOf('shared/selection-glide.js') >= 0 &&
      js.indexOf('shared/selection-glide.js') < js.indexOf('page/apple-shell.js')
  );
  for (const css of ['styles/apple-shell.css', 'popup/popup.css']) {
    assert.match(read(css), /\.ytmls-glide-to:not\(#_\):not\(#_\) \{ background: transparent !important;/);
  }
});

test('song position bar: a glass knob while held, under the glass setting', () => {
  assert.match(read('page/apple-shell.js'), /<span class="ytmls-am-progress-knob"><\/span>/);
  assert.match(read('page/apple-shell.js'), /ui\.progress\.style\.setProperty\('--ytmls-seek', ratio\.toFixed\(4\)\);/);
  assert.match(
    read('styles/apple-shell.css'),
    /html\.ytmls-switch-lens \.ytmls-am-progress:is\(\.is-seeking, \.is-lens\) \.ytmls-am-progress-knob \{/
  );
  assert.match(
    read('shared/switch-lens.js'),
    /const SLIDERS = 'input\[type="range"\], \.ytmls-am-volume-slider, \.ytmls-am-progress';/
  );
});

test('song menus: account-menu glass, soft rounded highlight, grow in and shrink back out', () => {
  const css = read('styles/apple-shell.css');
  const js = read('page/apple-shell.js');
  assert.match(css, /background: rgb\(30 28 34 \/ \.72\) !important;/);
  assert.match(css, /ytmusic-menu-popup-renderer \{[^}]*transform-origin: 50% 0; animation: ytmls-am-account-in/);
  assert.match(
    css,
    /download-renderer\):is\(:hover, :has\(:focus-visible\)\) \{\n  background: rgb\(255 255 255 \/ \.1\) !important;/,
    'soft row highlight, not the red one'
  );
  assert.match(js, /watchMenuClosing\('ytmusic-menu-popup-renderer', 0\)/);
  assert.match(js, /document\.addEventListener\('contextmenu', findSongMenu, true\);/);
});

test('lyric lines: a faint glass plate under the pointer, mouse only', () => {
  const css = read('styles/style.css');
  assert.match(
    css,
    /@media \(hover: hover\) \{\n  \.ytmls-line\[role="button"\]:hover \{ position: relative; isolation: isolate; \}/
  );
  assert.match(
    css,
    /\.ytmls-line\[role="button"\]:hover::before \{\n\s*content: "";/,
    'made only for the line under the pointer'
  );
  assert.doesNotMatch(css, /\.ytmls-line\[role="button"\]::before/, 'not prepared on every line');
});

test('YouTube Music notifications: a glass capsule that drops out from under the now-playing display', () => {
  const css = read('styles/apple-shell.css');
  assert.match(css, /html\.ytmls-am tp-yt-paper-toast \{ border-radius: 999px !important; transform: none !important;/);
  assert.match(css, /html\.ytmls-am tp-yt-paper-toast\.paper-toast-open \{ animation: ytmls-am-toast-drop/);
  assert.match(
    css,
    /@keyframes ytmls-am-toast-drop \{\n  0% \{ scale: \.4 \.25; translate: -50% -16px; opacity: 0; \}/
  );
});

test('player-page tabs: a press anywhere on the bar is taken (its ends, padding and hidden scroll buttons too)', () => {
  const src = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(src, /const area = opts\.pressArea\?\.\(\) \|\| group;/);
  assert.match(src, /area\.addEventListener\('pointerdown', event => \{/);
  assert.match(src, /pressArea: \(\) => tabs,/);
  assert.match(
    read('styles/liquid-glass.css'),
    /tp-yt-paper-tabs > :is\(tp-yt-paper-icon-button, paper-icon-button, #left, #right\) \{ display: none !important; \}/
  );
});

test('song menus: the newer kind of row (yt-list-item-view-model) is drawn in white, not left dark on the glass', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /ytmusic-menu-popup-renderer yt-list-item-view-model \{ border-radius: 7px !important;[^}]*color: rgb\(255 255 255 \/ \.92\) !important; \}/
  );
  assert.match(css, /yt-list-item-view-model :is\(span, a, button\) \{ color: rgb\(255 255 255 \/ \.92\) !important;/);
});

test('song menus: a row YouTube Music hides (its inner item hidden) takes no room (no empty gap)', () => {
  const css = read('styles/apple-shell.css');
  assert.match(css, /ytmusic-menu-service-item-download-renderer\):not\(#_\) \{ min-height: 0 !important; \}/);
});

test('YouTube Music’s notices: a closed one is not left unseen over the × of the next', () => {
  const css = read('styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(css, /animation: ytmls-am-toast-drop [^;]* backwards;/);
  assert.match(css, /tp-yt-paper-toast:not\(\.paper-toast-open, \[opened\]\) \{ pointer-events: none !important; \}/);
});

test('a press on the video reaches YouTube Music’s own layer only (it paused and played again at once)', () => {
  const css = read('styles/music-glass.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /ytmusic-player:not\(\[video-mode\]\) \.song-media-controls, \.music-glass ytmusic-player\[is-advertisement-playing\] \.song-media-controls \{ display: none !important; \}/
  );
  assert.doesNotMatch(css, /ytmusic-player \.song-media-controls \{ display: none/);
  assert.doesNotMatch(
    css,
    /\[video-mode\]:not\(\[is-advertisement-playing\]\) \.song-media-controls \{[^}]*display: none/
  );
});

test('YouTube Music’s own offers are in the lower right corner, not over the playback buttons', () => {
  const css = read('styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /html\.ytmls-am ytmusic-mealbar-promo-renderer \{ position: fixed !important; inset: auto 24px 24px auto !important;/
  );
});

test('song menus: the icons and the words of every kind of row begin at the same place', () => {
  const css = fs
    .readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8')
    .replace(/\s+/g, ' ');
  assert.match(
    css,
    /:is\(ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer\):not\(#_\) \{ padding: 0 16px 0 10px !important; \}/
  );
  assert.match(
    css,
    /yt-icon:is\(\.icon, \.primary-entry-icon, \.secondary-entry-icon\):not\(#_\) \{ flex: none; margin: 8px 12px 8px 0 !important; \}/
  );
  assert.match(css, /\.text:not\(#_\) \{ margin: 0 !important; \}/);
});

test('lyric hover plate fits: desktop lyrics keep a 12px left margin, the plate reaches 10px into it', () => {
  assert.match(
    read('styles/lyrics-position.css'),
    /@media \(min-width:1101px\) \{ #ytmls-panel > #ytmls-list \{ padding-left:12px; \} \}/
  );
  assert.match(read('styles/style.css'), /inset: 4px -14px 4px -10px;/);
});

test('song menus: a second press on the ⋮ that opened one closes it; the dropdown is not faded as a whole (the glass keeps its blur)', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(
    js,
    /songMenuOpener = lastPress && performance\.now\(\) - lastPress\.at < 1500 \? lastPress\.el : null;/
  );
  assert.match(
    js,
    /closeByToggle = event\.button === 0 && root\.classList\.contains\('ytmls-am'\) && songMenuShown\(\) && Boolean\(songMenuOpener\?\.isConnected && songMenuOpener\.contains\(event\.target\)\);/
  );
  assert.match(js, /document\.body\.dispatchEvent\(new CustomEvent\('tap', \{bubbles: true, composed: true\}\)\);/);
  assert.match(css, /:is\(#contentWrapper, \.dropdown-content\) \{ opacity: 1 !important; \}/);
});

test('playing song in the queue: the stepped bars of the track lists on its artwork (not a second, every-frame copy over the lists), still while paused', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /html\.ytmls-am ytmusic-player-queue-item:is\(\[play-button-state="playing"\], \[play-button-state="paused"\]\):not\(:hover\):not\(:focus-within\) ytmusic-item-thumbnail-overlay-renderer::after \{/
  );
  assert.equal(
    countCode(css, 'animation: ytmls-am-list-bars .9s steps(6, jump-none) infinite alternate'),
    2,
    'lists and queue, both stepped'
  );
  assert.doesNotMatch(css, /ytmls-am-eq/, 'no every-frame bars');
  assert.match(
    css,
    /ytmusic-player-queue-item\[play-button-state="paused"\]:not\(:hover\):not\(:focus-within\) ytmusic-item-thumbnail-overlay-renderer::after \{ animation-play-state: paused; \}/
  );
});

test('now-playing display: a new song slides the old title up and away and the new one up in', () => {
  const js = read('page/apple-shell.js');
  assert.match(js, /slideNowPlaying\(title\);\n\s*setScrollingText\(ui\.title, title\);/);
  assert.match(
    js,
    /if \(!title\) return;\n\s*const was = lcdTitle; lcdTitle = title;/,
    'a moment with no title does not break the slide'
  );
  assert.match(js, /if \(!was \|\| was === title \|\| !info \|\| motionStill\(\)/);
  assert.match(
    js,
    /if \(peekEl\?\.classList\.contains\('is-on'\) && \(!peekAnchor\?\.isConnected \|\| !peekAnchor\.matches\(':hover'\)\)\) hidePeek\(\);/
  );
});

test('next song peek: resting on 次へ shows the next queue song on a glass card', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(
    js,
    /bindNextPeek\(button\('next', '次へ', 'next', \(\) => \{ swapIcon\(ui\.next, ICONS\.next, 'next'\); transport\.next\(\); \}\)\),/
  );
  assert.match(js, /filter\(item => !item\.closest\('#counterpart-renderer'\)\)/);
  assert.match(js, /peekTimer = setTimeout\(\(\) => showPeek\(el\), 450\);/);
  assert.match(css, /\.ytmls-am-peek\.is-on \{ opacity: 1; transform: none; visibility: visible;/);
});

test("和訳: a Japanese translation under each line of foreign lyrics, from the browser's own translator (menu switch per song, setting for all songs)", () => {
  const src = name => fs.readFileSync(new URL(`../src/content/${name}`, import.meta.url), 'utf8');
  const lt = src('lyrics-translation.js');
  const practice = featureSource('practice');
  assert.match(
    JSON.parse(fs.readFileSync(new URL('../src/content-order.json', import.meta.url), 'utf8')).join(','),
    /lyrics-translation\.js,practice\.js/
  );
  assert.match(lt, /api\.Translator\.create\(\{sourceLanguage: source, targetLanguage: 'ja', monitor\}\)/);
  assert.match(
    lt,
    /if \(count\(\/\[\\p\{Script=Hiragana\}\\p\{Script=Katakana\}\]\/gu\)\) return 'ja';/,
    'Japanese lyrics are not translated'
  );
  assert.match(practice, /\['和訳','showTranslation','translate'\]\];/);
  assert.match(
    practice,
    /if\(key==='showTranslation'&&on\)void startLyricsTranslationFromClick\(STATE\.lines\);/,
    'the download starts from the click'
  );
  assert.match(
    practice,
    /if\(prep\.error\)\{if\(own\)showTranslationNotice\(prep\.error\);\}/,
    'quiet when on only by the setting for all songs'
  );
  assert.match(practice, /showTranslation:data\.showTranslation===true/);
  assert.match(read('popup/popup.html'), /id="showTranslationToggle"/);
  assert.ok(SETTINGS.spec('showTranslation'));
  assert.match(read('page/player-bridge.js'), /translation: translate,/);
  assert.match(read('styles/liquid-glass.css'), /#ytmls-more \[data-icon="translate"\]/);
});

test('Apple-style toolbar motions: play/pause morph, 次へ/前へ slide, artwork crossfade, volume waves, page rise', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(js, /else swapIcon\(ui\.play, playing \? ICONS\.pause : ICONS\.play\);/);
  assert.match(
    js,
    /button\('prev', '前へ', 'prev', \(\) => \{ swapIcon\(ui\.prev, ICONS\.prev, 'prev'\); transport\.prev\(\); \}\),/
  );
  assert.match(js, /if \(art && ui\.art\.getAttribute\('src'\) !== art\) swapArtwork\(art\);/);
  assert.match(js, /const level = String\(muted \|\| volume === 0 \? 0 : volume < 34 \? 1 : volume < 67 \? 2 : 3\);/);
  assert.match(
    js,
    /page\.animate\(\[\{opacity: 0, transform: coverFlying\(\) \? 'none' : 'translateY\(14px\)'\}, \{opacity: 1, transform: 'none'\}\]/
  );
  assert.match(
    js,
    /if \(!old \|\| motionStill\(\) \|\| typeof old\.animate !== 'function'\) \{ button\.innerHTML = html; return; \}/,
    'no motion: the icon simply changes'
  );
  assert.match(css, /\.ytmls-am-volume-icon\[data-muted="true"\] \.ytmls-slash \{ stroke-dashoffset: 0; \}/);
  assert.match(css, /:is\(\.ytmls-am-btn, \.ytmls-full-transport > button\) > svg \{ grid-area: 1 \/ 1; \}/);
  assert.doesNotMatch(js, /function volumeIcon|speakerLow|speakerMuted/, 'the old volume icons are gone');
});

test('old code gone: the word fill has only the soft-edged way (no step / smooth branches), no settings preview rule', () => {
  const tracking = fs.readFileSync(new URL('../src/content/tracking.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tracking, /mode === "step"|mode === "silky"/);
  assert.match(tracking, /const progress = joinedIn && joinedOut \? raw[\s\S]*?: raw \* raw \* \(3 - 2 \* raw\);/);
  assert.doesNotMatch(
    fs.readFileSync(new URL('../src/content/state.js', import.meta.url), 'utf8'),
    /wordTrackingStyle/
  );
  assert.doesNotMatch(read('popup/popup.css'), /settingsPreview/);
});

test('lighter: the bridge sends less while paused, the song id is parsed only when the address changes, glass surfaces reuse their measured places for a new cover, the title is measured after the frame', () => {
  const bridge = read('page/player-bridge.js');
  const glass = read('page/music-glass.js');
  const shell = read('page/apple-shell.js');
  assert.match(bridge, /timer=setTimeout\(\(\)=>\{timer=null;publish\(\);schedule\(\);\},untilNext\(\)\);/);
  assert.match(
    bridge,
    /const types = \['play', 'playing', 'pause', 'seeked'\];[\s\S]{0,200}for \(const type of types\) media\.addEventListener\(type, publishNow\);/,
    'a play or seek is sent at once'
  );
  assert.match(
    fs.readFileSync(new URL('../src/content/track-info.js', import.meta.url), 'utf8'),
    /if \(href === videoIdHref\) return videoIdFromHref;/
  );
  assert.match(glass, /const known = reuse === true \? surfaceGeometry\.get\(host\) : null;/);
  assert.equal(
    (glass.match(/paintSurfaces\(false, true\);/g) || []).length,
    2,
    'a new cover repaints at the measured places'
  );
  assert.match(glass, /getComputedStyle\(host\)\.visibility === 'hidden'/, 'hidden bars are not painted');
  assert.match(
    shell,
    /requestAnimationFrame\(\(\) => setTimeout\(\(\) => \{\n\s*if \(!inner\.isConnected\) return;\n\s*const over = inner\.scrollWidth - holder\.clientWidth;/
  );
});

test('文字サイズを曲ごとに覚える: a settings switch (off at first), in the backup', () => {
  assert.match(read('popup/popup.html'), /id="fontSizePerSongToggle"/);
  assert.match(
    featureSource('practice'),
    /if\(!practiceGlobal\.fontSizePerSong\)prefs\.fontSize=practiceGlobal\.fontSize;/
  );
});

test('reading/translation note does not push the lyric tool buttons', () => {
  const css = fs.readFileSync(new URL('../extension/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /#ytmls-reading-status \{\n  position: absolute; top: calc\(100% \+ 4px\);/);
  assert.match(css, /#ytmls-tools \{ position: relative; \}/);
});

test('translation note also shows in the menu, as a line under its tiles (和訳 is the last of them)', () => {
  const practice = featureSource('practice');
  assert.match(practice, /showLyricsReadingStatus\(menuOpen\?'':text\);showTranslationMenuNote\(text\);/);
  assert.match(practice, /button\[data-setting="showTranslation"\]'\);[\s\S]{0,400}tile\.after\(note\);/);
  assert.match(practice, /note\.className='ytmls-menu-sub'/);
});

test('page tabs glass covers up to the window top and across, so rows do not show through', () => {
  const css = fs.readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  assert.match(css, /inset: calc\(-1 \* var\(--ytmls-am-top, 64px\)\) -100vw -14px -100vw;/);
});

test('Mac-style search moves in the app through the bridge (no reload that asks to leave)', () => {
  const shell = fs.readFileSync(new URL('../extension/page/apple-shell.js', import.meta.url), 'utf8');
  const bridge = fs.readFileSync(new URL('../extension/page/player-bridge.js', import.meta.url), 'utf8');
  assert.match(bridge, /'yt-navigate'[\s\S]*?function openSearch\(payload\)[\s\S]*?searchEndpoint: \{query\}/);
  assert.match(shell, /bridge\.send\(\{type: 'search', payload: \{id, query: text\}\}\)/);
  // The reload is the last way, after the bridge and the native field.
  const run = shell.slice(shell.indexOf('function runSearch'), shell.indexOf('function guideButton'));
  assert.ok(run.indexOf('bridge.send') > run.indexOf('const byField'));
});

test('Mac-style search: opening an artist from the results quickly is not taken back to the search', () => {
  const src = fs.readFileSync(new URL('../src/apple-shell/sidebar.js', import.meta.url), 'utf8');
  const code = src.slice(src.indexOf('let searchId'), src.indexOf('function guideButton'));
  const run = (landsOn, bridge = true) => {
    const timers = [];
    const typed = [];
    let answer;
    const context = vm.createContext({
      URLSearchParams,
      Event: class {},
      KeyboardEvent: class {},
      location: {href: 'https://m/', pathname: '/', search: '', assign: url => typed.push(url)},
      closeDrawer() {},
      q: () => ({dispatchEvent: () => typed.push('typed')}),
      setTimeout: fn => timers.push(fn),
      bridge: bridge && {
        listen: fn => ((answer = fn), () => {}),
        send: ({payload}) => answer({type: 'search-result', payload: {id: payload.id, ok: true}})
      }
    });
    vm.runInContext(code + "\nrunSearch('歌');", context);
    if (landsOn) Object.assign(context.location, {href: 'https://m' + landsOn, pathname: landsOn});
    while (timers.length) timers.shift()();
    return typed;
  };
  assert.deepEqual(run('/channel/abc'), []);
  assert.deepEqual(run('/channel/abc', false), ['typed', 'typed']);
  // Nothing moved at all: the field, then the reload, are still tried.
  assert.deepEqual(run(null), ['typed', 'typed', '/search?q=%E6%AD%8C']);
});

test('notes over the lyrics do not stay: reading steps wait, results go by themselves; no sideways page', () => {
  const readings = fs.readFileSync(new URL('../src/content/readings.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  assert.match(readings, /showLyricsReadingStatus\('読み仮名を準備中…', \{delay: 800\}\)/);
  assert.match(
    readings,
    /message = '長い行など、一部の読み仮名を省略しました。';\s*\}\s*showLyricsReadingStatus\(message, \{hideAfter: 8000\}\)/
  );
  assert.match(css, /html\.ytmls-am body \{ overflow-x: clip; \}/);
});

test('moving background: the cover average colour under the shapes (no dark gaps at the edges)', () => {
  const shell = fs.readFileSync(new URL('../extension/page/apple-shell.js', import.meta.url), 'utf8');
  assert.match(shell, /layer\.ambientBase = tone\.base \|\| '';/);
  assert.match(
    shell,
    /if \(layer\.ambientBase\) \{ ctx\.fillStyle = layer\.ambientBase; ctx\.fillRect\(0, 0, width, height\); \}/
  );
});

test('全画面で表示 opens without lyrics too, with a note and the playing song name', () => {
  const practice = featureSource('practice');
  assert.match(practice, /if \(!STATE\.enabled \|\| practiceFullscreen \|\| !practiceHasSong\(\)\) return;/);
  assert.match(practice, /if \(full\) full\.disabled = !\(STATE\.enabled && practiceHasSong\(\)\);/);
  assert.match(practice, /main\.textContent='この曲の歌詞はありません'/);
  assert.match(practice, /navigator\.mediaSession\?\.metadata/);
});
