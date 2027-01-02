import test from 'node:test';
import assert, {countCode, hasCode} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource} from './sources.mjs';
const read = name => fs.readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');

function lensHarness(supported) {
  const byId = {};
  const classes = new Set();
  let observer;
  const node = tag => ({
    tag,
    attrs: {},
    children: [],
    style: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
      if (k === 'id') this.id = v;
    },
    append(...c) {
      this.children.push(...c);
    }
  });
  const documentElement = {
    classList: {add: c => classes.add(c), contains: c => classes.has(c)},
    append(el) {
      byId[el.id] = el;
    }
  };
  const document = {documentElement, createElementNS: (ns, tag) => node(tag), getElementById: id => byId[id] || null};
  const window = {};
  vm.runInNewContext(read('page/liquid-glass.js'), {
    window,
    document,
    CSS: {supports: () => supported},
    MutationObserver: class {
      constructor(fn) {
        observer = fn;
      }
      observe() {}
    }
  });
  return {
    byId,
    classes,
    reinstall: () => {
      delete byId['ytmls-lg-filters'];
      observer();
    },
    pageRewritesClasses: () => {
      classes.clear();
      observer();
    }
  };
}

test('Liquid Glass installs the lens filters once and puts them back when the page removes them', () => {
  const h = lensHarness(true);
  const svg = h.byId['ytmls-lg-filters'];
  assert.ok(svg);
  assert.deepEqual(
    svg.children.map(f => f.id),
    ['ytmls-lg-lens', 'ytmls-lg-lens-drop']
  );
  for (const filter of svg.children) {
    assert.equal(filter.attrs.primitiveUnits, 'objectBoundingBox');
    assert.equal(filter.children[0].tag, 'feImage');
    assert.match(filter.children[0].attrs.href, /^data:image\/svg\+xml,/);
    assert.ok(filter.children.some(c => c.tag === 'feDisplacementMap'));
  }
  const [surface, drop] = svg.children;
  assert.equal(
    drop.children.length,
    2,
    'the drag drop bends once: no color split (it tore the labels into rainbow colors)'
  );
  assert.equal(surface.children.length, 2, 'menus bend once: cheap over large areas');
  const map = decodeURIComponent(surface.children[0].attrs.href);
  assert.match(map, /fill="#808000" fill-opacity="1" filter="url\(#b\)"/, 'the middle stays straight');
  const dropMap = decodeURIComponent(drop.children[0].attrs.href);
  assert.match(
    dropMap,
    /fill="#808000" fill-opacity="1"/,
    'the middle of the drop stays flat, so labels under it stay clean'
  );
  assert.match(dropMap, /stop-color="#00b900"/, 'with a weaker vertical bend for its wide shape');
  assert.ok(h.classes.has('ytmls-lg-lens'));
  h.reinstall();
  assert.ok(h.byId['ytmls-lg-filters'], 'reinstalled');
  h.pageRewritesClasses();
  assert.ok(h.classes.has('ytmls-lg-lens'), 'the class comes back when the page rewrites <html> classes');
  const unsupported = lensHarness(false);
  assert.equal(unsupported.byId['ytmls-lg-filters'], undefined);
  assert.equal(unsupported.classes.size, 0, 'plain blur stays when the browser cannot use the lens');
});

test('Liquid Glass styles load last and fall back to solid surfaces', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const last = manifest.content_scripts.at(-1);
  assert.equal(last.css.at(-1), 'styles/liquid-glass.css');
  assert.ok(last.js.includes('page/liquid-glass.js'));
  const css = read('styles/liquid-glass.css');
  const lensRules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) =>
    body.includes('url(#ytmls-lg-lens')
  );
  assert.ok(lensRules.length >= 1, 'the drag drop keeps its lens');
  for (const [, selector] of lensRules) {
    assert.match(selector.trim(), /^html\.ytmls-lg-lens /, 'lens only after the filters exist');
  }
  assert.match(
    css,
    /@media \(prefers-reduced-transparency: reduce\) \{\s*:is\([^{]+\{\s*--lg-fill: var\(--lg-fill-solid\);\s*--lg-pill-fill: linear-gradient\(var\(--lg-fill-solid\), var\(--lg-fill-solid\)\);\s*backdrop-filter: none !important;/
  );
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(css, /#ytmls-reading-edit/, 'that id is the menu button, not a surface');
});

test('the settings page has one stylesheet: no layers undoing each other, no rules for parts that are gone', () => {
  const html = read('popup/popup.html');
  const css = read('popup/popup.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(
    [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" ?\/?>/g)].map(m => m[1]),
    ['popup.css']
  );
  assert.doesNotMatch(html, /<style/);
  assert.match(css, /input:checked \+ \.slider \{ background: #34c759; \}/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  // Every class and id it styles is on the page or made by one of the page's scripts.
  const page =
    html +
    [...html.matchAll(/<script src="([^"]+)">/g)]
      .map(m => read(new URL(m[1], 'x:/popup/').pathname.slice(1)))
      .join('\n');
  const names = new Set(
    [...css.replace(/url\("[^"]*"\)/g, '').matchAll(/([.#])([A-Za-z][\w-]*)(?=[^{};]*\{)/g)].map(m => m[2])
  );
  assert.ok(names.size > 60);
  assert.deepEqual(
    [...names].filter(name => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(page)),
    []
  );
  // !important only where it has a job: hidden, the focus ring, reduced motion / transparency, the glide.
  // On ordinary parts it beat 「動きを減らす」, so buttons and switches kept moving.
  const strong = [...css.matchAll(/([^{}]*)\{([^{}]*!important[^{}]*)\}/g)].map(rule => ({
    selector: rule[1].trim(),
    body: rule[2].trim(),
    media: css.slice(0, rule.index).match(/@media ([^{]*)\{(?:[^{}]*\{[^{}]*\})*[^{}]*$/)?.[1] || ''
  }));
  assert.ok(strong.length > 3);
  assert.deepEqual(
    strong.filter(
      ({selector, body, media}) =>
        !/^\[hidden\]$|^\.ytmls-glide-to/.test(selector) &&
        !/prefers-reduced-/.test(media) &&
        !(/:focus-visible$/.test(selector) && /^outline/.test(body))
    ),
    []
  );
  assert.match(
    css,
    /prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ transition: none !important; animation: none !important; \} \}/
  );
});

test('header pills: one thin rim, the menu as a round … button, and the count as a badge', () => {
  const css = read('styles/liquid-glass.css');
  assert.match(css, /background: var\(--lg-pill-fill\) padding-box !important;/, 'clear fill only');
  assert.match(
    css,
    /::before \{\s*content: ""; position: absolute; inset: -1px; padding: 1px;[^}]*background: var\(--lg-pill-rim\);[^}]*mask:/,
    'the rim is a masked ring, so glints never show through'
  );
  assert.match(css, /--lg-pill-rim: var\(--lg-glint\);/);
  assert.match(
    css,
    /--lg-glint: linear-gradient\(rgb\(255 255 255 \/ \.16\), rgb\(255 255 255 \/ \.16\)\);/,
    'an even, faint rim (no bright top-left glint)'
  );
  assert.doesNotMatch(css, /url\(#ytmls-lg-lens-pill\)/, 'no lens on the pills');
  assert.match(
    css,
    /#ytmls-tools #ytmls-more > summary\.ytmls-tool-button\.ytmls-more-dots-button \{\s*width: 30px !important;/
  );
  assert.match(css, /#ytmls-tools \.ytmls-count \{/);
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /candidateButtonEl\.replaceChildren\("歌詞候補 ", badge\);/);
  assert.match(panel, /setAttribute\("aria-label", `歌詞候補 \$\{count\}件`\)/);
});

test('the その他 button is a header pill, not a chip inside the menu (same glass as 歌詞候補)', () => {
  const css = read('styles/liquid-glass.css');
  // The chip rules for controls inside the menu match .ytmls-tool-button; the summary is excluded.
  const chip =
    '.ytmls-tool-button:not(.ytmls-menu-group > .ytmls-tool-button):not(.ytmls-tools-primary):not(.ytmls-size-presets > *)';
  assert.equal(countCode(css, chip), countCode(css, chip + ':not(summary)'));
  assert.equal(countCode(css, chip + ':not(summary)'), 2);
  // Its press is a spring now (button-springs.js); the pane buttons it covers leave the その他 summary out too.
  assert.ok(
    read('page/button-springs.js').includes(
      '.ytmls-tools-primary, .ytmls-tools-secondary, .ytmls-tools-close, .ytmls-tool-button:not(summary), .ytmls-stepper > button'
    )
  );
});

test('その他 menu: rim on the menu, a scrolling body inside, regular rows with line icons', () => {
  const css = read('styles/liquid-glass.css');
  assert.match(css, /#ytmls-more > \.ytmls-more-menu::before \{[^}]*mask:/);
  assert.match(
    css,
    /#ytmls-more > \.ytmls-more-menu::before \{\s*background: radial-gradient\([^;]*var\(--lg-glint\);/
  );
  assert.match(css, /#ytmls-more \.ytmls-more-body \{[^}]*overflow-y: auto;/);
  assert.match(css, /font-weight: 500 !important;/);
  for (const name of ['kana', 'katakana', 'romaji', 'reset', 'expand', 'search', 'plus', 'pencil', 'ruby', 'info']) {
    assert.ok(hasCode(css, `[data-icon="${name}"]`), name);
  }
  const panel = featureSource('lyrics-panel');
  assert.match(
    panel,
    /const menuBody = panelPart\("div", \{ className: "ytmls-more-body" \},[\s\S]*?const menu = panelPart\("div", \{ className: "ytmls-more-menu" \}, menuBody\);/
  );
});

test('the resting bead is the same clear glass as the pills and the drop', () => {
  const css = read('styles/liquid-glass.css');
  const bead = css.slice(css.indexOf('.ytmls-seg-thumb {'), css.indexOf('.ytmls-seg-thumb[hidden]'));
  assert.match(bead, /background: rgb\(255 255 255 \/ \.14\) padding-box;/, 'a faint clear body, not a milky fill');
  assert.doesNotMatch(bead, /--lg-rim\) border-box|0 3px 10px rgb\(0 0 0 \/ \.3\)/, 'no thick rim, no dark shadow');
  assert.match(bead, /\.ytmls-seg-thumb::before \{[^}]*background: var\(--lg-glint\);[^}]*mask:/, 'the two rim glints');
});

test('candidate list: a drawn pin (filled when pinned), a check on the chosen one, small accent text for the recommendation', () => {
  const css = read('styles/liquid-glass.css');
  assert.match(css, /\.ytmls-candidate-pin::before \{[^}]*mask:/);
  assert.match(css, /\.ytmls-candidate-pin\[data-pinned="true"\]::before/);
  assert.match(css, /\.ytmls-candidate-item\[data-active="true"\] \.ytmls-candidate-label::before \{[^}]*mask:/);
  assert.match(css, /#ytmls-panel \.ytmls-recommendation-badge \{\s*color: var\(--lg-accent-text\);/);
  assert.match(css, /\[data-active="true"\] \.ytmls-recommendation-badge \{\s*color: inherit;/);
  const panel = featureSource('lyrics-panel');
  assert.doesNotMatch(panel, /📌/, 'no emoji pin');
  assert.match(panel, /button\.dataset\.pinned = String\(pinned\);/);
});

test('labels stay sharp: no SVG lens on an element that has text; pills carry it on a layer behind', () => {
  const css = read('styles/liquid-glass.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /backdrop-filter: url\(/.test(body));
  for (const [, selector] of rules) {
    const sel = selector.trim();
    assert.ok(
      /::after$/.test(sel) || sel.endsWith('.ytmls-seg-lens'),
      `the lens is only on a layer without text: ${sel.slice(0, 90)}`
    );
  }
  assert.match(
    css,
    /backdrop-filter: none !important;\s*isolation: isolate;/,
    'pills themselves have no backdrop filter'
  );
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /const moreDots = panelPart\("span", \{ className: "ytmls-more-dots" \}\);/);
});

test('YouTube Music controls get the glass look only while the theme is on', () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  for (const selector of [
    'html.music-glass ytmusic-player-page tp-yt-paper-tabs #selectionBar { display: none !important; }',
    'html.music-glass ytmusic-player-bar #progress-bar #progressContainer',
    'html.music-glass ytmusic-search-box {',
    'html.music-glass ytmusic-guide-entry-renderer[active] {',
    'html.music-glass ytmusic-player #song-image img {'
  ]) {
    assert.ok(hasCode(css, selector), selector);
  }
  // The seek bar is white, not the accent pink.
  assert.match(css, /html\.music-glass ytmusic-player-bar \{\s*--paper-slider-active-color: rgb\(255 255 255/);
  // The tabs are dimmed by color: an opacity on them would fade the chosen glass bead too.
  assert.match(css, /tp-yt-paper-tabs tp-yt-paper-tab \{[^}]*opacity: 1 !important;/);
  // The lyrics source is a caption: no ring or glass layer.
  assert.match(css, /#ytmls-helpful > \.ytmls-source-badge::after \{ display: none !important; \}/);
});

test("switches look and move like Apple's: white knob, green when on, stretch while pressed, drag to switch", () => {
  const read = name => fs.readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
  const glass = read('popup/popup.css');
  const html = read('popup/popup.html');
  const drag = read('popup/switch-drag.js');
  assert.match(glass, /\.switch \{[^}]*width: 60px; height: 28px;/);
  assert.match(glass, /\.switch:active input:not\(:disabled\) \+ \.slider::before \{ width: 44px; \}/);
  assert.match(
    glass,
    /\.switch\.is-lifted:not\(#_\) \.slider::before \{\s*width: 50px;\s*height: 34px;\s*margin: -5px 0 0 -6px;/,
    'held: a clear glass capsule centred on the knob'
  );
  assert.match(
    glass,
    /\.switch\.is-landing:not\(#_\) \.slider::before \{\s*width: 38px;\s*height: 24px;\s*margin: 0;\s*transition: translate \.53s linear\(/,
    'let go: springs onto its side'
  );
  assert.match(glass, /input:checked \+ \.slider \{ background: #34c759;/);
  assert.match(html, /<script src="switch-drag\.js"><\/script>/);
  assert.match(drag, /input\.dispatchEvent\(new Event\('change', \{bubbles: true\}\)\);/);
  // The "…" menu's on/off items are ✓ items (like Apple's menus), not switches.
  assert.match(
    read('styles/liquid-glass.css'),
    /#ytmls-more \[aria-checked="true"\] > \.ytmls-menu-check \{ opacity: 1; transform: none; \}/
  );
  assert.match(featureSource('practice'), /row\.setAttribute\('role','checkbox'\);/);
});

function dragSwitch(checked = false) {
  const handlers = {};
  const events = [];
  const props = {};
  const classes = new Set();
  const timers = [];
  const box = {
    dataset: {},
    style: {
      setProperty: (k, v) => {
        props[k] = v;
      },
      removeProperty: k => {
        delete props[k];
      }
    },
    classList: {
      add: (...k) => k.forEach(x => classes.add(x)),
      remove: (...k) => k.forEach(x => classes.delete(x)),
      toggle: (k, on) => (on ? classes.add(k) : classes.delete(k)),
      contains: k => classes.has(k)
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    addEventListener: (t, f) => {
      (handlers[t] ||= []).push(f);
    }
  };
  const inputHandlers = {};
  const input = {
    checked,
    disabled: false,
    dispatchEvent: e => {
      events.push(e.type);
      (inputHandlers[e.type] || []).forEach(f => f(e));
    },
    addEventListener: (t, f) => {
      (inputHandlers[t] ||= []).push(f);
    }
  };
  const c = vm.createContext({
    document: {readyState: 'complete', querySelectorAll: () => []},
    addEventListener() {},
    requestAnimationFrame: f => f(),
    setTimeout: (f, ms) => {
      timers.push({f, ms});
      return timers.length;
    },
    clearTimeout() {},
    setInterval: (f, ms) => {
      timers.push({f, ms, every: true});
      return timers.length;
    },
    clearInterval: id => {
      if (timers[id - 1]) timers[id - 1].cleared = true;
    },
    Event: class {
      constructor(type) {
        this.type = type;
      }
    }
  });
  vm.runInContext(fs.readFileSync(new URL('../extension/popup/switch-drag.js', import.meta.url), 'utf8'), c);
  c.ytmlsAttachSwitchDrag(box, input);
  const fire = (t, e = {}) => handlers[t].forEach(f => f({button: 0, pointerId: 1, ...e}));
  const hold = () => timers.find(t => t.ms === 220).f();
  const changeFromOutside = () => (inputHandlers.change || []).forEach(f => f({type: 'change'}));
  return {input, events, props, classes, fire, handlers, hold, timers, changeFromOutside};
}
test('switch drag: hold to lift the bead, it follows the pointer, lands on the nearer side and wobbles in', () => {
  const t = dragSwitch(false);
  t.fire('pointerdown', {clientX: 10});
  t.hold();
  assert.ok(t.classes.has('is-lifted'), 'held: the knob lifts into the bead');
  t.fire('pointermove', {clientX: 18});
  assert.equal(t.props['--ytmls-knob-x'], '8.0px', 'the bead is under the pointer');
  t.fire('pointermove', {clientX: 60});
  assert.equal(t.props['--ytmls-knob-x'], '18.0px', 'held at the end of the track');
  t.fire('pointerup');
  assert.equal(t.input.checked, true);
  assert.deepEqual(t.events, ['input', 'change']);
  assert.ok(t.classes.has('is-landing') && !t.classes.has('is-lifted'), 'let go: springs into place');
  t.timers.find(x => x.ms === 1100).f();
  assert.ok(!t.classes.has('is-landing') && !t.classes.has('is-settling'), 'then hands the knob back');
  let prevented = false;
  t.handlers.click[0]({
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {}
  });
  assert.equal(prevented, true, 'the click after does not undo it');
  // Lifted, slid less than half way: stays as it was.
  const back = dragSwitch(true);
  back.fire('pointerdown', {clientX: 50});
  back.hold();
  back.fire('pointermove', {clientX: 44});
  back.fire('pointerup');
  assert.equal(back.input.checked, true);
  // Sliding straight away (no hold) lifts the bead at once and it follows the pointer.
  const now = dragSwitch(false);
  now.fire('pointerdown', {clientX: 10});
  now.fire('pointermove', {clientX: 16});
  assert.ok(now.classes.has('is-lifted'), 'lifted by the slide itself');
  assert.equal(now.props['--ytmls-knob-x'], '6.0px');
  now.fire('pointermove', {clientX: 25});
  now.fire('pointerup');
  assert.equal(now.input.checked, true);
  // A slow click (held past the lift, not slid) still flips it.
  const slow = dragSwitch(true);
  slow.fire('pointerdown', {clientX: 40});
  slow.hold();
  slow.fire('pointermove', {clientX: 41});
  slow.fire('pointerup');
  assert.equal(slow.input.checked, false, 'held a little long, not moved: still turns off');
  // Changed another way while still landing: the landing ends so the knob follows the new state.
  const kb = dragSwitch(false);
  kb.fire('pointerdown', {clientX: 10});
  kb.hold();
  kb.fire('pointermove', {clientX: 40});
  kb.fire('pointerup');
  assert.ok(kb.classes.has('is-landing'), 'its own change keeps the landing');
  kb.input.checked = false;
  kb.changeFromOutside();
  assert.equal(kb.classes.has('is-landing'), false);
  assert.equal(kb.props['--ytmls-knob-x'], undefined);
  // A save that fails puts the switch back a moment later with no event: the landing is cut short.
  const refused = dragSwitch(false);
  refused.fire('pointerdown', {clientX: 10});
  refused.hold();
  refused.fire('pointermove', {clientX: 40});
  refused.fire('pointerup');
  refused.input.checked = false;
  refused.timers.find(x => x.every).f();
  assert.equal(refused.classes.has('is-landing'), false, 'back on the side it really is on');
  // Pressed again while landing: the last landing's 100 ms check stops.
  const again = dragSwitch(false);
  again.fire('pointerdown', {clientX: 10});
  again.hold();
  again.fire('pointermove', {clientX: 40});
  again.fire('pointerup');
  const watch = again.timers.find(x => x.every);
  again.fire('pointerdown', {clientX: 40});
  assert.equal(watch.cleared, true);
  // A plain click is left to the browser.
  const click = dragSwitch(false);
  click.fire('pointerdown', {clientX: 10});
  click.fire('pointerup');
  assert.equal(click.input.checked, false);
  assert.deepEqual(click.events, []);
});

test('small choices are Apple-style segmented controls that drive their hidden select', () => {
  const html = read('popup/popup.html');
  const js = read('popup/segmented.js');
  const css = read('popup/popup.css');
  assert.match(html, /<select id="pauseFadeMs" data-segmented>/);
  assert.match(html, /<select id="jacketBackground" data-segmented disabled>/);
  assert.match(html, /<script src="segmented\.js"><\/script>/);
  assert.match(js, /select\.dispatchEvent\(new Event\('change', \{bubbles: true\}\)\);/);
  assert.match(js, /Object\.defineProperty\(select, 'value',/);
  assert.match(css, /select\.segmented-source \{ display: none; \}/);
  assert.match(
    css,
    /\.segmented > button \{[^}]*border: 0; border-radius: 7px; background: transparent;/,
    'not the round grey button'
  );
});

test('glass: no slanted rim light under a clear fill (it showed through as a milky corner)', () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  for (const rule of css.match(/background:[^;]*160deg[^;]*;/g) || [])
    assert.match(
      rule,
      /linear-gradient\(var\(--lg-accent\), var\(--lg-accent\)\) padding-box/,
      'only under a solid fill'
    );
});
