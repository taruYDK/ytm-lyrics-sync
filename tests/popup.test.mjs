import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {settingsContext} from './sources.mjs';
test('popup version follows manifest rather than a fixed release string', () => {
  const html = readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  assert.match(html, /id="extensionVersion"><\/span>/);
  const source = readFileSync(new URL('../extension/popup/popup.js', import.meta.url), 'utf8');
  for (const version of ['2.2.0', '9.8.7']) {
    const elements = new Map();
    const document = {
      createElement: () => ({}),
      addEventListener() {},
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {textContent: '', addEventListener() {}});
        return elements.get(id);
      }
    };
    const chrome = {runtime: {getManifest: () => ({version})}, storage: {local: {get() {}}, sync: {get() {}}}};
    vm.runInContext(source, settingsContext({document, chrome, window: {addEventListener() {}}}));
    assert.equal(elements.get('extensionVersion').textContent, `v${version}`);
  }
});

test('popup: tracking settings restore, save numeric values and report failures', () => {
  let load;
  const elements = new Map();
  const writes = [];
  const document = {
    createElement: () => ({}),
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          value: '',
          textContent: '',
          style: {},
          dataset: {},
          options: [],
          appendChild(option) {
            this.options.push(option);
          },
          handlers: {},
          addEventListener(type, fn) {
            this.handlers[type] = fn;
          }
        });
      }
      return elements.get(id);
    }
  };
  const chrome = {
    runtime: {getManifest: () => ({version: '2.4.1'})},
    storage: {
      local: {get() {}},
      sync: {
        get: (defaults, cb) => (load = () => cb({...defaults, trackingPosition: 35, manualScrollReturnMs: 5000})),
        set: (value, cb) => {
          writes.push(value);
          cb();
        }
      }
    }
  };
  const c = settingsContext({
    document,
    chrome,
    window: {addEventListener() {}},
    setTimeout: () => 1,
    clearTimeout() {}
  });
  vm.runInContext(readFileSync(new URL('../extension/popup/popup.js', import.meta.url), 'utf8'), c);
  load();
  assert.equal(elements.get('trackingPosition').value, 35);
  assert.equal(elements.get('manualScrollReturnMs').value, '5000');
  const position = elements.get('trackingPosition');
  position.value = '45';
  position.handlers.input();
  position.handlers.change();
  c.flushTrackingSettings();
  assert.equal(writes[0].trackingPosition, 45);
  assert.equal(elements.get('trackingPositionValue').textContent, '上から45%');
  const delay = elements.get('manualScrollReturnMs');
  delay.value = '1000';
  delay.handlers.change();
  c.flushTrackingSettings();
  assert.equal(writes[1].manualScrollReturnMs, 1000);
  chrome.runtime.lastError = {message: 'quota'};
  position.handlers.change();
  c.flushTrackingSettings();
  assert.match(elements.get('trackingSettingsStatus').textContent, /保存できません/);
});

test('popup: rapid changes are coalesced and closing flushes the latest values', () => {
  const elements = new Map();
  const timers = new Map();
  const events = {};
  const writes = [];
  let timerId = 0;
  const document = {
    createElement: () => ({}),
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {addEventListener() {}});
      return elements.get(id);
    }
  };
  const chrome = {
    runtime: {getManifest: () => ({version: 'test'})},
    storage: {
      local: {get() {}},
      sync: {
        get() {},
        set: (v, cb) => {
          writes.push(v);
          cb();
        }
      }
    }
  };
  const c = settingsContext({
    document,
    chrome,
    window: {addEventListener: (name, fn) => (events[name] = fn)},
    setTimeout: (fn, ms) => {
      assert([500, 2200].includes(ms));
      timers.set(++timerId, fn);
      return timerId;
    },
    clearTimeout: id => timers.delete(id)
  });
  vm.runInContext(readFileSync(new URL('../extension/popup/popup.js', import.meta.url), 'utf8'), c);
  for (let i = 0; i < 200; i++) c.saveTrackingSetting('trackingPosition', 25 + (i % 41));
  c.saveTrackingSetting('manualScrollReturnMs', 5000);
  assert.equal(writes.length, 0);
  assert.equal(timers.size, 1);
  [...timers.values()][0]();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].trackingPosition, 60);
  assert.equal(writes[0].manualScrollReturnMs, 5000);
  c.saveTrackingSetting('trackingPosition', 42);
  events.pagehide();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].trackingPosition, 42);
  assert.equal(timers.size, 1);
});

test('popup: restored custom choices match runtime and notices expire or report failure', () => {
  const elements = new Map();
  const timers = new Map();
  let count = 0;
  let fail = false;
  const document = {
    createElement: () => ({}),
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          options: [],
          appendChild(o) {
            this.options.push(o);
          },
          addEventListener() {}
        });
      }
      return elements.get(id);
    }
  };
  const c = settingsContext({
    document,
    window: {addEventListener() {}},
    setTimeout: (fn, ms) => {
      assert.equal(ms, 2200);
      timers.set(++count, fn);
      return count;
    },
    clearTimeout: id => timers.delete(id),
    chrome: {
      runtime: {getManifest: () => ({version: 'test'})},
      storage: {
        local: {get() {}},
        sync: {
          get() {},
          set(data, cb) {
            if (fail) c.chrome.runtime.lastError = {message: 'quota'};
            cb();
            delete c.chrome.runtime.lastError;
          }
        }
      }
    }
  });
  vm.runInContext(readFileSync(new URL('../extension/popup/popup.js', import.meta.url), 'utf8'), c);
  vm.runInContext(readFileSync(new URL('../extension/popup/provider-list.js', import.meta.url), 'utf8'), c);
  const font = document.getElementById('fontSizeSelect');
  const delay = document.getElementById('manualScrollReturnMs');
  c.selectRestoredValue(font, 30, 32, 10, 100, v => v + 'px');
  c.selectRestoredValue(delay, 4000, 3500, 1000, 10000, v => v / 1000 + '秒');
  assert.equal(font.value, '30');
  assert.equal(delay.value, '4000');
  assert.equal(font.options[0].value, '30');
  assert.equal(delay.options[0].value, '4000');
  c.saveProviderConfig();
  const note = elements.get('providerNote');
  assert.match(note.textContent, /保存しました/);
  [...timers.values()][0]();
  assert.equal(note.textContent, '');
  fail = true;
  c.saveProviderConfig();
  assert.match(note.textContent, /保存できません/);
});

test('settings look like macOS System Settings: sidebar search and app card, a toolbar with the category name', () => {
  const html = readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  const nav = readFileSync(new URL('../extension/popup/popup-navigation.js', import.meta.url), 'utf8');
  const search = readFileSync(new URL('../extension/popup/settings-search.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<header class="header">/);
  assert.match(html, /<input type="search" id="settingsSearch"/);
  assert.match(html, /<div class="content-toolbar"><h1 id="contentTitle">/);
  assert.match(html, /<link rel="stylesheet" href="popup\.css" ?\/?>/);
  assert.match(nav, /toolbarTitle\.textContent=links\[index\]\.textContent\.trim\(\);/);
  // All on one page: no category hides the others, the sidebar goes to its place and follows the scrolling.
  assert.doesNotMatch(nav, /\.hidden\s*=|'tablist'/);
  assert.match(nav, /content\.scrollTo\(\{top,behavior:still\?'instant':'smooth'\}\)/);
  assert.match(nav, /content\.addEventListener\('scroll',markPlace/);
  assert.match(search, /if \(title\) title\.textContent = '検索結果';/);
});

test("the backup page is in Apple's own style: one stylesheet, no icons or glass, the parts the scripts use", () => {
  const html = readFileSync(new URL('../extension/backup/backup.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../extension/backup/backup-page.css', import.meta.url), 'utf8');
  assert.deepEqual(
    [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" ?\/?>/g)].map(m => m[1]),
    ['backup-page.css']
  );
  assert.doesNotMatch(html, /<style>|hero-icon|tile-icon|nav-icon/);
  assert.doesNotMatch(
    css.replace(/\/\*[\s\S]*?\*\//g, ''),
    /backdrop-filter|linear-gradient\((?!#000, #000)/,
    'no glass and no gradients (the one plain fill is the dash in a half-checked circle)'
  );
  for (const id of [
    'exportButton',
    'importButton',
    'importFile',
    'status',
    'trackFilter',
    'trackView',
    'selectAllTracks',
    'listSelectionCount',
    'visibleTrackCount',
    'savedTracks',
    'loadMoreTracks',
    'refreshTracks',
    'selectionCount',
    'deleteTracks',
    'backupReminder',
    'backupVersion',
    'dataManager'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /<script src="backup-layout\.js"><\/script>/);
});

test('update check: compares versions, asks GitHub at most every 12 hours, and can be switched off', () => {
  const src = readFileSync(new URL('../extension/popup/update-check.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  assert.match(src, /https:\/\/api\.github\.com\/repos\/\$\{REPO\}\/releases\/latest/);
  assert.match(src, /const EVERY = 12 \* 3600 \* 1000;/);
  assert.match(src, /if \(!enabled\) return;/);
  assert.match(html, /id="updateCheckToggle"/);
  assert.match(html, /<script src="update-check\.js"><\/script>/);
  // isNewer, run on its own.
  const body = src.slice(src.indexOf('const parts ='), src.indexOf('const say ='));
  const isNewer = new Function(body + 'return isNewer;')();
  assert.equal(isNewer('v3.6.0', '3.5.1'), true);
  assert.equal(isNewer('3.5.1', '3.5.1'), false);
  assert.equal(isNewer('v3.5.0', '3.5.1'), false);
  assert.equal(isNewer('v3.10.0', '3.9.9'), true);
});

test('更新の確認: switched off while it is asking, 今すぐ確認 stays unusable and it says so', async () => {
  const source = readFileSync(new URL('../extension/popup/update-check.js', import.meta.url), 'utf8');
  const element = () => ({
    listeners: {},
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    append() {}
  });
  const parts = {
    updateStatus: element(),
    updateCheckNow: element(),
    updateCheckToggle: element(),
    updatePill: element()
  };
  const stored = {};
  let answer;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const context = vm.createContext({
    AbortController,
    setTimeout,
    clearTimeout,
    document: {getElementById: id => parts[id], createElement: element},
    fetch: () => new Promise(resolve => (answer = resolve)),
    chrome: {
      runtime: {getManifest: () => ({version: '3.8.6'})},
      storage: {
        local: {get: async defaults => ({...defaults, ...stored}), set: async items => Object.assign(stored, items)}
      }
    }
  });
  vm.runInContext(source, context);
  await settle();
  assert.ok(answer, 'it asks when opened');
  parts.updateCheckToggle.checked = false;
  await parts.updateCheckToggle.listeners.change();
  answer({ok: true, json: async () => ({tag_name: 'v9.9.9'})});
  await settle();
  await settle();
  assert.equal(parts.updateCheckNow.disabled, true);
  assert.equal(parts.updateStatus.textContent, '確認しない設定です。');
  assert.equal(parts.updatePill.hidden, true);
});

test('Mac 版ミュージック風の画面: the switch stays under the pointer when the row above it comes and goes', () => {
  const source = readFileSync(new URL('../extension/popup/apple-shell-popup.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  assert.match(html, /class="settings-content"/);
  const themeRow = {hidden: false};
  const content = {scrollTop: 300};
  const row = {getBoundingClientRect: () => ({top: 700 - content.scrollTop - (themeRow.hidden ? 56 : 0)})};
  const toggle = {addEventListener() {}, closest: () => row};
  const watchers = [];
  const context = vm.createContext({
    document: {
      getElementById: id => ({appleShellToggle: toggle, musicGlassQuickRow: themeRow})[id] || null,
      querySelector: name => (name === '.settings-content' ? content : null)
    },
    chrome: {
      runtime: {},
      storage: {
        local: {get: (defaults, done) => done(defaults), set() {}},
        onChanged: {addListener: fn => watchers.push(fn)}
      }
    }
  });
  vm.runInContext(source, context);
  const place = row.getBoundingClientRect().top;
  for (const newValue of [false, true, false]) {
    for (const fn of watchers) fn({appleShellEnabled: {newValue}}, 'local');
    assert.equal(themeRow.hidden, newValue);
    assert.equal(row.getBoundingClientRect().top, place);
  }
});

test('アップデートの欄: with a newer version out the row says so and its button downloads the newest', async () => {
  const show = async latest => {
    const parts = {};
    const part = id => (parts[id] ||= {id, textContent: '', hidden: false, addEventListener() {}});
    const c = vm.createContext({
      document: {getElementById: part},
      chrome: {
        runtime: {getManifest: () => ({version: '3.8.6'})},
        storage: {
          local: {get: async () => ({ytmlsUpdateCheckEnabled: true, ytmlsUpdateLatest: latest}), set: async () => {}}
        }
      }
    });
    vm.runInContext(readFileSync(new URL('../extension/popup/update-check.js', import.meta.url), 'utf8'), c);
    await new Promise(resolve => setTimeout(resolve, 5));
    return parts;
  };
  const newer = await show({version: 'v3.8.7', checkedAt: Date.now()});
  assert.equal(newer.updateTitle.textContent, '新しいバージョンがあります');
  assert.equal(newer.updateStatus.textContent, '今は v3.8.6');
  assert.equal(newer.updateCheckNow.hidden, true);
  assert.equal(newer.updateDownload.hidden, false);
  assert.match(newer.updateDownload.href, /\/releases\/latest$/);
  const same = await show({version: 'v3.8.6', checkedAt: Date.now()});
  assert.equal(same.updateTitle.textContent, '新しいバージョン');
  assert.match(same.updateStatus.textContent, /^最新です（v3\.8\.6）/);
  assert.equal(same.updateCheckNow.hidden, false);
  assert.equal(same.updateDownload.hidden, true);
});
