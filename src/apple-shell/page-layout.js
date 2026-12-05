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
  let peekByHover = false, peekHideTimer = 0;
  function toggleSidePeek(force, byHover = false) {
    const on = typeof force === 'boolean' ? force : !root.classList.contains('ytmls-am-side-peek');
    peekByHover = on && byHover;
    clearTimeout(peekHideTimer);
    root.classList.toggle('ytmls-am-side-peek', on);
  }
  function sidePeekPointer(event) {
    if (event.pointerType === 'touch' || !options.autohide || !root.classList.contains('ytmls-am') || document.fullscreenElement) return;
    const x = event.clientX, shown = root.classList.contains('ytmls-am-side-peek');
    if (!shown) {
      clearTimeout(peekHideTimer);
      peekHideTimer = 0;
      // At the very edge, below the toolbar.
      if (x <= 6 && event.clientY > (ui.lcd?.getBoundingClientRect().bottom || 64)) toggleSidePeek(true, true);
      return;
    }
    if (!peekByHover) return;
    const sidebar = document.querySelector('#ytmls-am .ytmls-am-sidebar');
    const right = sidebar ? sidebar.getBoundingClientRect().right : 240;
    if (x <= right + 32) { clearTimeout(peekHideTimer); peekHideTimer = 0; return; }
    if (peekHideTimer) return;
    peekHideTimer = setTimeout(() => {
      peekHideTimer = 0;
      // Not while its search is being typed in.
      if (peekByHover && !sidebar?.contains(document.activeElement)) toggleSidePeek(false);
    }, 320);
  }
  document.addEventListener('pointermove', sidePeekPointer, {passive: true});
  document.addEventListener('pointerdown', event => {
    if (!root.classList.contains('ytmls-am-side-peek')) return;
    if (event.target?.closest?.('.ytmls-am-sidebar, ytmusic-menu-popup-renderer, tp-yt-iron-dropdown')) return;
    toggleSidePeek(false);
  }, true);
  let pageFitTimer = 0, pageMovingTimer = 0;
  // While the Now Playing page opens or closes, the moving background's drift rests (and a new
  // background waits to be drawn), so the motion has the machine to itself.
  // The page itself also gets ytmls-am-moving: the rules that switch off every blur inside it while
  // it moves are keyed to that, so turning them on and off only works out the styles inside the
  // page again, not those of the whole document (a home page behind has thousands of parts).
  function markPageMoving() {
    const page = layoutEl()?.querySelector(':scope > ytmusic-player-page');
    root.classList.add('ytmls-am-page-moving');
    page?.classList.add('ytmls-am-moving');
    clearTimeout(pageMovingTimer);
    pageMovingTimer = setTimeout(() => {
      root.classList.remove('ytmls-am-page-moving');
      document.querySelectorAll('ytmusic-player-page.ytmls-am-moving').forEach(el => el.classList.remove('ytmls-am-moving'));
    }, 700);
    measurePageMotion();
  }
  // How smooth the last opening or closing was, for 診断情報 (Page motion): the frames of the 0.8 s
  // after the change, the slowest one and how many took longer than 25 ms.
  let pageMotionReport = 'not measured yet', pageMotionRun = 0;
  function measurePageMotion() {
    const run = ++pageMotionRun, began = performance.now();
    let last = began, worst = 0, slow = 0, frames = 0;
    const step = now => {
      if (run !== pageMotionRun) return;
      const gap = now - last; last = now; frames++;
      if (gap > worst) worst = gap;
      if (gap > 25) slow++;
      if (now - began < 800) { requestAnimationFrame(step); return; }
      pageMotionReport = `${root.classList.contains('ytmls-am-page-open') ? 'open' : 'close'}: frames=${frames} worst=${Math.round(worst)}ms slow(>25ms)=${slow}`;
    };
    requestAnimationFrame(step);
  }
  globalThis.ytmlsPageMotionDiagnostics = () => pageMotionReport;
  function fitPlayerPage() {
    const layout = layoutEl();
    const page = layout?.querySelector(':scope > ytmusic-player-page');
    if (!page) return;
    const open = active() && root.classList.contains('ytmls-am') && layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened');
    clearTimeout(pageFitTimer);
    if (open !== root.classList.contains('ytmls-am-page-open')) markPageMoving();
    root.classList.toggle('ytmls-am-page-open', open);
    if (!open) {
      const clear = () => { page.style.removeProperty('--ytmls-am-page-shift'); page.style.removeProperty('--ytmls-am-page-width'); page.style.removeProperty('--ytmls-am-art-max'); };
      if (!active() || !root.classList.contains('ytmls-am')) { clear(); return; }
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
    if (Math.abs(next - shift) > .5) page.style.setProperty('--ytmls-am-page-shift', `${Math.round(next)}px`);
    const width = `${document.documentElement.clientWidth}px`;
    if (page.style.getPropertyValue('--ytmls-am-page-width') !== width) page.style.setProperty('--ytmls-am-page-width', width);
    fitArtwork(page);
  }
  // The cover on the Now Playing page: YouTube Music fits it to the page's height, but after the
  // window is resized (made small, then large again) it sized it by the width alone (800px, past the
  // bottom of the page). Its largest size is the room from the cover's top to the page's bottom,
  // measured from the layout (offsets), so the open and close motion (transforms) does not change it.
  function fitArtwork(page) {
    const player = page.querySelector('#main-panel > ytmusic-player');
    if (!player || player.hasAttribute('video-mode')) { page.style.removeProperty('--ytmls-am-art-max'); return; }
    let top = 0, el = player;
    for (; el && el !== page; el = el.offsetParent) top += el.offsetTop;
    if (el !== page || !page.offsetHeight) return;
    const room = Math.floor(page.offsetHeight - top);
    if (room < 120) return;
    const value = `${room}px`;
    if (page.style.getPropertyValue('--ytmls-am-art-max') !== value) page.style.setProperty('--ytmls-am-art-max', value);
  }
  // The video on the Now Playing page: kept clear of the lyrics column on the right. YouTube Music can
  // make that column wider in video mode (its tabs and lyrics then started under the right part of
  // the video). Its left edge is measured now and then and the video made narrower to keep a gap; the
  // limit goes when the video is not shown. Not while the page opens or closes (its scale would make
  // the sizes wrong).
  function fitVideo(page) {
    const player = page?.querySelector('#main-panel > ytmusic-player');
    const clear = () => { if (page?.style.getPropertyValue('--ytmls-am-video-max')) page.style.removeProperty('--ytmls-am-video-max'); };
    if (!player || !player.hasAttribute('video-mode') || !layoutEl()?.hasAttribute('player-page-open')) { clear(); return; }
    if (root.classList.contains('ytmls-am-page-moving')) return;
    const side = page.querySelector('#side-panel');
    const lefts = [side, side?.querySelector('tp-yt-paper-tabs'), side?.querySelector('#ytmls-panel')]
      .map(el => el?.getBoundingClientRect()).filter(r => r && r.width > 0).map(r => r.left);
    if (!lefts.length) { clear(); return; }
    const box = player.getBoundingClientRect();
    if (!box.width) return;
    const room = Math.floor(Math.min(...lefts) - 32 - box.left);
    const current = parseFloat(page.style.getPropertyValue('--ytmls-am-video-max')) || Infinity;
    // Narrower when it reaches the column; wider again (up to its own size) when there is room.
    const next = box.right > Math.min(...lefts) - 32 ? Math.max(320, room) : (Number.isFinite(current) && room > current + 2 ? room : current);
    if (!Number.isFinite(next)) return;
    if (Math.abs(next - current) > 2) page.style.setProperty('--ytmls-am-video-max', `${Math.round(next)}px`);
  }
  let pageObserver = null, observedLayout = null;
  function watchPlayerPage() {
    const layout = layoutEl();
    if (!layout || layout === observedLayout || typeof MutationObserver === 'undefined') return;
    pageObserver?.disconnect();
    observedLayout = layout;
    // Before the page is drawn open (a mutation callback runs ahead of the next paint).
    pageObserver = new MutationObserver(fitPlayerPage);
    pageObserver.observe(layout, {attributes: true, attributeFilter: ['player-page-open', 'player-fullscreened']});
  }

  let lastGuideNarrowAt = -Infinity;
  function refresh(...args) {
   const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
   try { return refreshMeasured(...args); } finally { if (started) globalThis.ytmlsPerfAdd?.('Mac screen refresh (700ms)', performance.now() - started); }
  }
  // The page given back to YouTube Music: the Mac screen off, or its build failed. Everything it
  // added goes (a failed build used to leave the blurred background shapes over YouTube Music's own
  // page).
  function giveBackPage(keepFullscreenAmbient) {
    // The volume / time label must not stay floating over YouTube Music's page.
    try { hideTip(); } catch (_) {}
    // Shuffle's order on the list goes too, when the extension is switched off.
    if (!extensionEnabled) { try { clearShuffleOrder(); } catch (_) {} }
    root.classList.remove('ytmls-am', 'ytmls-am-ambient-on', 'ytmls-am-compact', 'ytmls-am-no-side', 'ytmls-am-autohide', 'ytmls-am-side-peek');
    document.querySelectorAll('.ytmls-am-album-actions').forEach(box => box.remove());
    // Only the browser's fullscreen (the fullscreen lyrics): keep its moving background.
    if (keepFullscreenAmbient && settingsLoaded && wanted && extensionEnabled && document.fullscreenElement) updateAmbient();
    else document.querySelectorAll('.ytmls-am-ambient').forEach(layer => layer.remove());
    fitPlayerPage();
    document.querySelectorAll('.ytmls-am-native-hidden').forEach(el => el.classList.remove('ytmls-am-native-hidden')); document.querySelectorAll('.ytmls-am-album-row').forEach(el => el.classList.remove('ytmls-am-album-row'));
    if (queuePanel && !queuePanel.hidden) toggleQueuePanel(false);
  }
  function refreshMeasured() {
    if (!active()) { giveBackPage(true); return; }
    const layout = measure();
    // YouTube Music's bar missing for a moment (it is drawn again while pages change): only the class
    // goes, as before; the open queue panel and the moving background stay (a failed build below
    // gives the whole page back).
    if (!layout) { root.classList.remove('ytmls-am'); return; }
    // While YouTube Music switches its side menu, for a moment neither the wide nor the narrow one
    // is there: keep the last width until the gap has lasted a while (no flash of a missing sidebar).
    const now = performance.now();
    if (layout.side < 40 && lastSide >= 40) {
      if (!sideGoneSince) sideGoneSince = now;
      if (now - sideGoneSince < 700) { layout.side = lastSide; setTimeout(queueRefresh, 120); }
    } else sideGoneSince = 0;
    lastSide = layout.side;
    // YouTube Music's own bars are hidden only once ours are really there: a build that failed
    // (or left half a shell) gives the page back to YouTube Music, and is tried again later.
    try { build(); } catch (error) {
      toolbarError = `build: ${String(error?.message || error).slice(0, 80)}`;
      forgetShell();
    }
    if (!shell?.isConnected || !ui.play?.isConnected) {
      if (shell && !shell.isConnected) forgetShell();
      if (!toolbarError) toolbarError = `build: ${shell ? 'no play button' : 'no shell'}`;
      giveBackPage(false);
      return;
    }
    if (toolbarError.startsWith('build:')) toolbarError = '';
    // The sidebar is shown only over the page now, so YouTube Music's own side menu is kept narrow:
    // its column is then a small margin instead of a wide empty strip on the left of every page.
    root.classList.toggle('ytmls-am-autohide', options.autohide);
    observePageOpen();
    // Not while the Now Playing page opens or closes: narrowing the side menu then changed the
    // page's layout in the middle of the motion.
    if (options.autohide && layout.side >= 160 && !layoutEl()?.hasAttribute('player-page-open') && !root.classList.contains('ytmls-am-page-moving') && now - lastGuideNarrowAt > 4000 && guideButton()) {
      lastGuideNarrowAt = now;
      press(guideButton());
      followLayout?.(700);
    }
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
    if (layout.side >= 40 && root.classList.contains('ytmls-am-drawer-open')) root.classList.remove('ytmls-am-drawer-open');
    if (ui.sideToggle) {
      ui.sideToggle.hidden = !guideButton() || layout.side < 40;
      const label = layout.side >= 160 ? 'サイドバーを狭くする' : 'サイドバーを広げる';
      if (ui.sideToggle.getAttribute('aria-label') !== label) { ui.sideToggle.setAttribute('aria-label', label); }
    }
    renderGuide();
    if (layoutEl()?.hasAttribute('player-page-open') && globalThis.ytmlsSideLyrics?.isOpen()) globalThis.ytmlsSideLyrics.toggle(false);
    if (queuePanel && !queuePanel.hidden) {
      if (layoutEl()?.hasAttribute('player-page-open')) toggleQueuePanel(false);
      else renderQueuePanel();
    }
    syncViewButtons();
    // The play state and the progress bar must not keep the song's title and artwork from showing
    // (a failure there left the display empty and unclickable): each part on its own.
    try { bindVideo(); } catch (error) { toolbarError = `bindVideo: ${String(error?.message || error).slice(0, 80)}`; }
    try { updateNowPlaying(); } catch (error) { toolbarError = `updateNowPlaying: ${String(error?.message || error).slice(0, 80)}`; }
    updateAmbient();
    tidyToasts();
    ensureAlbumActions();
    watchPlayerPage();
    // Only when something it depends on changed (the page opening or closing calls it through the
    // observer): it reads positions, which made the browser lay the large page out every 700ms.
    const fitKey = `${layoutEl()?.hasAttribute('player-page-open')}:${lastLayout}:${innerWidth}x${innerHeight}:${layoutEl()?.querySelector(':scope > ytmusic-player-page #main-panel > ytmusic-player')?.hasAttribute('video-mode')}:${layoutEl()?.querySelector(':scope > ytmusic-player-page')?.hasAttribute('has-av-switcher')}`;
    if (fitKey !== lastFitKey) { lastFitKey = fitKey; fitPlayerPage(); }
    fitVideo(layoutEl()?.querySelector(':scope > ytmusic-player-page'));
    updatePlayState();
  }
  let lastFitKey = '';

  let refreshQueued = false;
  function queueRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => { refreshQueued = false; refresh(); });
  }

  function start() {
    refresh();
    // At the start of a frame, like the content script's tick (reads there seldom force a layout).
    setInterval(() => { if (!document.hidden) queueRefresh(); }, 700);
    addEventListener('resize', queueRefresh);
    document.addEventListener('fullscreenchange', queueRefresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { queueRefresh(); startProgress(); } });
    window.addEventListener('yt-navigate-finish', queueRefresh, true);
  }

  // A read error counts as the defaults (it used to throw, and the screen never started).
  chrome.storage.sync?.get({enabled: true}, stored => { extensionEnabled = (chrome.runtime?.lastError ? {} : stored || {}).enabled !== false; queueRefresh(); });
  chrome.storage.local.get(defaults, stored => { const read = chrome.runtime?.lastError ? defaults : stored || defaults; wanted = read.appleShellEnabled !== false; readOptions(read); settingsLoaded = true; queueRefresh(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enabled) extensionEnabled = changes.enabled.newValue !== false;
    if (area === 'local' && changes.appleShellEnabled) wanted = changes.appleShellEnabled.newValue !== false;
    if (area === 'local') {
      const changed = {};
      for (const key of ['appleAmbientEnabled', 'appleSideAutohide', 'appleAlbumButtons']) if (changes[key]) changed[key] = changes[key].newValue;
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
