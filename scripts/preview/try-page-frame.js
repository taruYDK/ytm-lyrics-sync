// First in the settings and backup pages of the try-out page (try-page.mjs). Inside an app's own view
// each frame is shut off from the others, so all they need goes by messages: chrome.* to the page below
// (try-page-shim.js answers), and what the settings and the backup page tell each other.
(() => {
  'use strict';
  const {manifest, inBackup} = globalThis.tryFrame;
  const host = inBackup ? parent.parent : parent;
  const waiting = new Map();
  const watchers = new Set();
  let calls = 0;
  const call =
    path =>
    (...args) => {
      const done = args.find(arg => typeof arg === 'function');
      const result = new Promise((resolve, reject) => {
        waiting.set(++calls, {resolve, reject});
        host.postMessage({tryCall: calls, path, args: args.filter(arg => typeof arg !== 'function')}, '*');
      });
      if (!done) return result;
      result.then(done, () => done(undefined));
    };
  addEventListener('message', ({data}) => {
    if (data?.tryAnswer) {
      const one = waiting.get(data.tryAnswer);
      waiting.delete(data.tryAnswer);
      if (data.error) one?.reject(new Error(data.error));
      else one?.resolve(data.value);
    } else if (data?.tryChanges) {
      for (const fn of watchers) fn(data.tryChanges, data.area);
    } else if (data?.tryBackup === 'close') {
      globalThis.ytmlsBackupView?.close();
    } else if (data?.tryBackup) {
      const {busy, restored} = data.tryBackup;
      globalThis.tryFrame.backup = {busy: () => busy, restored: () => restored};
      if (!busy) dispatchEvent(new Event('ytmls-backup-idle'));
    }
  });
  host.postMessage({tryFrameOpen: true}, '*');
  const area = name =>
    Object.fromEntries(['get', 'set', 'remove', 'getBytesInUse'].map(what => [what, call(['storage', name, what])]));
  const saved = [];
  globalThis.chrome = {
    storage: {
      local: area('local'),
      sync: area('sync'),
      session: area('session'),
      onChanged: {addListener: fn => watchers.add(fn), removeListener: fn => watchers.delete(fn)}
    },
    runtime: {
      id: 'try-page',
      getManifest: () => manifest,
      getURL: path => `about:ytmls/${path}`,
      sendMessage: call(['runtime', 'sendMessage']),
      onMessage: {addListener() {}}
    },
    tabs: {
      query: async () => [{id: 1}],
      sendMessage: call(['tabs', 'sendMessage']),
      reload: call(['tabs', 'reload']),
      create: async () => {}
    },
    extension: {getViews: () => []},
    downloads: {
      async download({url, filename}) {
        Object.assign(document.createElement('a'), {href: url, download: filename}).click();
        return saved.push(filename);
      },
      search: async () => [{state: 'complete', byExtensionId: 'try-page'}],
      onChanged: {addListener() {}, removeListener() {}}
    }
  };
  if (!inBackup) return;
  let told = '';
  const tell = () => {
    const page = globalThis.ytmlsBackupPage;
    const state = page && {busy: page.busy(), restored: page.restored()};
    if (!state || JSON.stringify(state) === told) return;
    told = JSON.stringify(state);
    parent.postMessage({tryBackup: state}, '*');
  };
  setInterval(tell, 100);
})();
