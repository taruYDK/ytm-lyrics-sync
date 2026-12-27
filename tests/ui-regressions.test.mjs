import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource} from './sources.mjs';
const read = name =>
  fs.readFileSync(new URL('../' + (name.startsWith('src/') ? '' : 'extension/') + name, import.meta.url), 'utf8');
test('CSS: variable substitution must not corrupt property names', () => {
  for (const name of ['styles/style.css', 'styles/theme.css', 'popup/popup.css'])
    assert.doesNotMatch(read(name), /var\(--[^)]+\)-/);
  assert.match(read('styles/style.css'), /white-space:\s*pre-wrap/);
});
function timing() {
  let id = 'song';
  let writes = 0;
  const c = vm.createContext({
    STATE: {trackTimingOffsets: {}, hasSync: false},
    getAuthoritativeVideoId: () => id,
    getVideoElement: () => null,
    trackTimingButtonEl: null,
    trackTimingPopoverEl: null,
    requestAnimationFrame() {}
  });
  vm.runInContext(featureSource('timing'), c);
  c.updateTrackTimingControl = () => {};
  c.updateOffsetPreview = () => {};
  c.saveTrackTimingOffsets = () => writes++;
  return {c, writes: () => writes, setId: value => (id = value)};
}
test('offset slider: repeated input previews without saves, change commits once and rejects old track', () => {
  const h = timing();
  const handlers = {};
  const fills = {};
  const range = {
    value: '0',
    style: {setProperty: (k, v) => (fills[k] = v)},
    addEventListener: (name, fn) => (handlers[name] = fn)
  };
  h.c.bindTrackTimingRange(range, {querySelector: () => ({})}, {position: 0}, 'song');
  for (let i = 1; i <= 40; i++) {
    range.value = String(i * 100);
    handlers.input();
  }
  assert.equal(fills['--from'], '50%');
  assert.equal(fills['--to'], '60%');
  assert.equal(h.writes(), 0);
  assert.equal(h.c.getTrackTimingPoints('song')[0].offsetMs, 4000);
  assert.equal(h.c.STATE.trackTimingOffsets.song, undefined);
  handlers.change();
  assert.equal(h.writes(), 1);
  assert.equal(h.c.STATE.trackTimingOffsets.song.offsetMs, 4000);
  handlers.blur();
  assert.equal(h.writes(), 1);
  h.setId('next');
  range.value = '5000';
  handlers.input();
  handlers.change();
  assert.equal(h.writes(), 1);
  assert.equal(h.c.STATE.trackTimingOffsets.next, undefined);
});
test('timing: an earlier save coming back late does not undo a newer press; other songs and later changes come in', async () => {
  let clock = 0;
  const ends = [];
  const c = vm.createContext({
    STATE: {trackTimingOffsets: {}, hasSync: false},
    getAuthoritativeVideoId: () => 'song',
    getVideoElement: () => null,
    performance: {now: () => clock},
    sendUserDataMutation: () => new Promise(resolve => ends.push(resolve)),
    reportSaveError() {},
    requestAnimationFrame() {}
  });
  vm.runInContext(featureSource('timing'), c);
  c.updateTrackTimingControl = () => {};
  const at = id => c.STATE.trackTimingOffsets[id]?.offsetMs || 0;
  const press = () => c.setCurrentTrackTimingPointOffset(0, at('song') + 100);
  const later = () => new Promise(resolve => setTimeout(resolve, 0));
  press();
  const first = structuredClone(c.STATE.trackTimingOffsets);
  press();
  c.takeSavedTrackTiming({...first, other: {offsetMs: 700}});
  assert.equal(at('song'), 200);
  assert.equal(at('other'), 700);
  press();
  assert.equal(at('song'), 300);
  // Put back to 0 here: the late word does not bring the value back.
  c.setCurrentTrackTimingPointOffset(0, 0);
  c.takeSavedTrackTiming(first);
  assert.equal(at('song'), 0);
  // All saved, a while ago: another tab's change is taken.
  ends.forEach(end => end({}));
  await later();
  clock = 1500;
  c.takeSavedTrackTiming({song: {offsetMs: 900}});
  assert.equal(at('song'), 900);
});
test('offset renderer: focused range survives storage-driven refresh', () => {
  const h = timing();
  let rebuilds = 0;
  h.c.document = {activeElement: {classList: {contains: () => true}}};
  h.c.trackTimingPointsEl = {
    contains: () => true,
    replaceChildren() {
      rebuilds++;
    }
  };
  vm.runInContext('trackTimingRenderedVideoId = "song"', h.c);
  h.c.renderTrackTimingPoints();
  assert.equal(rebuilds, 0);
});
test('lyrics: Enter seeks, Space toggles playback without repeats or modifiers', () => {
  let toggles = 0;
  const nodes = [];
  function element() {
    return {
      dataset: {},
      handlers: {},
      children: [],
      appendChild(node) {
        this.children.push(node);
      },
      classList: {add() {}},
      setAttribute(key, value) {
        this[key] = value;
      },
      addEventListener(key, fn) {
        this.handlers[key] = fn;
      },
      click() {
        this.activations = (this.activations || 0) + 1;
      }
    };
  }
  const c = vm.createContext({
    STATE: {lines: [{time: 1, text: 'line', words: []}], lastDisplayedTrackKey: 'key', displayedVideoId: 'song'},
    getVideoId: () => 'song',
    refreshLyricsReadings() {},
    listEl: {appendChild: node => nodes.push(node)},
    document: {createElement: element, documentElement: {classList: {contains: () => false}}},
    getVideoElement: () => null
  });
  c.window = {addEventListener() {}};
  vm.runInContext(read('src/content/player-bridge.js'), c);
  c.requestPlayerToggle = id => {
    assert.equal(id, 'song');
    toggles++;
  };
  vm.runInContext(featureSource('timing'), c);
  c.renderLines();
  const line = nodes[0];
  assert.equal(line.tabIndex, 0);
  assert.equal(line.role, 'button');
  for (const key of ['Enter', ' ']) line.handlers.keydown({key, preventDefault() {}, stopPropagation() {}});
  line.handlers.keydown({key: ' ', repeat: true, preventDefault() {}, stopPropagation() {}});
  line.handlers.keydown({key: 'Enter', ctrlKey: true});
  line.handlers.keydown({key: ' ', ctrlKey: true});
  line.handlers.keydown({key: 'Enter', preventDefault() {}, stopPropagation() {}});
  assert.equal(line.activations, 2);
  assert.equal(toggles, 1);
});

test('timing popover anchors to the visible menu summary when the compact button becomes hidden', () => {
  const bounds = {left: 700, top: 320, bottom: 350, width: 90, height: 30};
  const summary = {
    isConnected: true,
    getBoundingClientRect: () => bounds,
    focus() {
      this.focused = true;
    }
  };
  const compactButton = {
    isConnected: true,
    getBoundingClientRect: () => ({left: 0, top: 0, bottom: 0, width: 0, height: 0}),
    setAttribute() {}
  };
  const popover = {
    hidden: true,
    offsetHeight: 200,
    offsetWidth: 320,
    dataset: {},
    style: {
      removeProperty(k) {
        delete this[k];
      }
    },
    querySelector: () => null,
    focus() {
      this.focused = true;
    }
  };
  const c = vm.createContext({
    document: {querySelector: () => summary},
    window: {innerWidth: 900, innerHeight: 620},
    trackTimingPopoverEl: popover,
    trackTimingButtonEl: compactButton,
    trackTimingPreview: null,
    requestAnimationFrame: fn => fn()
  });
  vm.runInContext(featureSource('timing'), c);
  c.ensureTrackTimingPopover = () => {};
  c.updateTrackTimingControl = () => {};
  c.getTrackOffsetVideoId = () => 'song';
  c.toggleTrackTimingPopover(summary);
  assert.equal(popover.hidden, false);
  assert.equal(popover.style.left, '568px');
  assert.equal(popover.style.top, '108px');
  assert.equal(popover.style.visibility, undefined, 'shown once placed');
  c.dismissTrackTimingPopover();
  assert.equal(popover.hidden, true);
  assert.equal(summary.focused, true);
});

test('a11y: only the status line is a live region, not the whole lyrics panel', () => {
  const source = featureSource('lyrics-panel');
  assert.doesNotMatch(source, /panelEl\.setAttribute\("aria-live"/);
  assert.match(source, /statusEl\.setAttribute\("aria-live", "polite"\)/);
});

test('an empty lyrics result still cancels the previous song reading refresh', () => {
  let refreshes = 0;
  const children = [];
  const el = () => ({
    className: '',
    id: '',
    textContent: '',
    children: [],
    appendChild(child) {
      this.children.push(child);
    },
    setAttribute() {}
  });
  const listEl = {
    innerHTML: '',
    classList: {remove() {}, add() {}},
    appendChild: c => children.push(c),
    querySelector: () => null,
    getBoundingClientRect: () => ({width: 0, height: 0}),
    style: {removeProperty() {}}
  };
  const c = vm.createContext({
    STATE: {lines: [], isSearching: false, hasSync: false, statusText: '見つかりませんでした'},
    listEl,
    document: {createElement: el, documentElement: {classList: {contains: () => false}}},
    matchMedia: () => ({matches: false}),
    resetLyricsScrollPosition() {},
    refreshLyricsReadings: () => {
      refreshes++;
    }
  });
  vm.runInContext(featureSource('timing'), c);
  c.renderLines();
  assert.equal(children.length, 1);
  assert.equal(refreshes, 1);
  // Said once: the smaller line only for another reason.
  assert.equal(c.noLyricsReason(), '');
  c.STATE.statusText = '保存に失敗しました: x';
  assert.equal(c.noLyricsReason(), '保存に失敗しました: x');
});

test('CSS: one place controls the current-line filter and the blur of other lines', () => {
  const motion = read('styles/lyrics-motion.css');
  const style = read('styles/style.css');
  assert.doesNotMatch(motion, /ytmls-active\s*\{[^}]*filter:\s*none/);
  assert.match(style, /:not\(\[data-browsing="true"\]\) \.ytmls-line:not\(\.ytmls-active\) \{ filter: blur\(/);
  assert.match(
    style,
    /#ytmls-fullscreen\[data-focus-fade="on"\]\[data-tracking-mode="auto"\]:not\(\[data-browsing="true"\]\) \.ytmls-full-line:not\(\.active\) \{ filter: blur\(/
  );
});

test('CSS: the current word glow outranks the per-word filter reset', () => {
  const style = read('styles/style.css');
  // The words carry only the line's outline (and room for the glow), which the glow rule replaces.
  assert.match(
    style,
    /ytmls-full-line\.active \.ytmls-word \{ text-shadow: none !important; filter: drop-shadow\(0 0 0 transparent\) drop-shadow\(0 0 0 transparent\) var\(--ytmls-line-outline\) !important; \}/
  );
  assert.match(style, /\.ytmls-word\.ytmls-word-current \{\s*filter: drop-shadow\([^}]*!important;/);
});

test('word glow applies only while its setting is on (panel and fullscreen)', () => {
  const style = read('styles/style.css');
  const panel = featureSource('lyrics-panel');
  const practice = featureSource('practice');
  assert.match(style, /#ytmls-panel\[data-tracking-mode="auto"\]\[data-word-glow="on"\][^{]*ytmls-word-current/);
  assert.match(style, /#ytmls-fullscreen\[data-tracking-mode="auto"\]\[data-word-glow="on"\][^{]*ytmls-word-current/);
  assert.match(panel, /setData\(panelEl, "wordGlow", STATE\.wordGlow === false \? "off" : "on"\)/);
  assert.match(practice, /markFullscreen\(box,'wordGlow',STATE\.wordGlow===false\?'off':'on'\)/);
});

const extractFunction = (text, name) => {
  const start = text.indexOf(`function ${name}(`);
  let depth = 0;
  let i = text.indexOf('{', start);
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) break;
  }
  return text.slice(start, i + 1);
};

test('candidate collection never leaves provider progress in the panel header', () => {
  const statusEl = {textContent: 'LRCLIB'};
  const c = vm.createContext({
    STATE: {hasLyricsResult: true, isSearching: false, isCollectingCandidates: true, statusText: 'LRCLIB'},
    statusEl,
    updatePlayerBarHealth() {},
    updateDiagnosticsSummary() {}
  });
  vm.runInContext(extractFunction(featureSource('lyrics-panel'), 'setStatus'), c);
  c.setStatus('Better Lyricsで音節同期を探し中… 1/6');
  assert.equal(statusEl.textContent, 'LRCLIB');
  c.STATE.isCollectingCandidates = false;
  c.setStatus('Better Lyricsで音節同期を探し中… 1/6');
  assert.equal(statusEl.textContent, 'Better Lyricsで音節同期を探し中… 1/6');
});

test('refreshing the candidate list keeps focus on the same candidate and waits for a press to end', () => {
  const make = (id, cls) => {
    const el = {
      id,
      cls,
      classList: {contains: n => n === cls},
      closest: () => row,
      focus() {
        c.document.activeElement = el;
      }
    };
    const row = {dataset: {candidateId: id}, querySelector: s => (s === '.' + cls ? el : null)};
    el.row = row;
    return el;
  };
  let rows = [];
  let renders = 0;
  const pane = {
    hidden: false,
    dataset: {},
    scrollTop: 40,
    contains: el => rows.includes(el),
    querySelectorAll: () => rows.map(e => e.row)
  };
  const c = vm.createContext({
    lyricsToolsPaneEl: pane,
    lyricsToolsPaneMode: 'candidates',
    candidateSaveBusy: false,
    candidatePointerDown: false,
    candidateRefreshPending: false,
    document: {activeElement: null},
    updateLyricsToolsUi() {},
    renderCandidatePane() {
      renders++;
      rows = ['a', 'b'].map(id => make(id, 'ytmls-candidate-pin'));
      pane.scrollTop = 0;
      c.lyricsToolsPaneMode = 'candidates';
    }
  });
  vm.runInContext(extractFunction(featureSource('lyrics-panel'), 'refreshCandidatePane'), c);
  c.renderCandidatePane();
  pane.scrollTop = 40;
  const old = rows[1];
  c.document.activeElement = old;
  c.refreshCandidatePane();
  assert.notEqual(c.document.activeElement, old);
  assert.equal(c.document.activeElement.row.dataset.candidateId, 'b');
  assert.equal(c.document.activeElement.cls, 'ytmls-candidate-pin');
  assert.equal(pane.scrollTop, 40);
  vm.runInContext('candidatePointerDown=true', c);
  const before = renders;
  c.refreshCandidatePane();
  assert.equal(renders, before, 'no rebuild under a press');
  assert.equal(vm.runInContext('candidateRefreshPending', c), true);
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /addEventListener\("pointerdown", \(\) => \{ candidatePointerDown = true; \}\)/);
  assert.match(panel, /if \(candidateRefreshPending\) setTimeout\(refreshCandidatePane, 0\);/);
});

test('saved-tracks list skips a date outside the Date range instead of failing', () => {
  assert.match(
    read('backup/data-manager.js'),
    /const updated = new Date\(track\.updatedAt\);\s*if \(track\.updatedAt && Number\.isFinite\(updated\.getTime\(\)\)\)/
  );
  assert.doesNotMatch(read('styles/style.css'), /--mg-accent-strong/);
});
