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
    statusSource?.style.removeProperty('opacity');
    statusOverlay?.remove();
    statusSource = null;
    statusOverlay = null;
    overlay?.remove();
    source = null;
    tabs = null;
    overlay = null;
    resize.disconnect();
  }
  // Kept once found: a document-wide look walks past every row of a long playlist.
  function layoutElement() {
    if (!appLayout?.isConnected) appLayout = document.querySelector('ytmusic-app-layout');
    return appLayout;
  }
  // By id and inside the panel: the song-change crossfade copy of the old list, left in the page for a
  // moment, still carries these ids.
  function findMessage() {
    return document.getElementById('ytmls-panel')?.querySelector('#ytmls-empty, #ytmls-searching') || null;
  }
  // Inside the Now Playing page, for the same reason (this runs on every song change).
  function findTabs() {
    if (!playerPage?.isConnected) playerPage = document.querySelector('ytmusic-player-page');
    if (!playerPage) return null;
    for (const selector of ['tp-yt-paper-tabs', '[role=tablist]', '#tabs', 'paper-tabs']) {
      const found = playerPage.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  function makeOverlay(id) {
    const el = document.createElement('div');
    el.id = id;
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    return el;
  }
  function follow(nextSource, nextTabs) {
    clear();
    source = nextSource;
    tabs = nextTabs;
    overlay = makeOverlay('ytmls-empty-width-overlay');
    resize.observe(source);
    resize.observe(tabs);
  }
  function messageShows(box, tabBox) {
    const layout = layoutElement();
    if (layout && !layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened')) return false;
    return (
      box.width > 0 &&
      box.height > 0 &&
      tabBox.width > 0 &&
      getComputedStyle(source).visibility !== 'hidden' &&
      getComputedStyle(tabs).visibility !== 'hidden'
    );
  }
  // The message itself shows again, without its copy.
  function hideCopy() {
    overlay.style.display = 'none';
    showText(source);
  }
  function hideStatusCopy() {
    if (statusOverlay) statusOverlay.style.display = 'none';
    if (statusSource) statusSource.style.removeProperty('opacity');
  }

  function update() {
    scheduled = false;
    const nextSource = findMessage();
    const nextTabs = findTabs();
    if (!nextSource?.isConnected || !nextTabs) {
      clear();
      return;
    }
    if (source !== nextSource || tabs !== nextTabs) follow(nextSource, nextTabs);
    const box = source.getBoundingClientRect();
    const tabBox = tabs.getBoundingClientRect();
    if (!messageShows(box, tabBox)) {
      hideCopy();
      hideStatusCopy();
      return;
    }
    const searching = source.id === 'ytmls-searching';
    const lines = searching
      ? ['.ytmls-searching-main', '.ytmls-searching-sub']
      : ['.ytmls-empty-main', '.ytmls-empty-sub'];
    if (!lines.every(selector => source.querySelector(selector))) {
      hideCopy();
      return;
    }
    copyText(lines);
    placeCopy(box, tabBox, searching);
    for (const selector of lines) copyLineStyle(selector);
    swapWithMenu();
    updateStatusCopy(tabBox);
  }

  function copyText(lines) {
    const key = lines.map(selector => source.querySelector(selector).textContent).join('\n');
    if (overlay.dataset.text === key) return;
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
  function buttonsHeight(style) {
    const actions = source.querySelector('#ytmls-empty-actions');
    if (!actions || actions.hidden || !actions.offsetHeight) return 0;
    return actions.offsetHeight + (parseFloat(style.rowGap) || parseFloat(style.gap) || 0);
  }
  function placeCopy(box, tabBox, searching) {
    const style = getComputedStyle(source);
    Object.assign(overlay.style, {
      position: 'fixed',
      boxSizing: 'border-box',
      left: `${tabBox.left}px`,
      top: `${box.top}px`,
      width: `${tabBox.width}px`,
      height: `${box.height}px`,
      display: 'flex',
      flexDirection: searching ? 'row' : 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: style.gap,
      padding: `32px 32px ${32 + buttonsHeight(style)}px`,
      textAlign: searching ? 'left' : 'center',
      color: style.color,
      pointerEvents: 'none',
      zIndex: '99',
      fontFamily: style.fontFamily,
      letterSpacing: style.letterSpacing
    });
  }
  function copyLineStyle(selector) {
    const {fontSize, fontWeight, lineHeight, color} = getComputedStyle(source.querySelector(selector));
    Object.assign(overlay.querySelector(selector).style, {
      fontSize,
      fontWeight,
      lineHeight,
      color,
      maxWidth: '100%',
      overflowWrap: 'anywhere'
    });
  }
  // The lyrics "…" menu open: the menu should lie over the text, but this copy is drawn above the
  // whole page (the menu cannot rise above it). So while it is open, the panel's own text is shown
  // instead, moved onto exactly where the copy draws it (they were about 20px apart), and the copy is
  // hidden: nothing moves, and the menu covers the text like any other page content.
  function swapWithMenu() {
    const parts = textParts(source);
    const menuOpen = Boolean(document.getElementById('ytmls-more')?.hasAttribute('open'));
    for (const part of parts) {
      if (!menuOpen) part.style.opacity = '0';
      part.style.removeProperty('translate');
    }
    if (!menuOpen) {
      overlay.style.removeProperty('visibility');
      return;
    }
    const copies = [...overlay.children];
    overlay.style.visibility = 'visible';
    parts.forEach((part, i) => {
      const from = part.getBoundingClientRect();
      const to = copies[i]?.getBoundingClientRect();
      if (to) part.style.translate = `${Math.round(to.left - from.left)}px ${Math.round(to.top - from.top)}px`;
      part.style.removeProperty('opacity');
    });
    overlay.style.visibility = 'hidden';
  }
  function updateStatusCopy(tabBox) {
    const status = document.querySelector('#ytmls-panel #ytmls-helpful .ytmls-fetch-status');
    if (status !== statusSource) {
      statusSource?.style.removeProperty('opacity');
      statusOverlay?.remove();
      statusSource = status;
      statusOverlay = status ? makeOverlay('ytmls-empty-status-overlay') : null;
    }
    if (!statusSource) return;
    const rect = statusSource.getBoundingClientRect();
    const style = getComputedStyle(statusSource);
    const left = tabBox.left + (innerWidth >= 1101 ? 0 : 24);
    const text = statusSource.textContent;
    if (statusOverlay.textContent !== text) statusOverlay.textContent = text;
    Object.assign(statusOverlay.style, {
      display: 'block',
      position: 'fixed',
      left: `${left}px`,
      top: `${rect.top}px`,
      maxWidth: `${Math.max(0, rect.right - left)}px`,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      color: style.color,
      // 0 is this code's own hiding of the line under its copy (below).
      opacity: style.opacity === '0' ? 0.8 : style.opacity,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      pointerEvents: 'none',
      zIndex: '99'
    });
    statusSource.style.opacity = '0';
  }

  // Page-wide playback and card changes must not trigger layout measurements.
  const MESSAGES = '#ytmls-empty, #ytmls-searching, #ytmls-helpful';
  const PAGE_PARTS = '#ytmls-panel, ytmusic-player-page, tp-yt-paper-tabs, [role=tablist]';
  const isOrHolds = (node, selector) =>
    node?.nodeType === 1 && Boolean(node.matches?.(selector) || node.querySelector?.(selector));
  const changedNodes = record => [...record.addedNodes, ...record.removedNodes];
  let watchedPanel = null;
  const panelObserver = new MutationObserver(records => {
    const touches = record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return target?.closest?.(MESSAGES) || changedNodes(record).some(node => isOrHolds(node, MESSAGES));
    };
    if (records.some(touches)) schedule();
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
  // One observer for the page (it also feeds syncPageMarks below): the panel is looked for again
  // when the Now Playing page opens or changes, and the marks on <html> are updated only for the
  // attributes they read, not for every element's hidden on the page.
  new MutationObserver(records => {
    let panel = false;
    let marks = false;
    for (const record of records) {
      if (record.type !== 'attributes') {
        if (!panel) panel = changedNodes(record).some(node => isOrHolds(node, PAGE_PARTS));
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
      if (event.target?.nodeType === 1 && event.target.closest?.('#ytmls-list, #ytmls-fullscreen')) return;
      schedule();
    },
    {passive: true, capture: true}
  );
  schedule();
  // Marks on <html> for lyrics-position.css (the old external-close.css part) and lyrics-motion.css, in place of html:has(...) rules
  // (those made Chrome recheck the whole page's styles on nearly every change).
  const root = document.documentElement;
  let lastMenuOpen = false;
  function mark(name, on) {
    if (root.classList.contains(name) !== on) root.classList.toggle(name, on);
  }
  function syncPageMarks() {
    const layout = layoutElement();
    // By id (a selector list walked the whole page, every row of a long playlist, on each change).
    const more = document.getElementById('ytmls-more');
    const pane = document.getElementById('ytmls-tools-pane');
    const menuOpen = Boolean(more?.hasAttribute('open'));
    const paneOpen = Boolean(pane && !pane.hasAttribute('hidden'));
    mark(
      'ytmls-player-page-closed',
      Boolean(layout && !layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened'))
    );
    mark('ytmls-lyrics-menu-open', menuOpen || paneOpen);
    // A pane covers the lyrics area, so the empty-state copy hides under it (lyrics-position.css); with
    // the "…" menu the panel text is shown in its place instead, under the menu (swapWithMenu above).
    mark('ytmls-lyrics-pane-open', paneOpen);
    if (menuOpen === lastMenuOpen) return;
    lastMenuOpen = menuOpen;
    schedule();
    setTimeout(schedule, 450);
  }
  // The layout appearing, or a pane being added already open: checked again now and then.
  setInterval(() => {
    if (!document.hidden) syncPageMarks();
  }, 1000);
  syncPageMarks();
})();
