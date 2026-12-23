import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

// The browser's downloads, small: `end` settles the one that was started.
function setup({refuse} = {}) {
  const src = fs.readFileSync(new URL('../extension/shared/backup-download.js', import.meta.url), 'utf8');
  const area = () => {
    const data = {};
    return {
      data,
      get: async key => (key in data ? {[key]: data[key]} : {}),
      set: async values => void Object.assign(data, values),
      remove: async key => void delete data[key]
    };
  };
  const local = area();
  const session = area();
  const listeners = new Set();
  const revoked = [];
  let item = null;
  const chrome = {
    runtime: {id: 'self'},
    storage: {local, session},
    downloads: {
      onChanged: {addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn)},
      download: async options => {
        if (refuse) throw new Error(refuse);
        item = {id: 7, state: 'in_progress', byExtensionId: 'self', ...options};
        return 7;
      },
      search: async ({id}) => (item && item.id === id ? [item] : [])
    }
  };
  const context = vm.createContext({
    chrome,
    URL: {createObjectURL: () => 'blob:x', revokeObjectURL: u => revoked.push(u)}
  });
  vm.runInContext(src, context);
  const end = (state, error) => {
    Object.assign(item, {state, error});
    for (const fn of [...listeners]) fn({id: 7, state: {current: state}});
  };
  const wait = () => new Promise(resolve => setTimeout(resolve, 5));
  return {api: context.YTMLSBackupDownload, local, session, listeners, revoked, end, wait, item: () => item};
}

test('backup export: counted once the file is saved, not while the place to save is being chosen', async () => {
  const s = setup();
  const saved = s.api.save({}, 'a.json', 123);
  await s.wait();
  assert.equal(s.item().filename, 'a.json');
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, undefined);
  s.end('complete');
  assert.equal(await saved, true);
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, 123);
  assert.equal(Object.keys(s.session.data).length + s.listeners.size, 0, 'nothing left behind');
  assert.equal(s.revoked.length, 1);
});

test('backup export: cancelled in the "save as" window, it is not counted', async () => {
  const s = setup();
  const saved = s.api.save({}, 'a.json', 123);
  await s.wait();
  s.end('interrupted', 'USER_CANCELED');
  assert.equal(await saved, false);
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, undefined);
  assert.equal(Object.keys(s.session.data).length + s.listeners.size, 0);
  assert.equal(await setup({refuse: 'Download canceled by the user'}).api.save({}, 'a.json', 1), false);
});

test('backup export: a disk that is full is an error, not a cancel', async () => {
  const s = setup();
  const saved = s.api.save({}, 'a.json', 123).catch(error => error.message);
  await s.wait();
  s.end('interrupted', 'FILE_NO_SPACE');
  assert.equal(await saved, '空き容量を増やして、もう一度お試しください（FILE_NO_SPACE）');
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, undefined);
});

test('backup export: with the popup closed meanwhile, the background counts it; other downloads never', async () => {
  const s = setup();
  void s.api.save({}, 'a.json', 123); // its page goes away: never told how it ended
  await s.wait();
  s.listeners.clear();
  const done = {id: 7, state: {current: 'complete'}};
  s.item().byExtensionId = undefined;
  await s.api.noteEnd(done);
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, undefined, 'a download of the person');
  s.item().byExtensionId = 'self';
  await s.api.noteEnd(done);
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, 123);
  await s.session.remove('ytmlsBackupExportPending');
  delete s.local.data.ytmlsBackupExportStartedAt;
  await s.api.noteEnd(done);
  assert.equal(s.local.data.ytmlsBackupExportStartedAt, undefined, 'no export going on');
});
