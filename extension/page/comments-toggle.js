// Hide YouTube Music's comments on the Now Playing page (setting, on by default).
// Two shapes are handled without relying on one exact structure:
//  - a "コメント / Comments" tab beside the lyrics tab: the tab is hidden (and left if it was open);
//  - a comments panel: the outermost element in the Now Playing page whose tag or id says "comment".
(() => {
  'use strict';
  const TAB_HIDDEN = 'ytmls-tab-hidden';
  const PANEL_HIDDEN = 'ytmls-comments-hidden';
  let loaded = false;
  let hide = true;

  const isCommentsLabel = text =>
    /^(?:コメント|comments?)(?:[\s\d.,万千kKmM件]*)$/i.test(
      String(text || '')
        .replace(/\s+/g, ' ')
        .trim()
    );
  const looksLikeComments = el => /comment/i.test(el.localName) || /comment/i.test(el.id || '');

  // The Now Playing page, found once and kept while it is on the page (a document-wide look walked
  // past every row of a long playlist first).
  let playerPage = null;
  function nowPlayingPage() {
    if (!playerPage?.isConnected) playerPage = document.querySelector('ytmusic-player-page');
    return playerPage;
  }
  function tabs() {
    return [...(nowPlayingPage()?.querySelectorAll('tp-yt-paper-tab') || [])];
  }

  function applyTabs() {
    const list = tabs();
    for (const tab of list) tab.classList.toggle(TAB_HIDDEN, hide && isCommentsLabel(tab.textContent));
    const open = list.find(tab => tab.classList.contains(TAB_HIDDEN) && tab.getAttribute('aria-selected') === 'true');
    if (open) {
      const next =
        list.find(tab => /歌詞|lyrics/i.test(tab.textContent) && !tab.hasAttribute('disabled')) ||
        list.find(tab => !tab.classList.contains(TAB_HIDDEN) && !tab.hasAttribute('disabled'));
      next?.click();
    }
  }

  // Walking the whole Now Playing page (thousands of parts) is done again only every few seconds,
  // or at once when the page itself is replaced; the tabs are checked on every run (cheap).
  let lastWalk = 0;
  let walkedPage = null;
  function applyPanels() {
    const page = nowPlayingPage();
    const now = Date.now();
    if (page === walkedPage && now - lastWalk < 6000) return;
    walkedPage = page;
    lastWalk = now;
    document.querySelectorAll(`.${PANEL_HIDDEN}`).forEach(el => {
      if (!hide || !page?.contains(el)) el.classList.remove(PANEL_HIDDEN);
    });
    if (!hide || !page) return;
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT, {
      acceptNode: el => {
        if (el.id === 'ytmls-panel' || el.localName === 'tp-yt-paper-tabs') return NodeFilter.FILTER_REJECT;
        return looksLikeComments(el) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    for (let el = walker.nextNode(); el; el = walker.nextNode()) {
      // Keep only the outermost match; its children go with it.
      if (!el.parentElement?.closest(`.${PANEL_HIDDEN}`)) el.classList.add(PANEL_HIDDEN);
    }
  }

  function apply() {
    if (!loaded || document.hidden) return;
    applyTabs();
    applyPanels();
  }

  // hideYtmComments: true (the default) hides the comments; the settings switch コメント欄を表示 is its
  // opposite (apple-shell-popup.js).
  chrome.storage.local.get({hideYtmComments: true}, data => {
    hide = data.hideYtmComments !== false;
    loaded = true;
    apply();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.hideYtmComments) {
      hide = changes.hideYtmComments.newValue !== false;
      lastWalk = 0;
      apply();
    }
  });
  setInterval(apply, 800);
  document.addEventListener('visibilitychange', apply);
})();
