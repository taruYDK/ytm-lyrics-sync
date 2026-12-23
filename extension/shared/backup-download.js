// The backup file as a download of the browser's, which tells how it ended: a page's own download link
// does not, and an export cancelled in the "save as" window was counted as done.
// Loaded by the backup page (it saves the file and waits) and by the background, which notes the export
// as well: the toolbar popup closes when the "save as" window opens, and its page is gone by then.
globalThis.YTMLSBackupDownload = (() => {
  'use strict';
  const PENDING = 'ytmlsBackupExportPending'; // when the export being saved was started
  const DONE = 'ytmlsBackupExportStartedAt'; // the last one that was kept (backup-reminder.js)
  const count = startedAt => chrome.storage.local.set({[DONE]: startedAt});

  // true: saved. false: cancelled. Anything else that went wrong is thrown.
  async function save(blob, filename, startedAt) {
    const url = URL.createObjectURL(blob);
    let changed = () => {};
    const watch = delta => changed(delta);
    chrome.downloads.onChanged.addListener(watch);
    try {
      await chrome.storage.session.set({[PENDING]: startedAt});
      const id = await chrome.downloads.download({url, filename});
      const {state, error} = await new Promise((resolve, reject) => {
        // Also looked up: a small file may be there before its number is known here.
        const look = () =>
          chrome.downloads.search({id}).then(([item]) => {
            if (!item || item.state !== 'in_progress') resolve(item || {error: 'USER_CANCELED'});
          }, reject);
        changed = delta => {
          if (delta.id === id && delta.state) look();
        };
        look();
      });
      if (state === 'complete') {
        await count(startedAt);
        return true;
      }
      if (error === 'USER_CANCELED') return false;
      throw new Error(error);
    } catch (error) {
      const code = error?.message || '';
      if (/cancel/i.test(code)) return false;
      // The browser's own words are English codes: what to do, in ours, and the code after it.
      const advice = /NO_SPACE/.test(code) ? '空き容量を増やして' : '保存先を変えて';
      throw new Error(`${advice}、もう一度お試しください（${code || '不明'}）`);
    } finally {
      chrome.downloads.onChanged.removeListener(watch);
      URL.revokeObjectURL(url);
      await chrome.storage.session.remove(PENDING).catch(() => {});
    }
  }

  // In the background: only this extension's own download, and only while an export is being saved.
  async function noteEnd(delta) {
    const state = delta.state?.current;
    if (state !== 'complete' && state !== 'interrupted') return;
    const [{[PENDING]: startedAt}, [item]] = await Promise.all([
      chrome.storage.session.get(PENDING),
      chrome.downloads.search({id: delta.id})
    ]);
    if (!startedAt || item?.byExtensionId !== chrome.runtime.id) return;
    if (state === 'complete') await count(startedAt);
    await chrome.storage.session.remove(PENDING);
  }
  return {save, noteEnd};
})();
