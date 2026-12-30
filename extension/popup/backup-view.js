// The backup page inside the settings: the rows under データ slide it in (settings-view.js) instead of
// opening another tab (a click with ctrl/⌘/shift still does). It is the same page (backup/backup.html),
// in a frame.
(() => {
  'use strict';
  const links = document.querySelectorAll('a[data-backup-view]');
  const pane = links.length && ytmlsSettingsView({id: 'backupView', title: 'バックアップ', back: 'データ・更新'});
  if (!pane) return;
  let frame = null;
  const page = () => frame?.contentWindow?.ytmlsBackupPage;
  // Only the toolbar popup closes by itself when another window takes the focus.
  const inToolbarPopup = () => {
    try {
      return chrome.extension.getViews({type: 'popup'}).includes(window);
    } catch (_) {
      return false;
    }
  };
  function open(link) {
    // Made anew each time, so its list is up to date (kept while it is still saving something: the frame
    // goes on hidden, so leaving in the middle of a restore does not cut it short).
    if (!page()?.busy()) {
      frame?.remove();
      frame = Object.assign(document.createElement('iframe'), {ariaLabel: 'バックアップ'});
      const url = new URL(link.href);
      url.searchParams.set('embedded', '1');
      if (inToolbarPopup()) url.searchParams.set('popup', '1');
      frame.src = url.href;
      pane.view.append(frame);
      // Also when it ends after this page was left.
      frame.addEventListener('load', event => {
        event.target.contentWindow.addEventListener('ytmls-backup-idle', refresh);
      });
    }
    pane.open(link);
  }
  // After a restore (or its undo) the settings behind show the new values. Those of the screen follow the
  // storage by themselves; the others are read here again, not by reloading the page (that came at the
  // first letter of a search, and lost it).
  function refresh() {
    globalThis.ytmlsRefreshSavedData?.();
    if (!page()?.restored()) return;
    globalThis.ytmlsShowSavedSettings?.();
    globalThis.ytmlsShowSavedProviders?.();
    globalThis.ytmlsShowUpdateState?.();
  }
  for (const link of links) {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(link);
    });
  }
  globalThis.ytmlsBackupView = {close: pane.close};
})();
