// Moving to another YouTube Music page (home, an album, a search …), told to the other parts as the
// event 'ytmls-page-changed' on document. YouTube Music's own 'yt-navigate-finish' no longer comes,
// and the address changes a moment before the new page is drawn: so once the address has changed,
// the first new shelf, header or row is waited for, and the event is sent before it is painted.
// detail.drawn: false when nothing new was drawn (or for the player page, which is not redrawn).
(function () {
  'use strict';
  const navigation = globalThis.navigation;
  if (!navigation?.addEventListener || typeof MutationObserver !== 'function') return;
  const WAIT_MS = 2500;
  const PAGE_PART = /^YTMUSIC-(?!MENU|PLAYER|POPUP|NOTIFICATION).*(SHELF|HEADER|SECTION|GRID|ITEM|PAGE|RESPONSE)/;
  const address = () => location.pathname + location.search;
  let shown = address();
  let watcher = null;
  let timer = 0;
  function tell(drawn) {
    watcher?.disconnect();
    watcher = null;
    clearTimeout(timer);
    document.dispatchEvent(new CustomEvent('ytmls-page-changed', {detail: {drawn}}));
  }
  function moved() {
    if (address() === shown) return;
    shown = address();
    watcher?.disconnect();
    watcher = null;
    clearTimeout(timer);
    const content = document.querySelector('ytmusic-app-layout #content');
    if (location.pathname === '/watch' || !content) {
      tell(false);
      return;
    }
    watcher = new MutationObserver(records => {
      const drawn = records.some(record => [...record.addedNodes].some(node => PAGE_PART.test(node.nodeName)));
      if (drawn) tell(true);
    });
    watcher.observe(content, {childList: true, subtree: true});
    timer = setTimeout(() => tell(false), WAIT_MS);
  }
  navigation.addEventListener('currententrychange', moved);
})();
