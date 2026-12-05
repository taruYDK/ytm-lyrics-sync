  // Native disabled tabs cannot be activated reliably. Keep their state intact
  // and provide an extension-owned button/view instead.
  let externalLyricsOpen = false;
  let externalLyricsHost = null;
  let externalLyricsButton = null;
  let externalLyricsTab = null;
  const externalHiddenContent = new Set();

  // Whether a tab label may carry the class (the whole page is searched for it only then).
  let externalNativeLabelMayExist = false;
  let externalLyricsDocumentListeners = false;
  function restoreExternalBackdrop() {
    for (const el of externalHiddenContent) el.classList.remove('ytmls-external-obscured');
    externalHiddenContent.clear();
    if (!externalNativeLabelMayExist) return;
    externalNativeLabelMayExist = false;
    document.querySelectorAll('.ytmls-external-native-label').forEach(el => el.classList.remove('ytmls-external-native-label'));
  }

  function hideExternalBackdrop(side, tab) {
    // Hide only content branches, preserving the native tabs and page backdrop.
    const tabs = tab.closest('#tabs, tp-yt-paper-tabs, paper-tabs, [role="tablist"]') || tab.parentElement;
    const visit = parent => {
      for (const el of parent.children) {
        if (el === tabs) continue;
        if (el.contains(tabs)) { visit(el); continue; }
        el.classList.add('ytmls-external-obscured');
        externalHiddenContent.add(el);
      }
    };
    if (side.contains(tabs)) visit(side);
    else for (const el of side.children) {
      el.classList.add('ytmls-external-obscured'); externalHiddenContent.add(el);
    }
  }

  function nativeLyricsDisabled(tab) {
    return !!tab && (tab.hasAttribute('disabled') || tab.getAttribute('aria-disabled') === 'true');
  }

  function closeExternalLyrics() {
    // Already closed with nothing to put back (called on every tick while the extension is off).
    if (!externalLyricsOpen && (!externalLyricsHost || externalLyricsHost.hidden) && !externalHiddenContent.size && !externalNativeLabelMayExist &&
        !document.documentElement.classList.contains('ytmls-external-lyrics-open')) return;
    externalLyricsOpen = false;
    if (document.documentElement.classList.contains('ytmls-external-lyrics-open')) {
      document.documentElement.classList.remove('ytmls-external-lyrics-open');
      document.querySelector('.ytmls-tabs-segment')?.glassSegment?.sync();
    }
    if (externalLyricsHost) externalLyricsHost.hidden = true;
    restoreExternalBackdrop();
  }

  function openExternalLyrics() {
    if (!STATE.enabled || !externalLyricsButton || externalLyricsButton.hidden) return false;
    externalLyricsOpen = true;
    // The tabs' glass bead marks this 歌詞 (YouTube Music's own lyrics tab stays unselectable).
    document.documentElement.classList.add('ytmls-external-lyrics-open');
    document.querySelector('.ytmls-tabs-segment')?.glassSegment?.sync();
    ensureLyricsMount();
    checkTrackChange().catch(() => {});
    return true;
  }

  function maintainExternalLyricsTab() {
    const tab = findLyricsTabButton();
    if (externalLyricsTab && externalLyricsTab !== tab) closeExternalLyrics();
    externalLyricsTab = tab;
    // Songs with YouTube Music lyrics (most) stop here, before anything is measured: this runs every
    // 300ms, and measuring made the browser lay the page out each time.
    if (!STATE.enabled || !nativeLyricsDisabled(tab)) {
      if (externalLyricsOpen || externalLyricsHost?.hidden === false) closeExternalLyrics();
      if (externalLyricsButton && !externalLyricsButton.hidden) externalLyricsButton.hidden = true;
      // The tab's own label was cleared for the button: give it back, or the tab would be blank.
      if (tab?.classList.contains('ytmls-external-native-label')) tab.classList.remove('ytmls-external-native-label');
      return;
    }
    const side = document.querySelector('ytmusic-player-page #side-panel') || document.querySelector('#side-panel');
    const rect = tab?.getBoundingClientRect();
    const sideRect = side?.getBoundingClientRect();
    const usable = STATE.enabled && nativeLyricsDisabled(tab) && rect?.width > 0 && rect?.height > 0 &&
      sideRect?.width > 0 && sideRect?.bottom > rect.bottom && isVisibleRenderer(tab) && isVisibleRenderer(side);
    if (!usable) {
      if (externalLyricsOpen || externalLyricsHost?.hidden === false) closeExternalLyrics();
      if (externalLyricsButton && !externalLyricsButton.hidden) externalLyricsButton.hidden = true;
      // The tab's own label was cleared for the button: give it back, or the tab would be blank.
      if (tab?.classList.contains('ytmls-external-native-label')) tab.classList.remove('ytmls-external-native-label');
      return;
    }
    // Made again when the page threw it away (the old reference would point at a detached button).
    if (!externalLyricsButton?.isConnected || !externalLyricsHost?.isConnected) {
      externalLyricsButton?.remove(); externalLyricsHost?.remove();
      externalLyricsButton = document.createElement('button');
      externalLyricsButton.id = 'ytmls-external-tab';
      externalLyricsButton.textContent = '歌詞';
      externalLyricsButton.setAttribute('aria-description', '外部歌詞を表示・検索');
      externalLyricsButton.setAttribute('aria-description', '歌詞（外部歌詞を検索）');
      externalLyricsButton.addEventListener('click', openExternalLyrics);
      document.body.append(externalLyricsButton);
      externalLyricsHost = document.createElement('section');
      externalLyricsHost.id = 'ytmls-external-view';
      externalLyricsHost.setAttribute('aria-label', '外部歌詞');
      document.body.append(externalLyricsHost);
    }
    if (!externalLyricsDocumentListeners) {
      externalLyricsDocumentListeners = true;
      document.addEventListener('click', event => {
        if (closestTabLikeElement(event.target)) {
          closeExternalLyrics();
          ensureLyricsMount();
        }
      }, true);
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && externalLyricsOpen) {
          closeExternalLyrics(); ensureLyricsMount(); externalLyricsButton?.focus();
        }
      });
    }
    externalLyricsButton.hidden = false;
    if (!tab.classList.contains('ytmls-external-native-label')) { tab.classList.add('ytmls-external-native-label'); externalNativeLabelMayExist = true; }
    const label = tab.querySelector('yt-formatted-string, .tab-content') || tab;
    const type = getComputedStyle(label);
    Object.assign(externalLyricsButton.style, {fontFamily: type.fontFamily, fontSize: type.fontSize, fontWeight: type.fontWeight, letterSpacing: type.letterSpacing});
    if (externalLyricsOpen) hideExternalBackdrop(side, tab);
    Object.assign(externalLyricsButton.style, {left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px'});
    const bottom = Math.min(sideRect.bottom, document.querySelector('ytmusic-player-bar')?.getBoundingClientRect().top || innerHeight, innerHeight);
        // Align the external lyrics surface with the visible tabs, including the
    // widened left edge on wide screens. Native lyrics keep their own layout.
    const tabs = document.querySelector('ytmusic-player-page tp-yt-paper-tabs') || document.querySelector('ytmusic-player-page [role="tablist"]');
    const tabsRect = tabs?.getBoundingClientRect();
    const left = tabsRect?.width > 0 ? tabsRect.left : sideRect.left;
    const right = tabsRect?.width > 0 ? tabsRect.right : sideRect.right;
    Object.assign(externalLyricsHost.style, {left: left + 'px', top: rect.bottom + 'px', width: Math.max(0, right - left) + 'px', height: Math.max(0, bottom - rect.bottom) + 'px'});
    externalLyricsHost.hidden = !externalLyricsOpen;
    externalLyricsButton.setAttribute('aria-expanded', String(externalLyricsOpen));
  }
