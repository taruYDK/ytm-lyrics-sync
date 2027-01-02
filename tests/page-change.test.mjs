import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function setup() {
  const told = [];
  const page = {moved: null, records: null, watching: 0, timer: null};
  const location = {pathname: '/explore', search: ''};
  const context = vm.createContext({
    location,
    navigation: {addEventListener: (type, run) => type === 'currententrychange' && (page.moved = run)},
    MutationObserver: class {
      constructor(run) {
        page.records = run;
      }
      observe() {
        page.watching += 1;
      }
      disconnect() {
        page.watching -= 1;
      }
    },
    CustomEvent: class {
      constructor(type, {detail}) {
        Object.assign(this, {type, detail});
      }
    },
    setTimeout: run => (page.timer = run),
    clearTimeout: () => (page.timer = null),
    document: {querySelector: () => ({}), dispatchEvent: event => told.push(`${event.type} ${event.detail.drawn}`)}
  });
  vm.runInContext(read('extension/page/page-change.js'), context);
  const go = (pathname, search = '') => {
    Object.assign(location, {pathname, search});
    page.moved();
  };
  const add = (...names) => page.records([{addedNodes: names.map(nodeName => ({nodeName}))}]);
  return {page, told, go, add};
}

test('another page: told once, when its first part is drawn, not when the address changes', () => {
  const {page, told, go, add} = setup();
  go('/playlist', '?list=a');
  assert.deepEqual(told, []);
  add('YTMUSIC-MENU-POPUP-RENDERER', 'DIV', '#text');
  assert.deepEqual(told, [], 'a menu is not the page');
  add('YTMUSIC-RESPONSIVE-HEADER-RENDERER');
  assert.deepEqual(told, ['ytmls-page-changed true']);
  assert.equal(page.watching, 0);
  assert.equal(page.timer, null);
});

test('the player page, and a page that draws nothing new, are told without the drawn mark', () => {
  const {page, told, go} = setup();
  go('/watch', '?v=a');
  assert.deepEqual(told, ['ytmls-page-changed false']);
  go('/library');
  page.timer();
  assert.deepEqual(told, ['ytmls-page-changed false', 'ytmls-page-changed false']);
  assert.equal(page.watching, 0);
});

test('the same address again is no change, and a quick second move leaves one watcher', () => {
  const {page, told, go} = setup();
  go('/explore');
  assert.deepEqual([page.watching, told.length], [0, 0]);
  go('/library');
  go('/charts');
  assert.equal(page.watching, 1);
});

test('names YouTube Music no longer has are not waited for or styled again', () => {
  const files = ['src/content', 'src/apple-shell', 'extension/page', 'extension/styles'].flatMap(folder =>
    readdirSync(new URL(`../${folder}`, import.meta.url)).map(name => `${folder}/${name}`)
  );
  // The event stopped coming, the button classes were renamed, and these elements are gone.
  const gone =
    /addEventListener\(\s*'yt-navigate-finish'|yt-spec-button-shape-next|ytmusic-(?:mini-guide-(?:entry-)?renderer|sort-filter-menu-renderer|compact-link-renderer|account-item-renderer|fullbleed-renderer|tabbed-page-header)\b/;
  for (const file of files) assert.doesNotMatch(read(file), gone, file);
  assert.match(read('extension/manifest.json'), /"page\/page-change\.js"/);
});
