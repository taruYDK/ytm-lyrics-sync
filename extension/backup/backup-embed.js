// The backup page shown inside the settings (popup/backup-view.js): in the settings' colours, without
// its own title. Runs in the head, before anything is drawn.
(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  if (!params.has('embedded') || window.parent === window) return;
  document.documentElement.classList.add('is-embedded');
  // The toolbar popup can close when the file window opens, and the chosen file would be lost: there,
  // restoring goes on in a tab.
  if (params.has('popup')) document.documentElement.classList.add('is-in-popup');
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    // A search is cleared first, as usual.
    if (event.target?.type === 'search' && event.target.value) return;
    window.parent.ytmlsBackupView?.close();
  });
})();
