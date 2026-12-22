// The settings page shown in the middle of YouTube Music (settings-overlay.js) instead of the toolbar
// popup: it fills its frame, and Escape asks the page to close it.
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('embedded') || window.top === window) return;
  document.documentElement.classList.add('ytmls-embedded');
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // An open pop-up list closes first, as usual.
    try {
      if (document.querySelector('select:open')) return;
    } catch (_) {}
    window.parent.postMessage({type: 'ytmls-settings-close'}, 'https://music.youtube.com');
  });
})();
