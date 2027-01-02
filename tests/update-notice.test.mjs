import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');

function el(tag) {
  const node = {
    tagName: tag,
    children: [],
    parentElement: null,
    classList: new Set(),
    listeners: {},
    attrs: {},
    isConnected: true,
    set innerHTML(_) {
      node.link = el('a');
      node.close = el('button');
    },
    querySelector: sel => (sel.includes('close') ? node.close : node.link),
    setAttribute: (k, v) => {
      node.attrs[k] = v;
    },
    addEventListener: (t, f) => {
      node.listeners[t] = f;
    },
    remove() {
      if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(c => c !== node);
      node.parentElement = null;
    },
    append(child) {
      child.remove?.();
      child.parentElement = node;
      node.children.push(child);
    },
    prepend(child) {
      node.append(child);
    }
  };
  node.classList.add = node.classList.add.bind(node.classList);
  node.classList.remove = node.classList.delete.bind(node.classList);
  return node;
}
function load({local = {}, sync = {}, version = '3.6.0', toolbar = true} = {}) {
  const body = el('body');
  const right = el('div');
  let sent = 0;
  const listeners = [];
  const document = {
    body,
    hidden: false,
    createElement: el,
    addEventListener() {},
    documentElement: {classList: {contains: c => c === 'ytmls-am' && toolbar}},
    querySelector: sel => (sel.includes('ytmls-am-right') ? right : null)
  };
  const store = {...local};
  const chrome = {
    runtime: {
      getManifest: () => ({version}),
      sendMessage: (m, cb) => {
        if (m.type === 'YTMLS_UPDATE_CHECK') sent++;
        cb?.();
      },
      lastError: null
    },
    storage: {
      local: {get: (d, cb) => cb({...d, ...store}), set: v => Object.assign(store, v)},
      sync: {get: (d, cb) => cb({...d, ...sync})},
      onChanged: {addListener: f => listeners.push(f)}
    }
  };
  const ctx = vm.createContext({document, chrome, window: {}, setInterval() {}, globalThis: {}});
  ctx.window.top = ctx.window;
  ctx.globalThis = ctx;
  vm.runInContext(read('page/update-notice.js'), ctx);
  const pill = () => [...right.children, ...body.children].find(c => c.attrs && c.tagName === 'div') || null;
  return {
    pill,
    right,
    body,
    store,
    sent: () => sent,
    change: (changes, area = 'local') => listeners.forEach(f => f(changes, area)),
    ctx
  };
}

test('update notice: a newer version shows in the toolbar and asks the background to check', () => {
  const t = load({local: {ytmlsUpdateLatest: {version: 'v3.7.0', url: 'https://github.com/x', checkedAt: 1}}});
  assert.ok(t.pill(), 'shown');
  assert.equal(t.pill().parentElement, t.right, 'in the toolbar');
  assert.equal(t.right.children[0], t.pill(), 'first in the group, left of the volume');
  // Not the page kept with an answer up to 12 hours old: GitHub goes on to the newest release.
  assert.equal(t.pill().link.href, 'https://github.com/taruYDK/ytm-lyrics-sync/releases/latest');
  assert.equal(t.sent(), 1);
});
test('update notice: nothing for the same or an older version, when switched off, or with the extension off', () => {
  assert.equal(load({local: {ytmlsUpdateLatest: {version: 'v3.6.0'}}}).pill(), null);
  assert.equal(load({local: {ytmlsUpdateLatest: {version: 'v3.5.9'}}}).pill(), null);
  assert.equal(load({local: {ytmlsUpdateLatest: {version: 'v3.7.0'}, ytmlsUpdateCheckEnabled: false}}).pill(), null);
  assert.equal(load({local: {ytmlsUpdateLatest: {version: 'v3.7.0'}}, sync: {enabled: false}}).pill(), null);
});
test('update notice: × hides it until the next version; without the Mac toolbar it sits on the page', () => {
  const t = load({local: {ytmlsUpdateLatest: {version: 'v3.7.0'}}, toolbar: false});
  assert.equal(t.pill().parentElement, t.body, 'on the page');
  t.pill().close.listeners.click({preventDefault() {}, stopPropagation() {}});
  assert.equal(t.store.ytmlsUpdateDismissed, '3.7.0');
  assert.equal(t.pill(), null, 'hidden');
  t.change({ytmlsUpdateLatest: {newValue: {version: 'v3.8.0'}}});
  assert.ok(t.pill(), 'back for a newer version');
});
test('update service: at most every 12 hours, an hour after a failure, never while switched off', () => {
  const src = read('background/update-service.js');
  assert.match(src, /YTMLS_UPDATE_EVERY = 12 \* 3600 \* 1000, YTMLS_UPDATE_RETRY = 3600 \* 1000/);
  assert.match(src, /if \(stored\.ytmlsUpdateCheckEnabled === false\) return stored\.ytmlsUpdateLatest;/);
  assert.match(src, /message\?\.type !== 'YTMLS_UPDATE_CHECK' \|\| sender\.id !== chrome\.runtime\.id/);
  assert.match(read('background/background.js'), /importScripts\([^)]*'update-service\.js'\)/);
  const manifest = JSON.parse(read('manifest.json'));
  assert.ok(manifest.content_scripts.some(cs => cs.js.includes('page/update-notice.js')));
});
