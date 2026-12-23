// ---------- Now Playing page across the whole window (the sidebar floats over it) ----------
// YouTube Music starts the page at its side menu's right edge, so a wider menu made the page, and
// the artwork sized to it, smaller. Here the page is pulled back to the window's left edge and
// given the window's width while it is open; the sidebar stays on top of it. The shift
// stays until the closing motion is over, so the page shrinks away in place.
function layoutLeft(el) {
  let x = 0;
  for (let node = el; node; node = node.offsetParent) x += node.offsetLeft || 0;
  return x;
}
// The sidebar shown over the open Now Playing page (until it is hidden again, the page closes or
// something outside the sidebar is clicked).
// Also shown by moving the pointer to the window's left edge; one shown that way hides again when
// the pointer leaves it. Always in its wide form (labels), whatever the sidebar's width otherwise.
// With two screens the pointer crosses this edge on its way to the other screen: so it shows once
// the pointer has stopped at the edge (a short moment with no real movement; passing through, the
// pointer is still moving and then leaves), and one shown by the edge hides when the pointer leaves
// the window.
const PEEK_STILL_MS = 100;
let peekByHover = false;
let peekHideTimer = 0;
let peekShowTimer = 0;
function cancelPeekShow() {
  clearTimeout(peekShowTimer);
  peekShowTimer = 0;
}
function toggleSidePeek(force, byHover = false) {
  const on = typeof force === 'boolean' ? force : !root.classList.contains('ytmls-am-side-peek');
  peekByHover = on && byHover;
  clearTimeout(peekHideTimer);
  cancelPeekShow();
  root.classList.toggle('ytmls-am-side-peek', on);
}
function sidePeekPointer(event) {
  if (
    event.pointerType === 'touch' ||
    !options.autohide ||
    !root.classList.contains('ytmls-am') ||
    document.fullscreenElement
  ) {
    return;
  }
  const x = event.clientX;
  const shown = root.classList.contains('ytmls-am-side-peek');
  if (!shown) {
    clearTimeout(peekHideTimer);
    peekHideTimer = 0;
    // At the very edge, below the toolbar, and still there a moment later.
    if (x <= 6 && event.clientY > (ui.lcd?.getBoundingClientRect().bottom || 64)) {
      // Still moving (more than a couple of pixels since the last event): wait for it to stop.
      if (Math.abs(event.movementX || 0) > 2 || Math.abs(event.movementY || 0) > 2) cancelPeekShow();
      if (!peekShowTimer) {
        peekShowTimer = setTimeout(() => {
          peekShowTimer = 0;
          toggleSidePeek(true, true);
        }, PEEK_STILL_MS);
      }
    } else {
      cancelPeekShow();
    }
    return;
  }
  if (!peekByHover) return;
  const sidebar = document.querySelector('#ytmls-am .ytmls-am-sidebar');
  const right = sidebar ? sidebar.getBoundingClientRect().right : 240;
  if (x <= right + 32) {
    clearTimeout(peekHideTimer);
    peekHideTimer = 0;
    return;
  }
  if (peekHideTimer) return;
  peekHideTimer = setTimeout(() => {
    peekHideTimer = 0;
    // Not while its search is being typed in.
    if (peekByHover && !sidebar?.contains(document.activeElement)) toggleSidePeek(false);
  }, 320);
}
document.addEventListener('pointermove', sidePeekPointer, {passive: true});
// The pointer left the window (to the other screen, say): no show on the way out, and one shown by
// the edge goes away.
document.addEventListener('mouseout', event => {
  if (event.relatedTarget) return;
  cancelPeekShow();
  const sidebar = document.querySelector('#ytmls-am .ytmls-am-sidebar');
  if (peekByHover && root.classList.contains('ytmls-am-side-peek') && !sidebar?.contains(document.activeElement)) {
    toggleSidePeek(false);
  }
});
addEventListener('blur', cancelPeekShow);
document.addEventListener(
  'pointerdown',
  event => {
    if (!root.classList.contains('ytmls-am-side-peek')) return;
    if (event.target?.closest?.('.ytmls-am-sidebar, ytmusic-menu-popup-renderer, tp-yt-iron-dropdown')) return;
    toggleSidePeek(false);
  },
  true
);
let pageFitTimer = 0;
let pageMovingTimer = 0;
let shownBehind = null;
let behindOffTimer = 0;
// While the Now Playing page opens or closes, the moving background's drift rests (and a new
// background waits to be drawn), so the motion has the machine to itself.
function markPageMoving() {
  root.classList.add('ytmls-am-page-moving');
  clearTimeout(pageMovingTimer);
  // Closing is over sooner (0.3 s): the toolbar's glass comes back right after it.
  const closing = !layoutEl()?.hasAttribute('player-page-open');
  pageMovingTimer = setTimeout(() => root.classList.remove('ytmls-am-page-moving'), closing ? 420 : 700);
}
function fitPlayerPage() {
  const layout = layoutEl();
  const page = layout?.querySelector(':scope > ytmusic-player-page');
  if (!page) return;
  const open =
    active() &&
    root.classList.contains('ytmls-am') &&
    layout.hasAttribute('player-page-open') &&
    !layout.hasAttribute('player-fullscreened');
  clearTimeout(pageFitTimer);
  if (open !== root.classList.contains('ytmls-am-page-open')) markPageMoving();
  root.classList.toggle('ytmls-am-page-open', open);
  // The lyric line in the toolbar follows at once (its update stops while paused).
  try {
    updateProgress();
  } catch (_) {}
  // The page behind is switched off (apple-shell.css, .ytmls-am-behind-off) once the opening slide is
  // over, and back on the moment the page starts to close.
  if (!open) {
    clearTimeout(behindOffTimer);
    behindOffTimer = 0;
    root.classList.remove('ytmls-am-behind-off');
  } else if (!root.classList.contains('ytmls-am-behind-off') && !behindOffTimer) {
    behindOffTimer = setTimeout(() => {
      behindOffTimer = 0;
      if (root.classList.contains('ytmls-am-page-open')) root.classList.add('ytmls-am-behind-off');
    }, 360);
  }
  // The page behind, as it was on screen: already laid out, so it needs no warming up later.
  if (!open) shownBehind = behindKey(behindPage());
  if (!open) {
    const clear = () => {
      page.style.removeProperty('--ytmls-am-page-shift');
      page.style.removeProperty('--ytmls-am-page-width');
      page.style.removeProperty('--ytmls-am-art-max');
    };
    if (!active() || !root.classList.contains('ytmls-am')) {
      clear();
      return;
    }
    if (page.style.getPropertyValue('--ytmls-am-page-shift')) {
      pageFitTimer = setTimeout(() => {
        if (layout.hasAttribute('player-page-open')) return;
        page.style.removeProperty('--ytmls-am-page-shift');
        page.style.removeProperty('--ytmls-am-page-width');
      }, 340);
    }
    return;
  }
  const shift = parseFloat(page.style.getPropertyValue('--ytmls-am-page-shift')) || 0;
  const next = Math.max(0, shift + layoutLeft(page));
  if (Math.abs(next - shift) > 0.5) page.style.setProperty('--ytmls-am-page-shift', `${Math.round(next)}px`);
  const width = `${document.documentElement.clientWidth}px`;
  if (page.style.getPropertyValue('--ytmls-am-page-width') !== width) {
    page.style.setProperty('--ytmls-am-page-width', width);
  }
  fitArtwork(page);
}
// The cover on the Now Playing page: YouTube Music fits it to the page's height, but after the
// window is resized (made small, then large again) it sized it by the width alone (800px, past the
// bottom of the page). Its largest size is the room from the cover's top to the page's bottom,
// measured from the layout (offsets), so the open and close motion (transforms) does not change it.
function fitArtwork(page) {
  const player = page.querySelector('#main-panel > ytmusic-player');
  if (!player || player.hasAttribute('video-mode')) {
    page.style.removeProperty('--ytmls-am-art-max');
    return;
  }
  let top = 0;
  let el = player;
  for (; el && el !== page; el = el.offsetParent) top += el.offsetTop;
  if (el !== page || !page.offsetHeight) return;
  const room = Math.floor(page.offsetHeight - top);
  if (room < 120) return;
  const value = `${room}px`;
  if (page.style.getPropertyValue('--ytmls-am-art-max') !== value) page.style.setProperty('--ytmls-am-art-max', value);
}
// The video on the Now Playing page, in one of two ways (設定の「動画の見せ方」).
// 横長のまま: as wide as the room between the page's left column and the lyrics, in the middle of
// it. Worked out from the two columns, never from the video's own place: that moved with each
// change, and the video shrank step by step after it had come up.
// 画面いっぱい: behind the lyrics over the whole window (apple-shell.css); here only its place is
// put right, as the page may start below the top bar.
// Sizes are taken from the layout, so the page's opening motion (a scale) does not change them.
const VIDEO_GAP = 32;
const VIDEO_VARS = ['--ytmls-am-video-max', '--ytmls-am-video-left', '--ytmls-am-video-x', '--ytmls-am-video-y'];
function fitVideo(page) {
  const main = page?.querySelector('#main-panel');
  const player = main?.querySelector(':scope > ytmusic-player');
  const put = values => {
    for (const name of VIDEO_VARS) {
      const now = page.style.getPropertyValue(name);
      const next = values[name] === undefined ? '' : `${Math.round(values[name])}px`;
      if (now === next || (next && Math.abs(parseFloat(now) - parseFloat(next)) < 2)) continue;
      if (next) page.style.setProperty(name, next);
      else page.style.removeProperty(name);
    }
  };
  if (!page) return;
  watchVideo(page, main, player);
  const shown = active() && player?.hasAttribute('video-mode') && layoutEl()?.hasAttribute('player-page-open');
  const full = root.dataset.ytmlsVideoStyle === 'full' && innerWidth >= 936;
  root.classList.toggle('ytmls-am-video-full', Boolean(shown && full));
  if (!shown) {
    put({});
    return;
  }
  const pageBox = page.getBoundingClientRect();
  const scale = page.offsetWidth ? pageBox.width / page.offsetWidth : 1;
  if (!scale) return;
  if (full) {
    // While the page moves its place is not the final one: left as it is, right after it.
    if (root.classList.contains('ytmls-am-page-moving') || Math.abs(scale - 1) > 0.001) {
      if (!page.style.getPropertyValue(VIDEO_VARS[2])) put({[VIDEO_VARS[2]]: 0, [VIDEO_VARS[3]]: 0});
      return;
    }
    const box = player.getBoundingClientRect();
    const was = name => parseFloat(page.style.getPropertyValue(name)) || 0;
    put({
      '--ytmls-am-video-x': was('--ytmls-am-video-x') - box.left,
      '--ytmls-am-video-y': was('--ytmls-am-video-y') - box.top
    });
    return;
  }
  const side = page.querySelector('#side-panel');
  const lefts = [side, side?.querySelector('tp-yt-paper-tabs'), side?.querySelector('#ytmls-panel')]
    .map(el => el?.getBoundingClientRect())
    .filter(box => box && box.width > 0)
    .map(box => box.left);
  const mainBox = main.getBoundingClientRect();
  const room = Math.min((Math.min(...lefts) - mainBox.left) / scale - VIDEO_GAP, mainBox.width / scale);
  // No column beside it (a narrow window puts the lyrics below): YouTube Music's own size.
  if (!lefts.length || room < 320) {
    put({});
    return;
  }
  // The room down to the page's bottom (not the column's own height: it follows the video's).
  const tall = (pageBox.bottom - mainBox.top) / scale - VIDEO_GAP;
  const width = Math.min(room, Math.max(180, tall) * (16 / 9));
  put({'--ytmls-am-video-max': width, '--ytmls-am-video-left': (room - width) / 2});
}
// The moment 動画 is chosen or a column changes its width, before it is drawn: the video comes up
// at its size at once (it was put right up to 0.7 s later, and seen shrinking).
let videoSizes = null;
let videoMode = null;
let watchedVideo = [];
function watchVideo(page, main, player) {
  const parts = [main, page.querySelector('#side-panel'), player].filter(Boolean);
  if (parts.length === watchedVideo.length && parts.every((el, i) => el === watchedVideo[i])) return;
  watchedVideo = parts;
  videoSizes?.disconnect();
  videoMode?.disconnect();
  if (typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return;
  const again = () => fitVideo(page);
  videoSizes = new ResizeObserver(again);
  for (const el of parts) if (el !== player) videoSizes.observe(el);
  videoMode = new MutationObserver(again);
  if (player) videoMode.observe(player, {attributes: true, attributeFilter: ['video-mode']});
  videoMode.observe(root, {attributes: true, attributeFilter: ['data-ytmls-video-style']});
}
let pageObserver = null;
let observedLayout = null;
function watchPlayerPage() {
  const layout = layoutEl();
  if (!layout || layout === observedLayout || typeof MutationObserver === 'undefined') return;
  pageObserver?.disconnect();
  observedLayout = layout;
  // Before the page is drawn open (a mutation callback runs ahead of the next paint). Opening or
  // closing also marks the motion at once, so the moving background rests for all of it.
  pageObserver = new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'player-page-open')) markPageMoving();
    fitPlayerPage();
  });
  pageObserver.observe(layout, {attributes: true, attributeFilter: ['player-page-open', 'player-fullscreened']});
}

let lastGuideNarrowAt = -Infinity;
function refresh(...args) {
  const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
  try {
    return refreshMeasured(...args);
  } finally {
    if (started) globalThis.ytmlsPerfAdd?.('Mac screen refresh (700ms)', performance.now() - started);
  }
}
// ---------- getting the page behind ready while the Now Playing page is open ----------
// After a reload with the Now Playing page open, the page behind (home, an album …) had never been
// drawn, so the first close did all of its layout and picture decoding in the middle of the motion
// (later closes were light: the browser keeps that work while the page is hidden by
// content-visibility). So once things are quiet, it is done once in advance: the page behind is let
// out of content-visibility for a moment (it stays invisible: visibility hidden), laid out, and the
// pictures in view are decoded. Again whenever a different page comes to be behind.
// shownBehind: the page that was on screen before the Now Playing page opened over it. The browser
// keeps its layout while it is hidden (content-visibility), so only a page never shown (YouTube
// Music opened straight on Now Playing) is warmed up. Warming up a long playlist (hundreds of
// songs) laid out the whole page at once and stopped the screen for a moment, often just as the
// song started.
let prewarmedBehind = null;
let prewarmTimer = 0;
let prewarming = false;
function behindPage() {
  return layoutEl()?.querySelector(':scope > #content, :scope > [slot="content"]') || null;
}
function behindKey(behind) {
  return behind?.querySelector('ytmusic-browse-response, ytmusic-search-page') || behind?.firstElementChild || null;
}
function schedulePrewarm() {
  if (prewarming || prewarmTimer || !root.classList.contains('ytmls-am-page-open')) return;
  const behind = behindPage();
  const key = behindKey(behind);
  if (!behind || !key || key === prewarmedBehind) return;
  if (key === shownBehind) {
    prewarmedBehind = key;
    return;
  }
  // Only at a quiet moment (see prewarmQuiet); refresh asks again every 700ms until there is one.
  if (!prewarmQuiet()) return;
  prewarmTimer = setTimeout(
    () => {
      prewarmTimer = 0;
      const idle = globalThis.requestIdleCallback || (fn => setTimeout(fn, 1));
      idle(prewarmBehind, {timeout: 4000});
    },
    document.hidden ? 0 : 1500
  );
}
// Laying out a long page takes the browser a moment (some 0.2s for 1,000 songs), and while the
// lyrics played that showed as a hitch. So it is done only when nobody is watching the motion: the
// tab in the background (the layout is worked out all the same) or the song paused. Otherwise the
// first close does it, as it would without the warm-up.
const prewarmQuiet = () => document.hidden || root.classList.contains('ytmls-am-paused');
document.addEventListener('visibilitychange', () => {
  if (document.hidden) schedulePrewarm();
});
// Frames do not come in a background tab: the steps go on timers there.
const prewarmStep = fn => (document.hidden ? setTimeout(fn, 0) : requestAnimationFrame(fn));
function prewarmBehind() {
  const behind = behindPage();
  const key = behindKey(behind);
  // Only while it is open and still, and the person is not in the middle of something on it.
  if (
    !behind ||
    !key ||
    key === prewarmedBehind ||
    !root.classList.contains('ytmls-am-page-open') ||
    root.classList.contains('ytmls-am-page-moving') ||
    !prewarmQuiet()
  ) {
    return;
  }
  prewarming = true;
  root.classList.add('ytmls-am-prewarm');
  prewarmStep(() => {
    let pictures = [];
    try {
      void behind.offsetHeight;
      pictures = [...behind.querySelectorAll('img')]
        .filter(img => {
          if (!(img.currentSrc || img.src) || img.complete === false) return false;
          const r = img.getBoundingClientRect();
          return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        })
        .slice(0, 60);
    } catch (_) {}
    Promise.race([
      Promise.allSettled(pictures.map(img => img.decode?.())),
      new Promise(resolve => setTimeout(resolve, 1500))
    ]).then(() => {
      // One painted frame with it laid out, then back out of the way.
      prewarmStep(() =>
        prewarmStep(() => {
          root.classList.remove('ytmls-am-prewarm');
          prewarmedBehind = key;
          prewarming = false;
        })
      );
    });
  });
}

// What kind of page each browse page is, as attributes for apple-shell.css: an album or playlist
// (it has a header: striped rows) or a library page (filter chips and no carousels). The CSS used
// to ask this itself (ytmusic-browse-response:has(…) …), and then the browser restyled the whole
// page, every row of a long playlist, whenever anything in it changed (the playing song's mark, a
// hundred more songs loading in): some 16,000 parts at a time for 1,000 songs. Asked again every
// couple of seconds at most; a page keeps its kind while it is open.
let browseKindAt = new WeakMap();
// A page element YouTube Music reuses for the next page is asked again at once.
let navigatedAt = -1e9;
addEventListener(
  'yt-navigate-finish',
  () => {
    browseKindAt = new WeakMap();
    navigatedAt = performance.now();
  },
  true
);
// Moving to another page (home, an album, a search …): the new page rises a little into place and
// fades in, as Apple Music's pages do. Only the page shown is moved, once, for a third of a second;
// not while the Now Playing page covers it.
addEventListener(
  'yt-navigate-finish',
  () => {
    if (!root.classList.contains('ytmls-am') || motionStill() || layoutEl()?.hasAttribute('player-page-open')) return;
    requestAnimationFrame(() => {
      const page = [
        ...document.querySelectorAll(
          'ytmusic-browse-response, ytmusic-search-page, ytmusic-tabbed-search-results-renderer'
        )
      ].find(el => el.offsetParent !== null && el.getClientRects().length);
      if (!page || typeof page.animate !== 'function') return;
      page.animate(
        [
          {opacity: 0, transform: 'translateY(14px)'},
          {opacity: 1, transform: 'none'}
        ],
        {duration: 340, easing: 'cubic-bezier(.2, .8, .3, 1)'}
      );
    });
  },
  true
);
// A live list the browser keeps up to date (no walk over the page on each look).
const browsePages = document.getElementsByTagName?.('ytmusic-browse-response') || [];
function markBrowsePages() {
  const now = performance.now();
  for (const page of browsePages) {
    // Just after a page change its parts are still arriving (Home's chips before its shelves):
    // looked at on every refresh then, and kept for 2s once it has settled.
    if (now - navigatedAt > 4000 && now - (browseKindAt.get(page) || -1e9) < 2000) continue;
    browseKindAt.set(page, now);
    // item(0): stops at the first one (length would count every one in a long page).
    const has = tag => page.getElementsByTagName(tag).item(0) !== null;
    const header = has('ytmusic-responsive-header-renderer') || has('ytmusic-detail-header-renderer');
    const library = has('ytmusic-chip-cloud-renderer') && !has('ytmusic-carousel-shelf-renderer');
    if (page.hasAttribute('data-ytmls-header') !== header) page.toggleAttribute('data-ytmls-header', header);
    if (page.hasAttribute('data-ytmls-library') !== library) page.toggleAttribute('data-ytmls-library', library);
  }
}

// The Mac-style screen is off (its setting, or the browser's own fullscreen).
function putPageBack() {
  // Only the browser's fullscreen (the fullscreen lyrics): keep its moving background.
  const fullscreenAmbient = Boolean(settingsLoaded && wanted && extensionEnabled && document.fullscreenElement);
  // Switched off: everything is put back once, then the regular check rests (it searched the
  // page every 0.7 seconds for as long as the Mac-style screen was off).
  if (inactiveCleaned && !fullscreenAmbient) return;
  // A new cover still waiting its moment (updateAmbient) would put a background back after this.
  if (!fullscreenAmbient) clearTimeout(ambientPendingTimer);
  const all = selector => document.querySelectorAll(selector);
  root.classList.remove(
    'ytmls-am',
    'ytmls-am-ambient-on',
    'ytmls-am-compact',
    'ytmls-am-no-side',
    'ytmls-am-autohide',
    'ytmls-am-side-peek',
    'ytmls-am-video-full'
  );
  all('ytmusic-player-page').forEach(page => VIDEO_VARS.forEach(name => page.style.removeProperty(name)));
  all('.ytmls-am-album-actions').forEach(box => box.remove());
  if (fullscreenAmbient) {
    updateAmbient();
  } else {
    all('.ytmls-am-ambient').forEach(layer => layer.remove());
    document.getElementById?.('ytmls-fullscreen')?.removeAttribute('data-ambient-ready');
    markBrightBackdrop();
  }
  fitPlayerPage();
  for (const name of ['ytmls-am-native-hidden', 'ytmls-am-album-row']) {
    all(`.${name}`).forEach(el => el.classList.remove(name));
  }
  inactiveCleaned = !fullscreenAmbient;
  // Fitted again when it comes back on: the sizes were taken off above, and with the old key kept,
  // switched back on in the same place (nothing else changed) left the cover at YouTube Music's
  // own smaller size until the page was opened again.
  lastFitKey = '';
}

// While YouTube Music switches its side menu, for a moment neither the wide nor the narrow one
// is there: keep the last width until the gap has lasted a while (no flash of a missing sidebar).
function bridgeSideGap(layout, now) {
  if (layout.side < 40 && lastSide >= 40) {
    if (!sideGoneSince) sideGoneSince = now;
    if (now - sideGoneSince < 700) {
      layout.side = lastSide;
      setTimeout(queueRefresh, 120);
    }
  } else {
    sideGoneSince = 0;
  }
  lastSide = layout.side;
}

// The sidebar is shown only over the page now, so YouTube Music's own side menu is kept narrow:
// its column is then a small margin instead of a wide empty strip on the left of every page.
function keepGuideNarrow(layout, now) {
  if (!options.autohide || layout.side < 160 || now - lastGuideNarrowAt <= 4000) return;
  // Not while the Now Playing page opens or closes: narrowing the side menu then changed the
  // page's layout in the middle of the motion.
  if (layoutEl()?.hasAttribute('player-page-open') || root.classList.contains('ytmls-am-page-moving')) return;
  if (!guideButton()) return;
  lastGuideNarrowAt = now;
  press(guideButton());
  followLayout?.(700);
}

function showLayout(layout) {
  const key = `${layout.top}:${layout.side}`;
  if (key !== lastLayout) {
    lastLayout = key;
    root.style.setProperty('--ytmls-am-top', `${layout.top}px`);
    root.style.setProperty('--ytmls-am-side', `${layout.side}px`);
  }
  if (!root.classList.contains('ytmls-am')) root.classList.add('ytmls-am');
  // The window's moving background replaces Music Glass's drifting haze (see apple-shell.css).
  root.classList.toggle('ytmls-am-ambient-on', options.ambient);
  root.classList.toggle('ytmls-am-compact', layout.side > 0 && layout.side < 160);
  root.classList.toggle('ytmls-am-no-side', layout.side < 40);
  if (layout.side >= 40 && root.classList.contains('ytmls-am-drawer-open')) {
    root.classList.remove('ytmls-am-drawer-open');
  }
  if (!ui.sideToggle) return;
  ui.sideToggle.hidden = !guideButton() || layout.side < 40;
  const label = layout.side >= 160 ? 'サイドバーを狭くする' : 'サイドバーを広げる';
  if (ui.sideToggle.getAttribute('aria-label') !== label) ui.sideToggle.setAttribute('aria-label', label);
}

function refreshMeasured() {
  if (!active()) {
    putPageBack();
    return;
  }
  inactiveCleaned = false;
  const layout = measure();
  if (!layout) {
    root.classList.remove('ytmls-am');
    return;
  }
  const now = performance.now();
  bridgeSideGap(layout, now);
  schedulePrewarm();
  markBrowsePages();
  build();
  root.classList.toggle('ytmls-am-autohide', options.autohide);
  keepGuideNarrow(layout, now);
  showLayout(layout);
  renderGuide();
  // The play state and the progress bar must not keep the song's title and artwork from showing
  // (a failure there left the display empty and unclickable): each part on its own.
  for (const [name, part] of Object.entries({bindVideo, updateNowPlaying})) {
    try {
      part();
    } catch (error) {
      toolbarError = `${name}: ${String(error?.message || error).slice(0, 80)}`;
    }
  }
  updateAmbient();
  watchCover();
  tidyToasts();
  ensureAlbumActions();
  watchPlayerPage();
  // Only when something it depends on changed (the page opening or closing calls it through the
  // observer): it reads positions, which made the browser lay the large page out every 700ms.
  const page = layoutEl()?.querySelector(':scope > ytmusic-player-page');
  const fitKey = [
    layoutEl()?.hasAttribute('player-page-open'),
    lastLayout,
    `${innerWidth}x${innerHeight}`,
    page?.querySelector(':scope #main-panel > ytmusic-player')?.hasAttribute('video-mode'),
    page?.hasAttribute('has-av-switcher'),
    root.dataset.ytmlsAvHidden
  ].join(':');
  if (fitKey !== lastFitKey) {
    lastFitKey = fitKey;
    fitPlayerPage();
  }
  fitVideo(page);
  updatePlayState();
}
let lastFitKey = '';

let refreshQueued = false;
function queueRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    refresh();
  });
}

function start() {
  refresh();
  // At the start of a frame, like the content script's tick (reads there seldom force a layout).
  setInterval(() => {
    if (!document.hidden) queueRefresh();
  }, 700);
  addEventListener('resize', queueRefresh);
  document.addEventListener('fullscreenchange', queueRefresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      queueRefresh();
      startProgress();
    }
  });
  window.addEventListener('yt-navigate-finish', queueRefresh, true);
}

chrome.storage.sync?.get({enabled: true}, stored => {
  extensionEnabled = stored.enabled !== false;
  queueRefresh();
});
chrome.storage.local.get(defaults, stored => {
  wanted = stored.appleShellEnabled !== false;
  readOptions(stored);
  settingsLoaded = true;
  queueRefresh();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.enabled) extensionEnabled = changes.enabled.newValue !== false;
  if (area === 'local' && changes.appleShellEnabled) wanted = changes.appleShellEnabled.newValue !== false;
  if (area === 'local') {
    const changed = {};
    for (const key of ['appleAmbientEnabled', 'appleSideAutohide', 'appleAlbumButtons']) {
      if (changes[key]) changed[key] = changes[key].newValue;
    }
    if (Object.keys(changed).length) {
      readOptions(changed);
      if (!options.autohide) toggleSidePeek(false);
      queueRefresh();
    }
  }
  if (changes.enabled || changes.appleShellEnabled) queueRefresh();
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
else start();
