import test from 'node:test';
import vm from 'node:vm';
import assert from './assert.mjs';
import fs from 'node:fs';
import {featureSource} from './sources.mjs';
const read = path => fs.readFileSync(path, 'utf8');

test('lyrics panel fades at the bottom edge too', () => {
  assert.match(
    read('extension/styles/style.css'),
    /#ytmls-list \{[^}]*mask-image: linear-gradient\(to bottom, transparent 0, transparent 4px, #000 56px, #000 calc\(100% - 44px\), transparent 100%\);/
  );
});

test('fullscreen hairline: near the bottom it thickens and a press seeks there', () => {
  const js = read('src/content/fullscreen-now.js');
  assert.match(js, /const hit = fullscreenNowPart\('div', 'ytmls-full-timeline-hit',/);
  assert.match(
    js,
    /return Math\.min\(1, Math\.max\(0, \(event\.clientX - rect\.left\) \/ Math\.max\(1, rect\.width\)\)\);[\s\S]*fullscreenSeekTo\(pointerRatio\(event, hit\)\);/
  );
  assert.match(js, /event\.clientY >= box\.getBoundingClientRect\(\)\.bottom - 48/);
  const css = read('extension/styles/apple-shell.css');
  assert.match(css, /\.ytmls-full-near-bottom > \.ytmls-full-timeline \{\s*opacity: 1;/);
  assert.match(css, /\.ytmls-full-near-bottom > \.ytmls-full-timeline \{ height: 5px; background: #fff; \}/);
});

test('light follows the pointer on the glass, at most one write a frame, not on touch', () => {
  const js = read('src/content/helpful-ui.js');
  assert.match(js, /const SURFACES = '#ytmls-more > \.ytmls-more-menu, #ytmls-tools-pane';/);
  assert.match(js, /if \(!frame\) frame = requestAnimationFrame\(paint\);/);
  assert.match(js, /if \(event\.pointerType === 'touch'\) return;/);
  const css = read('extension/styles/liquid-glass.css');
  assert.match(css, /@property --lg-hot \{ syntax: "<number>"; inherits: false; initial-value: 0; \}/);
  assert.match(
    css,
    /html\.ytmls-extra-motion-disabled :is\(#ytmls-more > \.ytmls-more-menu, #ytmls-tools-pane\)::after \{ display: none; \}/
  );
});

test('timing values roll up or down when they change', () => {
  const js = featureSource('timing');
  assert.match(js, /function rollOffsetText\(el, text\)/);
  assert.match(js, /const from = after > before \? '\.6em' : '-\.6em';/);
  assert.match(js, /if \(menuValue\) rollOffsetText\(menuValue, offsetSummary\);/);
  assert.match(js, /rollOffsetText\(element, now\);/);
});

test('outro: the next song colour seeps in from two corners and fades with the card', () => {
  const js = read('src/content/outro-next.js');
  assert.match(js, /function showOutroTint\(song\)/);
  assert.match(js, /image\.crossOrigin = 'anonymous';/);
  assert.match(js, /function hideOutroNextCards\(\) \{\s*hideOutroTint\(\);/);
  const css = read('extension/styles/lyrics-motion.css');
  assert.match(
    css,
    /\.ytmls-next-tint \{[\s\S]*?position: absolute; inset: 0; z-index: -1;[\s\S]*?mask-composite: intersect;/
  );
  // A colour that adds colour: a near-white or grey cover gives no tint (it washed the background out).
  const start = js.indexOf('function outroTintTone');
  const end = js.indexOf('function hideOutroTint');
  const tone = new Function(js.slice(start, end) + '; return outroTintTone;')();
  assert.equal(tone(250, 250, 250), '');
  assert.equal(tone(20, 20, 25), '');
  assert.equal(tone(240, 200, 215), '206 75 124');
  assert.equal(tone(232, 35, 28), '232 35 28');
  assert.match(css, /\.ytmls-next-tint\.is-on \{ opacity: 1; transition: opacity 7s ease 1s; \}/);
});

test('saved: a check springs in after saving, and on a candidate just chosen by hand', () => {
  const ui = read('src/content/helpful-ui.js');
  assert.match(ui, /function showSavedPop\(text = '保存しました'\)/);
  const panel = featureSource('lyrics-panel');
  assert.ok((panel.match(/showSavedPop\(/g) || []).length >= 3);
  assert.match(
    panel,
    /if \(candidate\.id === justChosenCandidateId\) \{ button\.classList\.add\("ytmls-just-chosen"\); justChosenCandidateId = ""; \}/
  );
  assert.match(read('src/content/readings.js'), /showSavedPop\(\)/);
  assert.match(read('extension/popup/popup.js'), /element\.classList\.add\("is-saved"\)/);
  assert.match(read('extension/popup/popup.css'), /\.is-saved::before \{/);
});

test('top bar: the lyric being sung in place of the artist while the Now Playing page is closed', () => {
  const js = read('extension/page/apple-shell.js');
  assert.match(js, /ui\.lyric\.className = 'ytmls-am-lyric';/);
  assert.match(js, /function updateLcdLyric\(time, duration\)/);
  assert.match(
    js,
    /if \(!root\.classList\.contains\('ytmls-am-page-open'\) && !root\.classList\.contains\('ytmls-fullscreen-open'\)\)/
  );
  assert.match(js, /updateLcdLyric\(time, duration\);/);
  const css = read('extension/styles/apple-shell.css');
  assert.match(css, /\.ytmls-am-lcd\.has-lyric:not\(:hover\) \.ytmls-am-subtitle \{ display: none; \}/);
  assert.match(css, /\.ytmls-am-lcd\.has-lyric:not\(:hover\) \.ytmls-am-lyric \{ display: block; \}/);
});

test('volume tip says what 曲ごとの音量をそろえる does to this song, and stays inside the window', () => {
  const bridge = read('src/content/player-bridge.js');
  assert.match(bridge, /globalThis\.ytmlsSongLevelNote = \(\) => \{/);
  assert.match(bridge, /`この曲は \+\$\{db\.toFixed\(1\)\}dB 上げています`/);
  const js = read('extension/page/apple-shell.js');
  assert.match(js, /level = muted \? '' : String\(globalThis\.ytmlsSongLevelNote\?\.\(\) \|\| ''\);/);
  assert.match(js, /let leftPx = Math\.min\(innerWidth - 8 - half, Math\.max\(8 \+ half, x\)\);/);
});

test('the outro next-song card plays that song when pressed (or Enter / Space)', () => {
  const js = read('src/content/outro-next.js');
  assert.match(js, /function playOutroNextNow\(\)/);
  assert.match(js, /if \(controls\?\.transport\?\.next\) \{ controls\.transport\.next\(\); return; \}/);
  assert.match(js, /document\.querySelector\('ytmusic-player-bar \.next-button'\)\?\.click\(\);/);
  assert.match(js, /card\.setAttribute\?\.\('role', 'button'\);/);
  assert.match(js, /if \(event\.key !== 'Enter' && event\.key !== ' '\) return;/);
  assert.match(
    read('extension/styles/lyrics-motion.css'),
    /\.ytmls-outro-next\.is-on:not\(\.is-leaving\) \{ pointer-events: auto; cursor: pointer; \}/
  );
});

test('a song without lyrics gets the next-song card in its last 20 seconds (without dimming the panel)', () => {
  const js = read('src/content/outro-next.js');
  assert.match(js, /const NO_LYRICS_OUTRO_SECONDS = 20;/);
  assert.match(js, /STATE\.lines\?\.length \? LYRICS_END_SECONDS : NO_LYRICS_OUTRO_SECONDS/);
  assert.match(js, /duration > 40 && Number\.isFinite\(time\) && time >= duration - seconds && time < duration/);
  assert.doesNotMatch(
    js.slice(js.indexOf('function checkSongEnd'), js.indexOf('// ---------- 次の曲までのカウントダウンバー')),
    /setLyricsOutro|dataset\.outro/
  );
  assert.match(read('src/content/main.js'), /tickPart\("checkSongEnd", checkSongEnd\)/);
});

test('when the song changes to the outro card song, its cover takes off at once and grows into the big cover', () => {
  const js = read('src/content/outro-next.js');
  assert.match(js, /function startOutroCoverFlight\(videoId\)/);
  assert.match(js, /if \(outroFlownVideoId === videoId && performance\.now\(\) - outroFlownAt < 8000\) return;/);
  // From the card itself (its cover leaves it), or the place noted as it went (up to 3 s).
  assert.match(js, /if \(from\.img\?\.isConnected && !from\.stays\) from\.img\.style\.visibility = 'hidden';/);
  assert.match(js, /performance\.now\(\) - noted\.at < 3000/);
  // The big cover fades out under the copy; the copy gives way once the new picture is there.
  assert.match(js, /style\.setProperty\('opacity', '0', 'important'\);/);
  assert.match(
    js,
    /const isNew = src !== startSrc \|\| outroPicture\(src\) === outroPicture\(from\.src\);\s*const changed = src && isNew && target\.img\.complete && target\.img\.naturalWidth;\s*if \(!changed && performance\.now\(\) - landedAt <= 1200\)/
  );
  // The page may have changed its cover before the flight: the same picture at any size counts.
  const code = js.slice(js.indexOf('function outroPicture'), js.indexOf('function startOutroCoverFlight'));
  const picture = vm.runInNewContext(`${code}; outroPicture`);
  const google = 'https://lh3.googleusercontent.com/Ab_c-1';
  assert.equal(picture(`${google}=w60-h60-l90-rj`), picture(`${google}=w544-h544-l90-rj`));
  assert.notEqual(picture(`${google}=w60-h60`), picture('https://lh3.googleusercontent.com/Zz=w60-h60'));
  const video = id => `https://i.ytimg.com/vi/${id}/`;
  assert.equal(picture(`${video('AAA')}default.jpg?x=1`), picture(`${video('AAA')}hq720.jpg`));
  assert.notEqual(picture(`${video('AAA')}default.jpg`), picture(`${video('BBB')}default.jpg`));
  // The 0.3 s tick starts one only for the song playing now, and only as it begins.
  const tick = js.slice(js.indexOf('function checkOutroCoverFlight'), js.indexOf('let outroFlownVideoId'));
  const flown = (videoId, currentTime) => {
    const started = [];
    const context = {performance: {now: () => 1000}, STATE: {playerSnapshot: {videoId, currentTime}}, started};
    vm.runInNewContext(
      `let outroCoverFlight = {videoId: 'A', at: 500};
       const startOutroCoverFlight = id => started.push(id);
       ${tick}; checkOutroCoverFlight();`,
      context
    );
    return started.join();
  };
  assert.equal(flown('A', 0.2), 'A');
  assert.equal(flown('A', 2.4), '');
  assert.equal(flown('B', 0.2), '');
  // Skipped on during a flight: the copy of the song that is over goes at once.
  assert.match(js, /outroFlightRunning\.videoId !== videoId\) outroFlightRunning\.finish\(\);/);
  assert.match(js, /preloadOutroLargeCover\(song\.art\)/);
  assert.match(js, /if \(typeof playerFeedbackEnabled === 'function' && !playerFeedbackEnabled\(\)\) return;/);
  assert.match(js, /if \(!player \|\| player\.hasAttribute\('video-mode'\)\) return null;/);
  // Started from the player snapshots the moment the song changes (not the 0.3 s tick only).
  assert.match(
    read('src/content/player-bridge.js'),
    /if \(videoId && previousId && videoId !== previousId && typeof startOutroCoverFlight === "function"\)/
  );
});

test('the outro cover flight moves only transform (smooth even while the page is busy with the new song)', () => {
  const js = read('src/content/outro-next.js');
  const start = js.indexOf('const flight = ghost.animate(');
  const end = js.indexOf('{duration: 640', start);
  const frames = js.slice(start, end);
  assert.match(frames, /transform:/);
  assert.doesNotMatch(frames, /borderRadius|boxShadow/);
  assert.match(js, /image\.decode\?\.\(\)\.catch\(\(\) => \{\}\);/);
});

test('the outro cover flight follows the switch of the animations', () => {
  const js = read('src/content/outro-next.js');
  const start = js.slice(js.indexOf('function startOutroCoverFlight'));
  assert.match(start.slice(0, 1600), /playerFeedbackEnabled\(\)/);
  assert.match(read('src/content/player-motion.js'), /!root\.classList\.contains\('ytmls-extra-motion-disabled'\)/);
});

test('review 16: a fading tint is not reused, the same song flies again later, the toolbar lyric follows the page at once', () => {
  assert.match(
    read('src/content/outro-next.js'),
    /host\.querySelector\(':scope > \.ytmls-next-tint:not\(\.is-leaving\)'\)/
  );
  assert.match(
    read('extension/page/apple-shell.js'),
    /root\.classList\.toggle\('ytmls-am-page-open', open\);[\s\S]{0,700}?fitPlayerLook\(\);\s*\}\s*\/\/[^\n]*\n\s*try \{ updateProgress\(\); \} catch \(_\) \{\}/
  );
  assert.match(read('docs/PRIVACY.md'), /次の曲のジャケットの大きいサイズ/);
});

test('review 16: a song without lyrics retries its card, and the fullscreen view opened in its outro gets one', () => {
  assert.match(
    read('src/content/outro-next.js'),
    /if \(outroRepeatMode\(\) === outroRepeatSeen && performance\.now\(\) - outroNextTriedAt < 1000\) return;/
  );
});

test('fullscreen, a song without lyrics: with the controls faded, the artwork comes down and the note comes up to meet in the middle', () => {
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /\.ytmls-full-idle \.ytmls-full-now > \.ytmls-full-head \{\s*transform: translateY\(var\(--ytmls-idle-shift, 0px\)\);/
  );
  assert.match(
    css,
    /\.ytmls-full-idle\[data-no-lyrics="true"\] > \.ytmls-full-list \{\s*transform: translateY\(calc\(-1 \* var\(--ytmls-note-shift, 0px\)\)\);/
  );
  assert.match(
    read('src/content/fullscreen-now.js'),
    /const up = list \? list\.offsetTop - to - down - 22 : 0;[\s\S]{0,120}setProperty\('--ytmls-note-shift'/
  );
});

test("review 19: turning the extension off in an outro takes the card and its colour away; no card from the last song's leftover time", () => {
  assert.match(read('src/content/settings.js'), /else if \(typeof endNextSong === "function"\) endNextSong\(\);/);
  assert.match(
    read('src/content/outro-next.js'),
    /const settled = performance\.now\(\) - songEndIdSince > 3000;[\s\S]*songEndNear =\s*settled &&/
  );
});

test('fullscreen: Space presses the menu rows and the next-song card when reached with the keyboard', () => {
  assert.match(
    read('src/content/practice.js'),
    /if \(target\?\.matches\?\.\(':focus-visible'\) && target\.closest\('#ytmls-more, \.ytmls-outro-next, \.ytmls-full-video, \.ytmls-full-queue, \.ytmls-full-queue-edge'\)\) return;/
  );
});

test('the cover flight into and out of the fullscreen view moves only transform and opacity', () => {
  const text = read('src/content/practice-fullscreen.js');
  const fly = text.slice(text.indexOf('function flyPracticeCover'));
  assert.match(
    fly,
    /run\(shadow, \{transform: away, opacity: 0\}, \{transform: 'none', opacity: 1\}\);\s*const flight = run\(ghost, \{transform: away\}, \{transform: 'none'\}\);/
  );
  assert.match(fly, /ghost\.remove\(\);\s*shadow\.remove\(\);/);
});

test('closing the Now Playing page: ready before the press, no glass blur while it moves, moving at once', () => {
  assert.match(
    read('src/apple-shell/toolbar.js'),
    /addEventListener\('pointerenter', \(\) => \{ if \(playerPageOpen\(\)\) readyBehind\(\); \}\)/
  );
  assert.match(
    read('src/apple-shell/now-playing.js'),
    /Promise\.race\(\[readyBehind\(\), new Promise\(resolve => setTimeout\(resolve, 100\)\)\]\)/
  );
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /html\.ytmls-am:not\(\.ytmls-am-page-open, \.ytmls-am-page-moving\) :is\(\.ytmls-am-capsule[^{]*\{\s*backdrop-filter: blur\(20px\)/
  );
  assert.match(css, /opacity 190ms ease-out, visibility 0s linear 300ms !important/);
});

test('fullscreen idle: only the mouse near the artwork and controls, a finger or a key brings them back', () => {
  const src = read('src/content/fullscreen-now.js');
  const start = src.indexOf('function fadeFullscreenControlsWhenStill');
  const handlers = {};
  const timers = [];
  const classes = new Set();
  let art = {left: 80, top: 40, right: 600, bottom: 560};
  const box = {
    isConnected: true,
    nowSeeking: () => false,
    classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      remove: (...names) => names.forEach(name => classes.delete(name))
    },
    addEventListener: (type, run) => (handlers[type] = run),
    inUse: null,
    on: null,
    querySelector: selector =>
      selector.includes(':hover') && box.on
        ? selector.includes(box.on)
          ? {}
          : null
        : selector === '.ytmls-full-now'
          ? {
              // The bar at the bottom, and the artwork above it, outside its box.
              getBoundingClientRect: () => ({left: 80, top: 750, right: 1300, bottom: 850})
            }
          : selector === '.ytmls-full-cover'
            ? {getBoundingClientRect: () => art}
            : selector === '.ytmls-full-list'
              ? {getBoundingClientRect: () => ({left: 700, top: 0, right: 1350, bottom: 900})}
              : box.inUse
  };
  const c = vm.createContext({setTimeout: run => timers.push(run), clearTimeout() {}});
  vm.runInContext(src.slice(start, src.indexOf('\n}\n', start) + 3), c);
  c.fadeFullscreenControlsWhenStill(box);
  const still = () => {
    box.wakeControls();
    timers.at(-1)();
    assert.deepEqual([...classes], ['ytmls-full-idle']);
  };
  still();
  for (const type of ['pointermove', 'pointerdown', 'wheel']) {
    handlers[type]({clientX: 1000, clientY: 400, pointerType: 'mouse'});
    assert.deepEqual([...classes], ['ytmls-full-idle', 'ytmls-full-pointer'], type + ' over the lyrics');
  }
  box.inUse = {};
  timers.at(-1)();
  assert.ok(classes.has('ytmls-full-pointer'), 'resting on the menu keeps the pointer');
  box.inUse = null;
  timers.at(-1)();
  assert.deepEqual([...classes], ['ytmls-full-idle'], 'still again: no pointer');
  handlers.pointermove({clientX: 640, clientY: 400, pointerType: 'mouse'});
  assert.equal(classes.size, 0, 'near the artwork');
  still();
  handlers.pointerdown({clientX: 1000, clientY: 400, pointerType: 'touch'});
  assert.equal(classes.size, 0, 'a finger');
  still();
  handlers.keydown({});
  assert.equal(classes.size, 0, 'a key');
  // Melted into the window (再生画面の形：溶かす) the artwork goes on under the lyrics: only up to them.
  art = {left: 0, top: 0, right: 860, bottom: 900};
  still();
  handlers.pointermove({clientX: 830, clientY: 400, pointerType: 'mouse'});
  assert.deepEqual([...classes], ['ytmls-full-idle', 'ytmls-full-pointer'], 'over the lyrics');
  handlers.pointermove({clientX: 300, clientY: 400, pointerType: 'mouse'});
  assert.equal(classes.size, 0, 'over the melted artwork');
  // Pressed open on the page's artwork, the pointer stays on the view's own: it is no control.
  const rest = (selector, faded) => {
    box.on = selector;
    box.wakeControls();
    timers.at(-1)();
    assert.equal(classes.has('ytmls-full-idle'), faded, selector);
  };
  rest('.ytmls-full-now', false);
  // Beside or on the corners' buttons, or focus left on them, is no use either: they stayed for good.
  rest('.ytmls-full-corner', true);
  box.on = null;
  box.moreMenu = {open: true};
  box.wakeControls();
  timers.at(-1)();
  assert.ok(!classes.has('ytmls-full-idle'), 'the "…" menu open');
  box.moreMenu.open = false;
  box.querySelector = selector => (/full-(now|cover):hover/.test(selector) && !/size/.test(selector) ? {} : null);
  rest('the artwork', true);
});

test('fullscreen corners (A−/A+, "…", ×): 3 still seconds and they go, wherever the pointer or the focus rests', () => {
  const src = read('src/content/practice-fullscreen.js');
  const start = src.indexOf('  const stirred = () => {');
  const handlers = {};
  let timer = null;
  const box = {
    dataset: {},
    isConnected: true,
    moreMenu: {open: false},
    addEventListener: (type, run) => (handlers[type] = run)
  };
  const c = vm.createContext({box, setTimeout: run => (timer = run), clearTimeout: () => (timer = null)});
  vm.runInContext(src.slice(start, src.indexOf('\n  stirred();', start)) + '\nstirred();', c);
  timer();
  assert.equal(box.dataset.still, 'true');
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin']) {
    handlers[type]();
    assert.equal(box.dataset.still, undefined, type + ' brings them back');
    timer();
    assert.equal(box.dataset.still, 'true');
  }
  handlers.pointerdown();
  box.moreMenu.open = true;
  timer();
  assert.equal(box.dataset.still, undefined, 'not under the open menu');
  box.moreMenu.open = false;
  timer();
  assert.equal(box.dataset.still, 'true', 'once it is closed');
  box.inert = true;
  handlers.keydown();
  assert.equal(timer, null, 'closing: no timer goes on');
  assert.match(src, /clearTimeout\(box\.stillTimerCorners \|\| 0\);/);
  const css = read('extension/styles/style.css');
  assert.match(css, /data-still='true'\] :is\(\.ytmls-full-corner, \.ytmls-full-size\) \{\s*--show: 0;/);
});

test('Escape on the closed "…" button goes on to what is behind it (fullscreen could not be closed)', () => {
  assert.match(
    read('src/content/lyrics-panel-build.js'),
    /if \(event\.key === 'Escape' && more\.open && more\.dataset\.closing !== 'true'\) \{/
  );
});

test('position and volume sliders: only the main button, and a drag broken off does not move the song', () => {
  const full = read('src/content/fullscreen-now.js');
  const bar = read('src/apple-shell/now-playing.js');
  const volume = read('src/apple-shell/controls.js');
  assert.match(full, /progress\.addEventListener\('pointerdown', event => \{\s*if \(event\.button !== 0\) return;/);
  assert.match(bar, /ui\.progress\.addEventListener\('pointerdown',[\s\S]{0,90}if \(event\.button !== 0\) return;/);
  assert.match(volume, /slider\.addEventListener\('pointerdown', event => \{\s*if \(event\.button !== 0\) return;/);
  assert.match(
    full,
    /if \(event\.type === 'pointercancel'\) updateFullscreenNowPlaying\(box\);\s*else fullscreenSeekTo\(/
  );
  assert.match(
    bar,
    /if \(event\.type === 'pointercancel' \|\| barMoved\(ui\.progress, held\)\) \{\s*updateProgress\(\);\s*hideTip\(\);\s*return;/
  );
});

test('fullscreen: the artwork is kept below the text size buttons where the two meet; no storage bar on the backup page', () => {
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /\[data-look\] \{\s*[^}]*--ytmls-full-art: min\(var\(--ytmls-full-col\), 100vh - 392px - var\(--ytmls-full-big, 0px\), 680px\);[\s\S]*\[data-look\] \.ytmls-full-head > \.ytmls-full-cover \{[^}]*width: var\(--ytmls-full-art\);/
  );
  // It looked like storage nearly full (it was the songs' share of what is stored).
  assert.doesNotMatch(read('extension/backup/backup.html'), /meter|storageUsage/);
});
