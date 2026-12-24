import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
import {settingsContext, SETTINGS} from './sources.mjs';
const read = name =>
  fs.readFileSync(new URL('../' + (name.startsWith('src/') ? '' : 'extension/') + name, import.meta.url), 'utf8');
test('backup page: invalid sync settings are rejected before either storage area is written', async () => {
  for (const backup of [
    {sync: {trackingPosition: 500}, local: {ytmlsLocalLyricsV200: {song: {rawLrc: '[00:00]valid'}}}}
  ]) {
    let writes = 0;
    const elements = new Map();
    const document = {
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, {
            handlers: {},
            addEventListener(name, fn) {
              this.handlers[name] = fn;
            }
          });
        }
        return elements.get(id);
      },
      querySelectorAll: () => []
    };
    const c = settingsContext({
      document,
      askConfirm: async () => true,
      chrome: {storage: {sync: {set: () => writes++}}, runtime: {}},
      selectedTracks: new Set(),
      mutateData: () => writes++
    });
    vm.runInContext(read('shared/backup-validation.js'), c);
    vm.runInContext(read('backup/backup.js'), c);
    elements.get('importFile').files = [
      {size: 100, text: async () => JSON.stringify({format: 'ytm-lyrics-sync-backup', formatVersion: 1, ...backup})}
    ];
    await elements.get('importFile').handlers.change();
    // Asked by the settings around it as soon as backup.js has run, before the page's other scripts.
    assert.equal(c.ytmlsBackupPage.busy(), false);
    assert.equal(writes, 0);
    assert.match(elements.get('status').textContent, /形式が不正/);
  }
});

test('partial backup import reports rejected songs and requests a preserving merge', async () => {
  const elements = new Map();
  const operations = [];
  const prompts = [];
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          handlers: {},
          addEventListener(name, fn) {
            this.handlers[name] = fn;
          }
        });
      }
      return elements.get(id);
    },
    querySelectorAll: () => []
  };
  const c = settingsContext({
    document,
    askConfirm: async ({text}) => {
      prompts.push(text);
      return true;
    },
    chrome: {storage: {sync: {}, local: {get: (keys, cb) => cb({ytmlsLocalLyricsV200: {x: {}, y: {}}})}}, runtime: {}},
    showChanged: async (message, el) => {
      el.textContent = message;
    },
    selectedTracks: new Set(),
    refreshSavedTracks: async () => {},
    mutateData: async op => operations.push(op)
  });
  vm.runInContext(read('shared/backup-validation.js'), c);
  vm.runInContext(read('backup/backup.js'), c);
  elements.get('importFile').files = [
    {
      size: 100,
      text: async () =>
        JSON.stringify({
          format: 'ytm-lyrics-sync-backup',
          formatVersion: 1,
          exportedAt: '2026-12-22T03:00:00.000Z',
          sync: {},
          local: {ytmlsLocalLyricsV200: {bad: {rawLrc: 42}, good: {rawLrc: '[00:00]good'}}}
        })
    }
  ];
  await elements.get('importFile').handlers.change();
  assert.equal(operations.length, 1);
  assert.equal(operations[0].merge, true);
  assert.deepEqual(Object.keys(operations[0].data.ytmlsLocalLyricsV200), ['good']);
  assert.match(prompts[0], /^2026年12月2\d日.*に書き出したファイル\n曲のデータ：1曲（今は2曲）/);
  assert.match(prompts[0], /1件/);
  assert.match(prompts[0], /バックアップにない曲は、今のまま残します/);
  assert.doesNotMatch(prompts[0], /置き換えます/);
  assert.match(elements.get('status').textContent, /1件.*保持/);
});

test('fullscreen lyric alignment is part of the backup and only accepts left or center', () => {
  const v = settingsContext({});
  vm.runInContext(fs.readFileSync(new URL('../extension/shared/backup-validation.js', import.meta.url), 'utf8'), v);
  assert.doesNotThrow(() => v.YTMLSBackupValidation.sync({fullscreenAlign: 'center'}));
  assert.throws(() => v.YTMLSBackupValidation.sync({fullscreenAlign: 'right'}));
  assert.ok(SETTINGS.backupKeys.includes('fullscreenAlign'));
});

test('word glow setting is backed up and must be a boolean', () => {
  const v = settingsContext({});
  vm.runInContext(fs.readFileSync(new URL('../extension/shared/backup-validation.js', import.meta.url), 'utf8'), v);
  assert.doesNotThrow(() => v.YTMLSBackupValidation.sync({wordGlow: false}));
  assert.throws(() => v.YTMLSBackupValidation.sync({wordGlow: 'off'}));
  assert.ok(SETTINGS.backupKeys.includes('wordGlow'));
});

test('the backup page opens inside the settings, and asks its own questions', () => {
  const popup = read('popup/popup.html');
  const view = read('popup/backup-view.js');
  // Kept as links, so ctrl+click still opens a tab.
  assert.equal((popup.match(/data-backup-view/g) || []).length, 2);
  assert.match(popup, /<script src="popup-navigation\.js"><\/script>\s*<script src="backup-view\.js"><\/script>/);
  // Leaving in the middle of a restore keeps the frame, and with it the restore.
  assert.match(view, /if \(!page\(\)\?\.busy\(\)\) \{\s*frame\?\.remove\(\);/);
  assert.match(view, /page\(\)\?\.restored\(\)/);
  // …and when it ends after that, the settings show the new values.
  assert.match(view, /'ytmls-backup-idle', refresh/);
  assert.match(
    read('backup/backup.js'),
    /if \(!busy\) globalThis\.dispatchEvent\?\.\(new Event\('ytmls-backup-idle'\)\)/
  );
  const page = read('backup/backup.html');
  assert.ok(page.indexOf('confirm.js') < page.indexOf('"backup.js"'), 'the question is there before it is asked');
  // The browser's own confirm() is not reliable in a frame of another site.
  for (const name of ['backup/backup.js', 'backup/data-manager.js']) {
    assert.doesNotMatch(read(name), /window\.confirm|[^A-Za-z]confirm\(/, name);
    assert.match(read(name), /await askConfirm\(/, name);
  }
});

test('after a restore the settings show the new values without reloading (a search lost its first letter)', () => {
  const view = read('popup/backup-view.js');
  assert.doesNotMatch(view, /location\.reload|replaceState/);
  for (const [name, file] of [
    ['ytmlsShowSavedSettings', 'popup.js'],
    ['ytmlsShowSavedProviders', 'provider-list.js'],
    ['ytmlsRefreshSavedData', 'popup.js']
  ]) {
    assert.ok(view.includes(`globalThis.${name}?.()`), name);
    assert.ok(read('popup/' + file).includes(`globalThis.${name} = `), name);
  }
});

test('a backup holds every setting on the settings screen, also those of the screen', () => {
  const popup = read('popup/popup.html');
  const code = ['apple-shell-popup', 'music-glass-quick', 'motion-popup', 'update-check']
    .map(name => read(`popup/${name}.js`))
    .concat(read('shared/switch-lens.js'))
    .join('\n');
  const device = Object.keys(SETTINGS.DEVICE);
  for (const key of device) assert.ok(code.includes(key), key + ' is saved by its switch');
  // Each switch and choice on the page belongs to one of the two lists.
  const screen = {
    musicGlassQuickToggle: 'musicGlassEnabled',
    appleShellToggle: 'appleShellEnabled',
    jacketBackground: 'appleAmbientEnabled',
    appleSideAutohideToggle: 'appleSideAutohide',
    appleAlbumButtonsToggle: 'appleAlbumButtons',
    ytmCommentsToggle: 'hideYtmComments',
    musicGlassScrollbarToggle: 'musicGlassHideScrollbar',
    motionToggle: 'ytmlsExtraMotionEnabled',
    switchLensToggle: 'ytmlsSwitchLens',
    updateCheckToggle: 'ytmlsUpdateCheckEnabled'
  };
  const ids = [...popup.matchAll(/<(?:input|select)[^>]*\sid="([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids.length > 30, 'the page was read');
  for (const id of ids.filter(id => id !== 'settingsSearch')) {
    const key = id.replace(/Toggle$|Select$/, '');
    assert.ok(SETTINGS.backupKeys.includes(key) || device.includes(screen[id]), id + ' is in a backup');
  }
  assert.match(read('backup/backup.js'), /device: selectKeys\(device, DEVICE_KEYS\)/);
});
