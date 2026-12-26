import test from 'node:test';
import assert, {hasCode} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource} from './sources.mjs';
const source = fs.readFileSync(new URL('../src/content/glass-morph.js', import.meta.url), 'utf8');
const rect = (left, top, width, height) => ({left, top, width, height, right: left + width, bottom: top + height});

function morph({motion = true} = {}) {
  const animations = [];
  const fakeAnimation = () => {
    let resolve;
    const a = {
      finished: new Promise(r => {
        resolve = r;
      }),
      cancel() {
        a.cancelled = true;
        resolve();
      },
      finish: () => resolve()
    };
    animations.push(a);
    return a;
  };
  const child = () => ({
    animate: (k, o) => Object.assign(fakeAnimation(), {keyframes: k, options: o}),
    getAnimations: () => []
  });
  const el = {
    dataset: {},
    children: [child(), child()],
    getBoundingClientRect: () => rect(1080, 175, 288, 520),
    animate(keyframes, options) {
      const a = fakeAnimation();
      a.keyframes = keyframes;
      a.options = options;
      this.last = a;
      return a;
    }
  };
  const c = vm.createContext({
    playerFeedbackEnabled: () => motion,
    getComputedStyle: () => ({borderTopLeftRadius: '22px'})
  });
  vm.runInContext(source, c);
  return {c, el, animations};
}

test('a surface below its button starts as the button capsule at its top edge', () => {
  const {c} = morph();
  const start = c.glassMorphStart(rect(1080, 175, 288, 520), rect(1290, 134, 78, 32));
  assert.equal(start.inset, 'inset(0px 0px 488px 210px round 16px)');
  assert.deepEqual([start.dx, start.dy], [0, -41]);
  const above = c.glassMorphStart(rect(286, 283, 330, 540), rect(390, 836, 120, 36));
  assert.match(above.inset, /^inset\(504px /, 'a popover above its button grows from its bottom edge');
});

test('opening grows from the button on a spring; contents fade in', async () => {
  const h = morph();
  const anchor = {isConnected: true, getBoundingClientRect: () => rect(1290, 134, 78, 32)};
  h.c.glassMorph(h.el, anchor);
  const a = h.el.last;
  assert.match(a.keyframes[0].clipPath, /round 16px\)$/);
  assert.equal(a.keyframes.at(-1).clipPath, 'inset(-48px -48px -48px -48px round 70px)', 'room for the shadow');
  assert.equal(a.keyframes[0].opacity, 0);
  assert.match(a.options.easing, /^linear\(0, .*, 1\)$/);
  assert.ok(
    a.options.easing.split(',').some(v => Number(v.replace(/[^\d.]/g, '')) > 1.02),
    'overshoots a little'
  );
  assert.equal(h.el.dataset.morphing, 'opening');
  a.finish();
  await a.finished;
  await null;
  assert.equal(h.el.dataset.morphing, undefined);
});

test('closing shrinks back and only then runs the hide', async () => {
  const h = morph();
  const anchor = {isConnected: true, getBoundingClientRect: () => rect(1290, 134, 78, 32)};
  let hidden = false;
  h.c.glassMorph(h.el, anchor, {
    closing: true,
    onDone: () => {
      hidden = true;
    }
  });
  assert.equal(hidden, false);
  const last = h.el.last.keyframes.at(-1);
  assert.equal(last.clipPath, h.c.glassMorphStart(h.el.getBoundingClientRect(), anchor.getBoundingClientRect()).inset);
  assert.equal(last.opacity, 0, 'melts into the button');
  assert.match(h.el.last.keyframes[0].clipPath, /^inset\(-48px/, 'the shadow is not cut off when closing starts');
  assert.match(h.el.last.options.easing, /^cubic-bezier\(\.25, \.8/, 'fast first, then eases into the button');
  h.el.last.finish();
  await h.el.last.finished;
  await null;
  assert.equal(hidden, true);
});

test('reopening during a close cancels the hide', async () => {
  const h = morph();
  const anchor = {isConnected: true, getBoundingClientRect: () => rect(1290, 134, 78, 32)};
  let hidden = false;
  h.c.glassMorph(h.el, anchor, {
    closing: true,
    onDone: () => {
      hidden = true;
    }
  });
  const closing = h.el.last;
  h.c.glassMorph(h.el, anchor);
  await closing.finished;
  await null;
  assert.equal(closing.cancelled, true);
  assert.equal(hidden, false);
});

test('without motion it opens and closes at once; the spring is a linear() curve', () => {
  const still = morph({motion: false});
  let hidden = false;
  assert.equal(
    still.c.glassMorph(
      still.el,
      {isConnected: true, getBoundingClientRect: () => rect(0, 0, 10, 10)},
      {
        closing: true,
        onDone: () => {
          hidden = true;
        }
      }
    ),
    null
  );
  assert.equal(hidden, true);
  assert.match(still.c.glassMorphEasing(), /^linear\(0, /);
});

test('tool panes close by hand into their button, lifted over the lyrics; switching panes stays instant', () => {
  const panel = featureSource('lyrics-panel');
  const close = panel.slice(
    panel.indexOf('const closeToolPaneByHand'),
    panel.indexOf('lyricsToolsPaneEl.addEventListener("click"')
  );
  assert.match(close, /const unlift = liftPane\(pane\);/, 'out of the layout while it shrinks');
  // At the size and place it had: a width in % from the style sheets must not win once it is lifted.
  const resize = fs.readFileSync('src/content/pane-resize.js', 'utf8');
  const set = {};
  const pane = {
    offsetParent: {},
    offsetTop: 134,
    offsetLeft: 12,
    offsetWidth: 951,
    offsetHeight: 99,
    style: {
      setProperty: (key, value, priority) => (set[key] = `${value} ${priority}`),
      removeProperty: key => delete set[key]
    }
  };
  const lift = new Function(`${resize.match(/const PANE_LIFT_KEYS[\s\S]*?\n\}\n/)[0]}; return liftPane;`)();
  const unlift = lift(pane);
  assert.equal(set.position, 'absolute important');
  assert.equal(set.width, '951px important');
  assert.equal(set.left, '12px important');
  assert.equal(set.margin, '0 important');
  unlift();
  assert.deepEqual(Object.keys(set), [], 'and nothing of it is left after');
  // タイミング調整 is one of these panes: lifted too, and the lyrics slide with it.
  const timing = fs.readFileSync('src/content/timing-popover.js', 'utf8');
  assert.match(timing, /settle = liftPane\(popover\);/);
  assert.match(timing, /watchPaneMorph\(pop\);/);
  assert.match(close, /closing: true/);
  assert.match(
    close,
    /if \(lyricsToolsPaneMode === mode\) closeLyricsToolsPane\(\);/,
    'a pane opened meanwhile is kept'
  );
  assert.match(
    panel,
    /event\.target\.closest\?\.\("\.ytmls-tools-close, \.ytmls-pane-x"\)/,
    '閉じる buttons and the ×'
  );
  assert.match(panel, /#ytmls-tools > \.ytmls-tool-button\[aria-pressed='true'\]/, 'the same button again');
  assert.match(
    panel,
    /event\.key !== "Escape" \|\| event\.isComposing \|\| event\.keyCode === 229/,
    'Escape, but not during IME conversion'
  );
  assert.match(
    panel,
    /if \(lyricsToolsPaneUnsaved\?\.\(\)\) \{[\s\S]{0,260}return;\s*\}\s*if \(!closeToolPaneByHand\(\)/,
    'nor with something typed and not saved'
  );
  assert.match(panel, /lyricsToolsPaneUnsaved = \(\) => textarea\.value !== opened;/);
  assert.match(
    fs.readFileSync('src/content/readings.js', 'utf8'),
    /lyricsToolsPaneUnsaved = \(\) => drafts\.size > 0;/
  );
  assert.match(
    panel,
    /if \(list && CSS\.supports\("selector\(:open\)"\) && list\.matches\(":open"\)\) return;/,
    'an open list of choices takes Escape first'
  );
  assert.match(panel, /onCancel: unlift/, 'an interrupted close puts the pane back in the layout');
  assert.match(
    panel,
    /dataset\.morphing === "closing" && typeof stopGlassMorph === "function"\) stopGlassMorph\(lyricsToolsPaneEl\)/,
    'another pane opening stops the shrink'
  );
});

test('fullscreen lyrics fade in and out with opacity and transform only (no clip or blur animation)', () => {
  const practice = featureSource('practice');
  const open = practice.slice(
    practice.indexOf('function openPracticeFullscreen'),
    practice.indexOf('function updatePracticeFullscreenHeader')
  );
  const close = practice.slice(
    practice.indexOf('function closePracticeFullscreen'),
    practice.indexOf('function paintPracticeBackground')
  );
  for (const part of [open, close]) {
    assert.doesNotMatch(part, /glassMorph\(|filter:'blur|requestFullscreen/);
    assert.match(part, /box\.animate\(\[\{opacity:[01],transform:/);
  }
});

test('the older fade-in animations do not run on top of the morph', () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /#ytmls-panel #ytmls-tools-pane:not\(\[hidden\]\), #ytmls-track-offset-popover:not\(\[hidden\]\), html #ytmls-more\[open\] > \.ytmls-more-menu \{ animation: none !important; \}/
  );
});

test('an interrupted morph runs its onCancel cleanup, measures without its offset, and leaves other animations alone', async () => {
  const h = morph();
  const anchor = {isConnected: true, getBoundingClientRect: () => rect(1290, 134, 78, 32)};
  // While a morph runs, the surface reads as shifted by its transform.
  h.el.getBoundingClientRect = () => (h.el.glassMorphRun ? rect(1200, 140, 288, 520) : rect(1080, 175, 288, 520));
  const foreign = {
    cancelled: false,
    cancel() {
      this.cancelled = true;
    }
  };
  h.el.children[0].getAnimations = () => [foreign];
  let cancelled = 0;
  let hidden = false;
  h.c.glassMorph(h.el, anchor, {
    closing: true,
    onDone: () => {
      hidden = true;
    },
    onCancel: () => {
      cancelled++;
    }
  });
  const closing = h.el.last;
  h.c.glassMorph(h.el, anchor);
  assert.equal(cancelled, 1, 'cleanup of the interrupted close runs');
  assert.equal(closing.cancelled, true);
  assert.equal(foreign.cancelled, false, 'a CSS animation on a child keeps running');
  const expected = h.c.glassMorphStart(rect(1080, 175, 288, 520), anchor.getBoundingClientRect());
  assert.equal(h.el.last.keyframes[0].clipPath, expected.inset, 'measured after stopping the old transform');
  await closing.finished;
  await null;
  assert.equal(hidden, false);
  assert.equal(h.c.stopGlassMorph(h.el), true);
  assert.equal(h.el.dataset.morphing, undefined);
});

test('the timing popover counts as closed while it shrinks', () => {
  const timing = featureSource('timing');
  assert.match(
    timing,
    /function trackTimingPopoverOpen\(\) \{\s*return Boolean\(trackTimingPopoverEl && !trackTimingPopoverEl\.hidden && trackTimingPopoverEl\.dataset\.morphing !== 'closing'\);/
  );
  for (const where of [
    'function positionTrackTimingPopover() {\n    if (!trackTimingPopoverOpen()) return;',
    "document.addEventListener('click', event => {\n      if (!trackTimingPopoverOpen()) return;"
  ]) {
    assert.ok(hasCode(timing, where), where);
  }
  assert.match(
    timing,
    /function closeTrackTimingPopover\(\) \{\s*if \(trackTimingPopoverEl\?\.dataset\.morphing === 'closing'\) return;/,
    'a second close does not restart the shrink'
  );
  assert.match(timing, /onCancel: settle/, 'reopening during the shrink makes it clickable again');
});

test('every tool pane closes from a round × at its top right; the bottom 閉じる buttons are hidden', () => {
  const panel = featureSource('lyrics-panel');
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(panel, /const paneX = panelButton\("", "", "ytmls-pane-x", \(\) => closeLyricsToolsPane\(\)\);/);
  assert.match(
    panel,
    /if \(lyricsToolsPaneEl\.firstElementChild && paneX\.parentNode !== lyricsToolsPaneEl\) lyricsToolsPaneEl\.prepend\(paneX\);/
  );
  assert.match(css, /#ytmls-tools-pane \[data-pane-close="true"\] \{ display: none !important; \}/);
});

test('設定 in the lyrics menu opens the settings page in the middle of YouTube Music', () => {
  const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const overlay = read('src/content/settings-overlay.js');
  const panel = featureSource('lyrics-panel');
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.match(
    panel,
    /panelButton\("設定", "gear", "ytmls-tool-button", \(\) => \{ closeMoreMenu\(more\); openSettingsOverlay\(\); \}\);/
  );
  assert.match(overlay, /chrome\.runtime\.getURL\('popup\/popup\.html\?embedded=1'\)/);
  assert.match(overlay, /event\.origin === origin && event\.data && event\.data\.type === 'ytmls-settings-close'/);
  // Only the settings page and the backup page inside it, and only for YouTube Music.
  assert.deepEqual(manifest.web_accessible_resources, [
    {resources: ['popup/popup.html', 'backup/backup.html'], matches: ['https://music.youtube.com/*']}
  ]);
  assert.match(read('extension/popup/popup.html'), /<script src="popup-embed\.js"><\/script>/);
});

test('contents come in out of a blur on opening, and blur away on closing', () => {
  const anchor = {isConnected: true, getBoundingClientRect: () => rect(1290, 134, 78, 32)};
  const open = morph();
  open.c.glassMorph(open.el, anchor);
  const fadeIn = open.animations.find(a => a.keyframes && a.keyframes[0].opacity === 0 && a !== open.el.last);
  assert.equal(fadeIn.keyframes[0].filter, 'blur(8px)');
  assert.equal(fadeIn.keyframes.at(-1).filter, 'blur(0px)', 'sharp once open');
  assert.equal(fadeIn.options.fill, 'none', 'nothing left on the contents afterwards');
  const close = morph();
  close.c.glassMorph(close.el, anchor, {closing: true});
  const fadeOut = close.animations.find(a => a.keyframes && a.keyframes[0].opacity === 1 && a !== close.el.last);
  assert.equal(fadeOut.keyframes.at(-1).filter, 'blur(8px)');
  const still = morph({motion: false});
  still.c.glassMorph(still.el, anchor);
  assert.equal(still.animations.length, 0, 'no blur without motion');
});
