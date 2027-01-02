// Native disabled tabs cannot be activated reliably. Keep their state intact
// and provide an extension-owned button/view instead.
let externalLyricsOpen = false;
let externalLyricsHost = null;
let externalLyricsButton = null;
let externalLyricsTab = null;
const externalHiddenContent = new Set();

function restoreExternalBackdrop() {
  for (const el of externalHiddenContent) el.classList.remove('ytmls-external-obscured');
  externalHiddenContent.clear();
  document
    .querySelectorAll('.ytmls-external-native-label')
    .forEach(el => el.classList.remove('ytmls-external-native-label'));
}

function hideExternalBackdrop(side, tab) {
  // Hide only content branches, preserving the native tabs and page backdrop.
  const tabs = tab.closest('#tabs, tp-yt-paper-tabs, [role="tablist"]') || tab.parentElement;
  const visit = parent => {
    for (const el of parent.children) {
      if (el === tabs) continue;
      if (el.contains(tabs)) {
        visit(el);
        continue;
      }
      el.classList.add('ytmls-external-obscured');
      externalHiddenContent.add(el);
    }
  };
  if (side.contains(tabs)) {
    visit(side);
  } else {
    for (const el of side.children) {
      el.classList.add('ytmls-external-obscured');
      externalHiddenContent.add(el);
    }
  }
}

function nativeLyricsDisabled(tab) {
  return !!tab && (tab.hasAttribute('disabled') || tab.getAttribute('aria-disabled') === 'true');
}

function closeExternalLyrics() {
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
  checkTrackChange();
  return true;
}

// The button over the tab goes, and the tab's own label (cleared for the button) comes back, or the tab
// would be blank.
function putAwayExternalTab(tab) {
  if (externalLyricsOpen || externalLyricsHost?.hidden === false) closeExternalLyrics();
  if (externalLyricsButton && !externalLyricsButton.hidden) externalLyricsButton.hidden = true;
  if (tab?.classList.contains('ytmls-external-native-label')) tab.classList.remove('ytmls-external-native-label');
}

function createExternalTab() {
  externalLyricsButton = document.createElement('button');
  externalLyricsButton.id = 'ytmls-external-tab';
  externalLyricsButton.textContent = '歌詞';
  externalLyricsButton.setAttribute('aria-description', '歌詞（外部歌詞を検索）');
  externalLyricsButton.addEventListener('click', openExternalLyrics);
  externalLyricsHost = document.createElement('section');
  externalLyricsHost.id = 'ytmls-external-view';
  externalLyricsHost.setAttribute('aria-label', '外部歌詞');
  document.body.append(externalLyricsButton, externalLyricsHost);
  const backToNative = () => {
    closeExternalLyrics();
    ensureLyricsMount();
  };
  document.addEventListener(
    'click',
    event => {
      if (closestTabLikeElement(event.target)) backToNative();
    },
    true
  );
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !externalLyricsOpen) return;
    backToNative();
    externalLyricsButton.focus();
  });
}

function placeOver(el, {left, top, width, height}) {
  Object.assign(el.style, {left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`});
}

// In the Mac-style screen the page's own boxes lie over everything put on body: the lyrics there could not be
// pressed and lacked the look of the page's lyrics. So the button and the view go into the page itself.
// Returns where that page begins, taken off the places measured from the window.
function externalOrigin(side) {
  const page = document.documentElement.classList.contains('ytmls-am') && side.closest('ytmusic-player-page');
  const parent = page || document.body;
  for (const el of [externalLyricsButton, externalLyricsHost]) {
    if (el.parentElement !== parent) parent.append(el);
    const position = page ? 'absolute' : '';
    if (el.style.position !== position) el.style.position = position;
  }
  return page ? page.getBoundingClientRect() : {left: 0, top: 0};
}

function maintainExternalLyricsTab() {
  const tab = findLyricsTabButton();
  if (externalLyricsTab && externalLyricsTab !== tab) closeExternalLyrics();
  externalLyricsTab = tab;
  // Songs with YouTube Music lyrics (most) stop here, before anything is measured: this runs every
  // 300ms, and measuring made the browser lay the page out each time.
  if (!STATE.enabled || !nativeLyricsDisabled(tab)) {
    putAwayExternalTab(tab);
    return;
  }
  const side = document.querySelector('ytmusic-player-page #side-panel') || document.querySelector('#side-panel');
  const rect = tab?.getBoundingClientRect();
  const sideRect = side?.getBoundingClientRect();
  const usable =
    rect?.width > 0 &&
    rect?.height > 0 &&
    sideRect?.width > 0 &&
    sideRect?.bottom > rect.bottom &&
    isVisibleRenderer(tab) &&
    isVisibleRenderer(side);
  if (!usable) {
    putAwayExternalTab(tab);
    return;
  }
  if (!externalLyricsButton) createExternalTab();
  externalLyricsButton.hidden = false;
  if (!tab.classList.contains('ytmls-external-native-label')) tab.classList.add('ytmls-external-native-label');
  const label = tab.querySelector('yt-formatted-string, .tab-content') || tab;
  const {fontFamily, fontSize, fontWeight, letterSpacing} = getComputedStyle(label);
  Object.assign(externalLyricsButton.style, {fontFamily, fontSize, fontWeight, letterSpacing});
  if (externalLyricsOpen) hideExternalBackdrop(side, tab);
  const origin = externalOrigin(side);
  placeOver(externalLyricsButton, {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    width: rect.width,
    height: rect.height
  });
  const barTop = ytmBar()?.getBoundingClientRect().top || innerHeight;
  const column = Boolean(document.documentElement.dataset.ytmlsColumn);
  // YouTube Music's bar at the bottom is not seen there.
  const bottom = Math.min(sideRect.bottom, column ? innerHeight : barTop, innerHeight);
  // In the page's own forms (player-looks.css) the lyrics' column has its place; else the surface goes
  // under the visible tabs, including the widened left edge on wide screens.
  const tabs =
    !column &&
    (document.querySelector('ytmusic-player-page tp-yt-paper-tabs') ||
      document.querySelector('ytmusic-player-page [role="tablist"]'));
  const tabsRect = tabs ? tabs.getBoundingClientRect() : null;
  const {left, right} = tabsRect?.width > 0 ? tabsRect : sideRect;
  const top = column ? sideRect.top : rect.bottom;
  placeOver(externalLyricsHost, {
    left: left - origin.left,
    top: top - origin.top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top)
  });
  externalLyricsHost.hidden = !externalLyricsOpen;
  externalLyricsButton.setAttribute('aria-expanded', String(externalLyricsOpen));
}
