// The settings list (extension/shared/settings-schema.js) and every place that uses it: the settings screen,
// the page, the backup and the check before a restore. A setting added to the list is covered here.
import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
import {SETTINGS, settingsContext} from './sources.mjs';
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const flags = plain(SETTINGS.names('flag'));
const choices = plain(SETTINGS.names('choice'));
const html = read('extension/popup/popup.html');

function popup(saved = {}) {
  const elements = new Map();
  const writes = [];
  const state = {fail: false, saved};
  const element = id => ({
    id,
    options: [],
    handlers: {},
    appendChild(o) {
      this.options.push(o);
    },
    append() {},
    replaceChildren() {},
    removeAttribute(k) {
      delete this[k];
    },
    setAttribute() {},
    addEventListener(type, fn) {
      this.handlers[type] = fn;
    },
    classList: {add() {}, remove() {}},
    dataset: {}
  });
  const document = {
    addEventListener() {},
    createElement: () => element(''),
    getElementById(id) {
      if (!html.includes(`id="${id}"`)) return null;
      if (!elements.has(id)) elements.set(id, element(id));
      return elements.get(id);
    }
  };
  const chrome = {
    runtime: {getManifest: () => ({version: 'test'})},
    storage: {
      local: {get() {}},
      sync: {
        get: (defaults, cb) => {
          delete chrome.runtime.lastError;
          cb({
            ...defaults,
            ...Object.fromEntries(
              Object.keys(defaults)
                .filter(k => k in state.saved)
                .map(k => [k, state.saved[k]])
            )
          });
        },
        set(values, cb) {
          writes.push(plain(values));
          if (state.fail) chrome.runtime.lastError = {message: 'quota'};
          else Object.assign(state.saved, values);
          cb();
          delete chrome.runtime.lastError;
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
  vm.runInContext(read('extension/popup/popup.js'), c);
  vm.runInContext(read('extension/popup/provider-list.js'), c);
  return {writes, state, el: id => document.getElementById(id)};
}

test('settings screen: every switch and choice in the list is on the page and starts as the list says', () => {
  for (const key of flags) {
    const tag = html.match(new RegExp(`<input[^>]*id="${key}Toggle"[^>]*>`))?.[0];
    assert.ok(tag, key + ' has a switch');
    assert.equal(
      /\bchecked\b/.test(tag),
      SETTINGS.spec(key).fallback,
      key + ' looks as it starts, before the settings are read'
    );
  }
  for (const key of choices) {
    const select = html.match(new RegExp(`<select id="${key}"[\\s\\S]*?</select>`))?.[0];
    assert.ok(select, key + ' has a choice');
    assert.deepEqual(
      [...select.matchAll(/value="([^"]*)"/g)].map(m => m[1]),
      plain(SETTINGS.spec(key).options).map(String),
      key
    );
  }
  for (const id of ['fontSizeSelect', 'trackingPosition', 'manualScrollReturnMs', 'providerList']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
});

test('settings screen: each switch shows its saved value, saves its change, and goes back when the save fails', () => {
  for (const key of flags) {
    const start = SETTINGS.spec(key).fallback;
    const p = popup({[key]: !start});
    const box = p.el(key + 'Toggle');
    assert.equal(box.checked, !start, key + ' shows what was saved');
    box.checked = start;
    box.handlers.change();
    assert.deepEqual(p.writes, [{[key]: start}], key);
    p.state.fail = true;
    box.checked = !start;
    box.handlers.change();
    assert.equal(box.checked, start, key + ' is back as saved');
    // Said on the page (it was a hover text only).
    assert.match(p.el('saveError').textContent, /保存できませんでした/);
  }
});

test('settings screen: each choice saves the value itself (a number as a number); an unknown saved value shows the usual one', () => {
  for (const key of choices) {
    const {options, fallback} = SETTINGS.spec(key);
    const p = popup({[key]: 'なし'});
    const select = p.el(key);
    assert.equal(select.value, String(fallback), key);
    for (const option of options) {
      select.value = String(option);
      select.handlers.change();
      assert.strictEqual(p.writes.at(-1)[key], option);
    }
  }
  const p = popup({fontSize: 40});
  const size = p.el('fontSizeSelect');
  assert.equal(size.value, '40');
  size.value = '24';
  size.handlers.change();
  assert.deepEqual(p.writes, [{fontSize: 24, uiVersion: 9}]);
});

test('page: every setting the page uses is in the list, starts from it, and follows a change made in the settings screen', () => {
  const state = read('src/content/state.js');
  const c = settingsContext({document: {}, setTimeout});
  vm.runInContext(state + '\nglobalThis.out = {PAGE_SETTINGS, STATE};', c);
  const {PAGE_SETTINGS, STATE} = c.out;
  for (const key of PAGE_SETTINGS) assert.deepEqual(plain(STATE[key]), plain(SETTINGS.spec(key).fallback), key);
  let changed;
  const none = () => {};
  Object.assign(c, {
    chrome: {
      runtime: {},
      storage: {
        sync: {get: (defaults, cb) => cb({...defaults, uiVersion: 9}), remove: none, set: none},
        onChanged: {
          addListener: fn => {
            changed = fn;
          }
        }
      }
    },
    applySettings: none,
    tick: none,
    refreshLyricsReadings: none,
    scheduleTrackingRealignment: none,
    isManualScrollPaused: () => false,
    getVideoElement: () => null,
    getAuthoritativeVideoId: () => 'song',
    armLyricsAutoOpenIfNeeded: none,
    cancelLyricsAutoOpen: none,
    deleteLyricsCacheForVideoId: none,
    restartLyricsSearch: none,
    followSavedData: none,
    TRACK_TIMING_OFFSETS_STORAGE_KEY: 'a',
    LYRICS_EDITS_STORAGE_KEY: 'b',
    MANUAL_SEARCH_STORAGE_KEY: 'c',
    PINNED_LYRICS_STORAGE_KEY: 'd',
    LOCAL_LYRICS_STORAGE_KEY: 'e'
  });
  vm.runInContext(read('src/content/settings.js'), c);
  c.loadSettings();
  for (const key of PAGE_SETTINGS.filter(key => flags.includes(key))) {
    changed({[key]: {newValue: false}}, 'sync');
    assert.equal(STATE[key], false, key);
    changed({[key]: {newValue: true}}, 'local');
    assert.equal(STATE[key], false, key + ': another storage area does not count');
    changed({[key]: {}}, 'sync');
    assert.equal(STATE[key], true, key + ' removed: back to its start');
  }
  changed({lyricsWeight: {newValue: 'heavy'}}, 'sync');
  assert.equal(STATE.lyricsWeight, 'heavy');
  changed({providerEnabled: {newValue: {lrclib: false}}}, 'sync');
  assert.equal(STATE.providerEnabled.lrclib, false);
  assert.equal(STATE.providerEnabled.unison, true);
});

test('backup: every setting is saved and checked; settings from older versions still pass, a wrong value does not', () => {
  const c = settingsContext({});
  vm.runInContext(read('extension/shared/backup-validation.js'), c);
  const check = data => c.YTMLSBackupValidation.sync(data);
  const keys = plain(SETTINGS.backupKeys);
  for (const key of [
    ...flags,
    ...choices,
    'fontSize',
    'trackingPosition',
    'manualScrollReturnMs',
    'providerOrder',
    'providerEnabled',
    'uiVersion',
    'fullscreenAlign'
  ]) {
    assert.ok(keys.includes(key), key);
  }
  for (const key of plain(SETTINGS.names('old'))) assert.ok(!keys.includes(key), key + ' is not written any more');
  check(plain(SETTINGS.defaults(...keys)));
  for (const key of keys) assert.throws(() => check({[key]: {wrong: 1}}), new RegExp(key), key);
  check({trackingEnabled: false, backupReminderThreshold: 10, wordTrackingStyle: 'silky', somethingNewer: 1});
  assert.throws(() => check({trackingEnabled: 'off'}));
  assert.throws(() => check({fontSize: 9}));
  assert.throws(() => check({trackingPosition: 66}));
  assert.throws(() => check({pauseFadeMs: 100}));
});

test('the settings list is loaded before everything that uses it', () => {
  const before = (text, first, second) =>
    assert.ok(text.indexOf(first) >= 0 && text.indexOf(first) < text.indexOf(second), second);
  before(html, 'shared/settings-schema.js', '"popup.js"');
  before(read('extension/backup/backup.html'), 'shared/settings-schema.js', 'shared/backup-validation.js');
  before(read('extension/background/background.js'), 'shared/settings-schema.js', 'shared/backup-validation.js');
  const js = JSON.parse(read('extension/manifest.json'))
    .content_scripts.map(c => c.js)
    .find(js => js.includes('page/content.js'));
  assert.equal(js[0], 'shared/settings-schema.js');
  // One list only: nobody keeps defaults of their own.
  for (const file of [
    'src/content/settings.js',
    'src/content/state.js',
    'extension/popup/popup.js',
    'extension/backup/backup.js',
    'extension/page/space-playback.js'
  ]) {
    assert.doesNotMatch(read(file), /(wordGlow|outroNextSong|levelSongs|pauseFadeMs): (true|false|300)/, file);
  }
});

test('settings screen: a failed save of the scroll settings or the lyrics sources puts them back too', () => {
  const popupJs = read('extension/popup/popup.js');
  const list = read('extension/popup/provider-list.js');
  assert.match(
    popupJs,
    /if \(error\) chrome\.storage\.sync\.get\(YTMLSSettings\.defaults\("trackingPosition", "manualScrollReturnMs"\)[\s\S]*?revision === trackingSaveRevision\) showTrackingSettings\(data\);/
  );
  assert.match(list, /if \(error\) showSavedProviders\(\);/);
  assert.match(
    list,
    /function showSavedProviders\(\) \{[\s\S]*?if \(chrome\.runtime\.lastError\) return;[\s\S]*?renderProviderList\(\);/
  );
});
