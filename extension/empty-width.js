(() => {
  'use strict';
  let scheduled = false;
  let source = null;
  let tabs = null;
  let overlay = null;
  let statusSource = null;
  let statusOverlay = null;
  let playerPage = null;
  // Declared before anything that reads it (update and syncPageMarks), not halfway down the file.
  let appLayout = null;
  const resize = new ResizeObserver(schedule);
  function schedule() {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(update);
    }
  }
  // The source's text (and spinner) is drawn again by the overlay, so only that is made see-through:
  // the 歌詞を追加 / 別の条件で探す buttons below it stay visible and clickable (the whole source was
  // see-through before, so they could be pressed without being seen).
  const textParts = el => [...el.children].filter(child => child.id !== 'ytmls-empty-actions');
  const showText = el => {
    for (const child of textParts(el)) {
      child.style.removeProperty('opacity');
      child.style.removeProperty('translate');
    }
  };
  function clear() {
    if (source) showText(source);
    if (statusSource) statusSource.style.removeProperty('opacity');
    if (statusOverlay) statusOverlay.remove();
    statusSource = null;
    statusOverlay = null;
    if (overlay) overlay.remove();
    source = null;
    tabs = null;
    overlay = null;
    resize.disconnect();
  }
  function update() {
    scheduled = false;
    // By id and inside the Now Playing page (kept once found): document-wide looks walked past every
    // row of a long playlist first, and this runs on every song change.
    // Inside the panel: the song-change crossfade copy of the old list, left in the page for a
    // moment, still carries these ids.
    const next = document.getElementById('ytmls-panel')?.querySelector('#ytmls-empty, #ytmls-searching') || null;
    if (!playerPage?.isConnected) playerPage = document.querySelector('ytmusic-player-page');
    const nextTabs =
      playerPage &&
      (playerPage.querySelector('tp-yt-paper-tabs') ||
        playerPage.querySelector('[role=tablist]') ||
        playerPage.querySelector('#tabs') ||
        playerPage.querySelector('paper-tabs'));
    if (!next || !nextTabs || !next.isConnected) {
      clear();
      return;
    }
    if (source !== next || tabs !== nextTabs) {
      clear();
      source = next;
      tabs = nextTabs;
      overlay = document.createElement('div');
      overlay.id = 'ytmls-empty-width-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      document.body.appendChild(overlay);
      resize.observe(source);
      resize.observe(tabs);
    }
    const box = source.getBoundingClientRect();
    const tabBox = tabs.getBoundingClientRect();
    if (!appLayout?.isConnected) appLayout = document.querySelector('ytmusic-app-layout');
    const layout = appLayout;
    const pageOpen = !layout || layout.hasAttribute('player-page-open') || layout.hasAttribute('player-fullscreened');
    const visible =
      pageOpen &&
      box.width > 0 &&
      box.height > 0 &&
      tabBox.width > 0 &&
      getComputedStyle(source).visibility !== 'hidden' &&
      getComputedStyle(tabs).visibility !== 'hidden';
    if (!visible) {
      overlay.style.display = 'none';
      showText(source);
      if (statusOverlay) statusOverlay.style.display = 'none';
      if (statusSource) statusSource.style.removeProperty('opacity');
      return;
    }
    const sourceStyle = getComputedStyle(source);
    const searching = source.id === 'ytmls-searching';
    const main = source.querySelector(searching ? '.ytmls-searching-main' : '.ytmls-empty-main');
    const sub = source.querySelector(searching ? '.ytmls-searching-sub' : '.ytmls-empty-sub');
    if (!main || !sub) {
      overlay.style.display = 'none';
      showText(source);
      return;
    }
    const key = main.textContent + '\n' + sub.textContent;
    if (overlay.dataset.text !== key) {
      overlay.replaceChildren(
        ...textParts(source).map(child => {
          const copy = child.cloneNode(true);
          copy.style.removeProperty('opacity');
          return copy;
        })
      );
      overlay.dataset.text = key;
    }
    // With the buttons showing below the text, the text sits higher in the box by their height.
    const actions = source.querySelector('#ytmls-empty-actions');
    const below =
      actions && !actions.hidden && actions.offsetHeight
        ? actions.offsetHeight + (parseFloat(sourceStyle.rowGap) || parseFloat(sourceStyle.gap) || 0)
        : 0;
    const mainStyle = getComputedStyle(main);
    const subStyle = getComputedStyle(sub);
    Object.assign(overlay.style, {
      position: 'fixed',
      boxSizing: 'border-box',
      left: tabBox.left + 'px',
      top: box.top + 'px',
      width: tabBox.width + 'px',
      height: box.height + 'px',
      display: 'flex',
      flexDirection: searching ? 'row' : 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: sourceStyle.gap,
      padding: `32px 32px ${32 + below}px`,
      textAlign: searching ? 'left' : 'center',
      color: sourceStyle.color,
      pointerEvents: 'none',
      zIndex: '99',
      fontFamily: sourceStyle.fontFamily,
      letterSpacing: sourceStyle.letterSpacing
    });
    Object.assign(overlay.querySelector(searching ? '.ytmls-searching-main' : '.ytmls-empty-main').style, {
      fontSize: mainStyle.fontSize,
      fontWeight: mainStyle.fontWeight,
      lineHeight: mainStyle.lineHeight,
      color: mainStyle.color,
      maxWidth: '100%',
      overflowWrap: 'anywhere'
    });
    Object.assign(overlay.querySelector(searching ? '.ytmls-searching-sub' : '.ytmls-empty-sub').style, {
      fontSize: subStyle.fontSize,
      fontWeight: subStyle.fontWeight,
      lineHeight: subStyle.lineHeight,
      color: subStyle.color,
      maxWidth: '100%',
      overflowWrap: 'anywhere'
    });
    if (!document.getElementById('ytmls-more')?.hasAttribute('open')) {
      for (const child of textParts(source)) child.style.opacity = '0';
    }
    // The lyrics "…" menu open: the menu should lie over the text, but this copy is drawn above the
    // whole page (the menu cannot rise above it). So while it is open, the panel's own text is shown
    // instead, moved onto exactly where the copy draws it (they were about 20px apart), and the copy is
    // hidden: nothing moves, and the menu covers the text like any other page content.
    const more = document.getElementById('ytmls-more');
    const menuOpen = Boolean(more?.hasAttribute('open'));
    const parts = textParts(source);
    const copies = [...overlay.children];
    for (const part of parts) part.style.removeProperty('translate');
    if (menuOpen) {
      overlay.style.visibility = 'visible';
      parts.forEach((part, i) => {
        const from = part.getBoundingClientRect();
        const to = copies[i]?.getBoundingClientRect();
        if (to) part.style.translate = `${Math.round(to.left - from.left)}px ${Math.round(to.top - from.top)}px`;
        part.style.removeProperty('opacity');
      });
      overlay.style.visibility = 'hidden';
    } else {
      overlay.style.removeProperty('visibility');
    }
    const status = document.querySelector('#ytmls-panel #ytmls-helpful .ytmls-fetch-status');
    if (status !== statusSource) {
      if (statusSource) statusSource.style.removeProperty('opacity');
      if (statusOverlay) statusOverlay.remove();
      statusSource = status;
      statusOverlay = null;
      if (status) {
        statusOverlay = document.createElement('div');
        statusOverlay.id = 'ytmls-empty-status-overlay';
        statusOverlay.setAttribute('aria-hidden', 'true');
        document.body.appendChild(statusOverlay);
      }
    }
    if (statusSource && statusOverlay) {
      const rect = statusSource.getBoundingClientRect();
      const style = getComputedStyle(statusSource);
      const text = statusSource.textContent;
      if (statusOverlay.textContent !== text) statusOverlay.textContent = text;
      const originalOpacity = style.opacity === '0' ? 0.8 : style.opacity;
      Object.assign(statusOverlay.style, {
        display: 'block',
        position: 'fixed',
        left: tabBox.left + (innerWidth >= 1101 ? 0 : 24) + 'px',
        top: rect.top + 'px',
        maxWidth: Math.max(0, rect.right - tabBox.left - (innerWidth >= 1101 ? 0 : 24)) + 'px',
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        color: style.color,
        opacity: originalOpacity,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        pointerEvents: 'none',
        zIndex: '99'
      });
      statusSource.style.opacity = '0';
    }
  }
  // Page-wide playback and card changes must not trigger layout measurements.
  let watchedPanel = null;
  const panelObserver = new MutationObserver(records => {
    const interesting = node =>
      node?.nodeType === 1 &&
      (node.matches?.('#ytmls-empty, #ytmls-searching, #ytmls-helpful') ||
        node.querySelector?.('#ytmls-empty, #ytmls-searching, #ytmls-helpful'));
    if (
      records.some(record => {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        return (
          target?.closest?.('#ytmls-empty, #ytmls-searching, #ytmls-helpful') ||
          [...record.addedNodes, ...record.removedNodes].some(interesting)
        );
      })
    ) {
      schedule();
    }
  });
  function attachPanel() {
    const panel = document.querySelector('#ytmls-panel');
    if (panel === watchedPanel) return;
    panelObserver.disconnect();
    watchedPanel = panel;
    if (panel) {
      panelObserver.observe(panel, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden']
      });
    }
    schedule();
  }
  const relevant = node =>
    node.nodeType === 1 &&
    (node.matches?.('#ytmls-panel, ytmusic-player-page, tp-yt-paper-tabs, [role=tablist]') ||
      node.querySelector?.('#ytmls-panel, ytmusic-player-page, tp-yt-paper-tabs, [role=tablist]'));
  // One observer for the page (it also feeds syncPageMarks below): the panel is looked for again
  // when the Now Playing page opens or changes, and the marks on <html> are updated only for the
  // attributes they read, not for every element's hidden on the page.
  new MutationObserver(records => {
    let panel = false;
    let marks = false;
    for (const record of records) {
      if (record.type !== 'attributes') {
        if (!panel && [...record.addedNodes, ...record.removedNodes].some(relevant)) panel = true;
        continue;
      }
      const target = record.target;
      const name = record.attributeName;
      if (name === 'player-page-open' || name === 'player-fullscreened') {
        panel = true;
        marks = true;
      } else if (name === 'hidden') {
        if (target.id === 'ytmls-tools-pane') marks = true;
        if (!panel && target.closest?.('ytmusic-player-page')) panel = true;
      } else if (name === 'open' && target.id === 'ytmls-more') {
        marks = true;
      }
    }
    if (panel) {
      attachPanel();
      schedule();
    }
    if (marks) syncPageMarks();
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['player-page-open', 'player-fullscreened', 'hidden', 'open']
  });
  attachPanel();
  window.addEventListener('resize', schedule, {passive: true});
  // The "…" menu growing or shrinking (診断情報 opened or closed): measured again so the panel text
  // stays on the copy's place. toggle does not bubble, so it is caught on the way down.
  document.addEventListener?.(
    'toggle',
    event => {
      if (lastMenuOpen && event.target?.closest?.('#ytmls-more')) {
        schedule();
        setTimeout(schedule, 450);
      }
    },
    true
  );
  // The lyrics list scrolls by itself on every line while a song plays: those scrolls do not move
  // the empty/searching message, so they must not make it measure the page again each frame.
  window.addEventListener(
    'scroll',
    event => {
      if (!source) return;
      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      if (target && target.closest && target.closest('#ytmls-list, #ytmls-fullscreen')) return;
      schedule();
    },
    {passive: true, capture: true}
  );
  schedule();
  // Marks on <html> for lyrics-position.css (the old external-close.css part) and lyrics-motion.css, in place of html:has(...) rules
  // (those made Chrome recheck the whole page's styles on nearly every change).
  const root = document.documentElement;
  let lastMenuOpen = false;
  function syncPageMarks() {
    if (!appLayout?.isConnected) appLayout = document.querySelector('ytmusic-app-layout');
    const layout = appLayout;
    const closed = Boolean(
      layout && !layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened')
    );
    if (root.classList.contains('ytmls-player-page-closed') !== closed) {
      root.classList.toggle('ytmls-player-page-closed', closed);
    }
    // By id (a selector list walked the whole page, every row of a long playlist, on each change).
    const more = document.getElementById('ytmls-more');
    const pane = document.getElementById('ytmls-tools-pane');
    const menuOpen = Boolean(more?.hasAttribute('open'));
    const paneOpen = Boolean(pane && !pane.hasAttribute('hidden'));
    const menu = menuOpen || paneOpen;
    if (root.classList.contains('ytmls-lyrics-menu-open') !== menu) {
      root.classList.toggle('ytmls-lyrics-menu-open', menu);
    }
    // A pane covers the lyrics area, so the empty-state copy hides under it (lyrics-position.css); with
    // the "…" menu the panel text is shown in its place instead, under the menu (update above).
    if (root.classList.contains('ytmls-lyrics-pane-open') !== paneOpen) {
      root.classList.toggle('ytmls-lyrics-pane-open', paneOpen);
    }
    if (menuOpen !== lastMenuOpen) {
      lastMenuOpen = menuOpen;
      schedule();
      setTimeout(schedule, 450);
    }
  }
  // The layout appearing, or a pane being added already open: checked again now and then.
  setInterval(() => {
    if (!document.hidden) syncPageMarks();
  }, 1000);
  syncPageMarks();
})();
