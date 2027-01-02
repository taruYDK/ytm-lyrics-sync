import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Songs without lyrics at YouTube Music: ours are in a view of their own (src/content/external-tab.js).
const source = fs.readFileSync(new URL('../src/content/external-tab.js', import.meta.url), 'utf8');
const looks = fs
  .readFileSync(new URL('../extension/styles/player-looks.css', import.meta.url), 'utf8')
  .replace(/\s+/g, ' ');

const box = (left, top, width, height) => ({left, top, width, height, right: left + width, bottom: top + height});
function element(rect) {
  const classes = new Set();
  const el = {
    style: {},
    hidden: false,
    children: [],
    classList: {add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c)},
    setAttribute() {},
    addEventListener() {},
    hasAttribute: () => false,
    getAttribute: () => null,
    querySelector: () => null,
    getBoundingClientRect: () => rect,
    append(...items) {
      for (const item of items) item.parentElement = el;
    }
  };
  return el;
}
function setUp({am, column}) {
  const page = element(box(0, 64, 1600, 764));
  const side = Object.assign(element(box(754, 126, 798, 746)), {closest: () => page, contains: () => true});
  const strip = element(box(766, 68, 348, 38));
  const tab = Object.assign(element(box(880, 71, 70, 32)), {hasAttribute: name => name === 'disabled'});
  Object.assign(tab, {closest: () => strip});
  const body = element(box(0, 0, 1600, 900));
  const root = element(box(0, 0, 1600, 900));
  root.dataset = column ? {ytmlsColumn: column} : {};
  if (am) root.classList.add('ytmls-am');
  const document = {
    body,
    documentElement: root,
    createElement: () => element(box(0, 0, 0, 0)),
    addEventListener() {},
    querySelectorAll: () => [],
    querySelector: name => (/tabs/.test(name) ? strip : /side-panel/.test(name) ? side : null)
  };
  const context = vm.createContext({
    document,
    innerHeight: 900,
    STATE: {enabled: true},
    findLyricsTabButton: () => tab,
    isVisibleRenderer: () => true,
    getComputedStyle: () => ({}),
    ytmBar: () => element(box(0, 828, 1600, 72)),
    ensureLyricsMount() {},
    checkTrackChange() {}
  });
  vm.runInContext(source, context);
  vm.runInContext('maintainExternalLyricsTab(); openExternalLyrics(); maintainExternalLyricsTab();', context);
  const [host, button] = vm.runInContext('[externalLyricsHost, externalLyricsButton]', context);
  return {page, body, host, button};
}

test('In the Mac-style screen the view is inside the page, over the whole lyrics column', () => {
  const {page, host, button} = setUp({am: true, column: 'under'});
  assert.equal(host.parentElement, page);
  assert.equal(button.parentElement, page);
  assert.equal(host.hidden, false);
  // Measured from the page, which begins 64px down; as high as the column, not cut by the unseen bar.
  const {position, left, top, width, height} = host.style;
  assert.deepEqual([position, left, top, width, height], ['absolute', '754px', '62px', '798px', '746px']);
  assert.deepEqual([button.style.left, button.style.top], ['880px', '7px']);
});

test('Elsewhere it stays on body, under the tabs and over the bar', () => {
  const {body, host} = setUp({am: false});
  assert.equal(host.parentElement, body);
  const {position, left, top, width, height} = host.style;
  assert.deepEqual([position || '', left, top, width, height], ['', '766px', '103px', '348px', '725px']);
});

test('歌詞候補 and "…" keep their height in every form of the page', () => {
  for (const [form, top] of [
    ['data-ytmls-column', 68],
    ["data-ytmls-column='now'", 108]
  ]) {
    const page = `html.ytmls-am[${form}] #ytmls-panel > #ytmls-tools:not(#_) {`;
    const own = `html.ytmls-am[${form}] #ytmls-external-view > #ytmls-panel > #ytmls-tools:not(#_) {`;
    const at = (rule, text) => assert.ok(looks.split(rule)[1]?.split('}')[0].includes(text), rule);
    at(page, `top: calc(var(--look-top, 0px) + ${top}px);`);
    at(own, `top: calc(${top}px - var(--look-lyrics-y));`);
  }
});
