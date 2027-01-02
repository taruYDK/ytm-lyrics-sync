(() => {
  'use strict';
  const defaults = {
    musicGlassEnabled: true,
    musicGlassArtwork: true,
    musicGlassIntensity: 65,
    musicGlassHideScrollbar: false
  };
  const root = document.documentElement;
  let settings = {...defaults};
  let extensionEnabled = true;
  // The Mac-style screen is built on this theme (without it the window turned black and its parts
  // lost their look), so the theme stays on while that screen is on; its switch shows only without it.
  let macShell = true;
  const themeEnabled = () => extensionEnabled && (settings.musicGlassEnabled || macShell);
  let backdrop;
  let timer;
  let generation = 0;
  let artworkRevision = 0;
  let lastArt = '';
  let artworkReady = false;
  const surfaces = new Map();
  let surfaceFrame = 0;
  function scheduleSurfacePaint() {
    if (!themeEnabled() || document.hidden || surfaceFrame) return;
    if (typeof requestAnimationFrame !== 'function') {
      paintSurfaces();
      return;
    }
    surfaceFrame = requestAnimationFrame(() => {
      surfaceFrame = 0;
      paintSurfaces();
    });
  }
  const surfaceResizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleSurfacePaint) : null;
  // Parts looked for on every scroll frame (the tabs) and every repaint: kept once found while they
  // are on the page, and a miss is trusted for a second. A page without tabs (a long playlist) was
  // walked from top to bottom, each of its rows, on every frame of a scroll.
  const kept = new Map();
  function keptQuery(selector) {
    const entry = kept.get(selector);
    const now = typeof performance === 'object' ? performance.now() : Date.now();
    if (entry?.el?.isConnected) return entry.el;
    if (entry && !entry.el && now - entry.at < 1000) return null;
    const el = document.querySelector?.(selector) ?? null;
    kept.set(selector, {el, at: now});
    return el;
  }
  document.addEventListener('ytmls-page-changed', () => kept.clear());
  let artworkHost;
  let artworkObserver;
  function artworkLoaded(event) {
    if (event.target?.tagName === 'IMG') scheduleArtworkUpdate();
  }
  // A new cover is painted into the glass once it has stayed for a moment: skipping through songs
  // quickly, each one was loaded and painted only to be replaced at once.
  let artworkTimer = 0;
  function scheduleArtworkUpdate() {
    clearTimeout(artworkTimer);
    artworkTimer = setTimeout(update, 300);
  }
  function watchArtwork() {
    const host = keptQuery('ytmusic-player-bar') || keptQuery('ytmusic-miniplayer');
    if (!host?.addEventListener || host === artworkHost || typeof MutationObserver === 'undefined') return;
    artworkObserver?.disconnect();
    artworkHost?.removeEventListener('load', artworkLoaded, true);
    artworkHost = host;
    host.addEventListener('load', artworkLoaded, true);
    artworkObserver = new MutationObserver(records => {
      if (
        records.some(
          record =>
            (record.type === 'attributes' && record.target.tagName === 'IMG') ||
            (record.type === 'childList' &&
              [...record.addedNodes].some(node => node.tagName === 'IMG' || node.querySelector?.('img')))
        )
      ) {
        scheduleArtworkUpdate();
      }
    });
    // Observe only the player bar, never the scrolling home or lyrics tree.
    artworkObserver.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['src', 'srcset']
    });
  }
  function fadeOldCanvas(canvas, host, backdropSurface = false) {
    if (!canvas?.cloneNode || !host?.appendChild || !canvas.width || !canvas.height || !canvas.dataset?.paint) return;
    if (
      root.classList.contains('ytmls-extra-motion-disabled') ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }
    const old = canvas.cloneNode(false);
    old.removeAttribute('id');
    old.setAttribute('aria-hidden', 'true');
    if (backdropSurface) {
      Object.assign(old.style, {
        position: 'fixed',
        inset: '0',
        width: '100%',
        height: '100%',
        zIndex: '-1',
        pointerEvents: 'none'
      });
    }
    const ctx = old.getContext('2d');
    if (!ctx || !old.animate) return;
    ctx.drawImage(canvas, 0, 0);
    host.appendChild(old);
    const animation = old.animate(
      [{opacity: Math.max(0, Math.min(100, Number(settings.musicGlassIntensity) || 0)) / 100}, {opacity: 0}],
      {duration: 260, easing: 'ease-out'}
    );
    animation.finished.catch(() => {}).finally(() => old.remove());
  }
  // Where each surface's part was last measured (and whether it was hidden): a new cover only repaints
  // the surfaces at the same places (reuse), without measuring the page again (that made the browser
  // lay the page out several times on every song change). Resizes, scrolls, page changes and the
  // Mac-style screen turning on or off measure again.
  const surfaceGeometry = new WeakMap();
  const TAB_SURFACES = [
    'ytmusic-browse-response ytmusic-tabs',
    ':is(ytmusic-search-page, ytmusic-tabbed-search-results-renderer) ytmusic-tabs'
  ];
  const SURFACES = ['ytmusic-nav-bar', 'ytmusic-player-bar', 'ytmusic-player-page', ...TAB_SURFACES];
  const SURFACE_PIXELS = 192;
  const BACKDROP_PIXELS = 96;
  const between = (low, value, high) => Math.max(low, Math.min(high, value));

  function paintSurfaces(tabsOnly = false, reuse = false) {
    if (!themeEnabled()) return;
    const screen = {width: globalThis.innerWidth, height: globalThis.innerHeight};
    if (!screen.width || !screen.height) return;
    for (const selector of tabsOnly === true ? TAB_SURFACES : SURFACES) {
      const host = keptQuery(selector);
      if (!host?.prepend || !host.getBoundingClientRect) continue;
      // (A part seen hidden is looked at again each time: it may show by now, with no resize to say so.)
      const known = reuse === true ? surfaceGeometry.get(host) : null;
      const kept = known?.hidden ? null : known;
      // Hidden (the Mac-style screen hides YouTube Music's own top bar and player bar): nothing is
      // painted into it, nor faded, on each song; it is painted when it shows again (below).
      if (!kept && typeof getComputedStyle === 'function' && getComputedStyle(host).visibility === 'hidden') {
        surfaceGeometry.set(host, {hidden: true});
        continue;
      }
      const canvas = surfaces.get(host) || addSurface(host);
      const place = kept || measureSurface(host, TAB_SURFACES.includes(selector));
      if (place.width && place.height) paintSurface(canvas, host, place, screen);
    }
    for (const [host, canvas] of surfaces) {
      if (host.isConnected) continue;
      surfaceResizeObserver?.unobserve(host);
      canvas.remove();
      surfaces.delete(host);
    }
    if (tabsOnly !== true) ensureAurora();
  }
  function addSurface(host) {
    const canvas = document.createElement('canvas');
    canvas.className = 'music-glass-surface';
    canvas.width = SURFACE_PIXELS;
    canvas.height = SURFACE_PIXELS;
    canvas.setAttribute('aria-hidden', 'true');
    host.prepend(canvas);
    surfaces.set(host, canvas);
    surfaceResizeObserver?.observe(host);
    return canvas;
  }
  // Layout coordinates do not move with the native opening transform.
  // Sampling a transitioning rectangle can crop outside the bitmap and cache
  // transparent/black strips until the next poll.
  function measureSurface(host, isTabs) {
    const place = {hidden: false, left: 0, top: 0, width: 0, height: 0};
    if (isTabs) {
      const {left, top, width, height} = host.getBoundingClientRect();
      Object.assign(place, {left, top, width, height});
    } else {
      for (let node = host; node; node = node.offsetParent) {
        place.left += node.offsetLeft || 0;
        place.top += node.offsetTop || 0;
      }
      place.width = host.clientWidth;
      place.height = host.clientHeight;
    }
    surfaceGeometry.set(host, place);
    return place;
  }
  // The part of the backdrop that lies behind the surface, stretched over it.
  function paintSurface(canvas, host, place, screen) {
    const last = BACKDROP_PIXELS - 1;
    const x = between(0, (place.left / screen.width) * BACKDROP_PIXELS, last);
    const y = between(0, (place.top / screen.height) * BACKDROP_PIXELS, last);
    const width = Math.max(1, Math.min(BACKDROP_PIXELS - x, (place.width / screen.width) * BACKDROP_PIXELS));
    const height = Math.max(1, Math.min(BACKDROP_PIXELS - y, (place.height / screen.height) * BACKDROP_PIXELS));
    const signature = [artworkRevision, artworkReady, screen.width, screen.height, x, y, width, height].join(':');
    if (canvas.dataset.paint === signature) return;
    if (canvas.dataset.artworkRevision && canvas.dataset.artworkRevision !== String(artworkRevision)) {
      fadeOldCanvas(canvas, host);
    }
    canvas.dataset.paint = signature;
    canvas.dataset.artworkRevision = String(artworkRevision);
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, SURFACE_PIXELS, SURFACE_PIXELS);
    if (artworkReady && backdrop && place.width > 0 && place.height > 0) {
      context.drawImage(backdrop, x, y, width, height, 0, 0, SURFACE_PIXELS, SURFACE_PIXELS);
    }
  }
  let tabsFrame = false;
  document.addEventListener(
    'scroll',
    event => {
      if (tabsFrame || !themeEnabled() || document.hidden || typeof requestAnimationFrame !== 'function') return;
      // Only scrolling of a page that has these tabs matters. The lyrics scroll by themselves on every
      // line while a song plays: measuring the tabs on each of those frames made the browser lay the
      // page out every frame (the main reason playing felt heavier than paused).
      const target = event.target?.nodeType === 1 ? event.target : null;
      if (target?.closest?.('ytmusic-player-page, [id^="ytmls-"], ytmusic-player-bar, ytmusic-miniplayer')) return;
      if (keptQuery('ytmusic-app-layout')?.hasAttribute('player-page-open')) return;
      tabsFrame = true;
      requestAnimationFrame(() => {
        tabsFrame = false;
        paintSurfaces(true);
      });
    },
    {capture: true, passive: true}
  );
  globalThis.addEventListener?.('resize', scheduleSurfacePaint);
  document.addEventListener('transitionend', event => {
    if (
      event.target?.matches?.(
        'ytmusic-app-layout, ytmusic-player-page, ytmusic-nav-bar, #guide-wrapper, #mini-guide-background'
      )
    ) {
      scheduleSurfacePaint();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleSurfacePaint();
  });
  document.addEventListener('ytmls-page-changed', scheduleSurfacePaint);
  // The Mac-style screen turned on or off: YouTube Music's bars hide or show again, painted then.
  let macShown = Boolean(root.classList?.contains?.('ytmls-am'));
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      const now = Boolean(root.classList?.contains?.('ytmls-am'));
      if (now !== macShown) {
        macShown = now;
        scheduleSurfacePaint();
      }
    }).observe(root, {attributes: true, attributeFilter: ['class']});
  }
  const artSelectors = [
    'ytmusic-player-bar .thumbnail-image-wrapper img',
    'ytmusic-player-bar img.image',
    'ytmusic-player-bar img',
    'ytmusic-miniplayer .ytmusicTrackInfoThumbnail',
    'ytmusic-player #song-image img'
  ];
  function safeImage(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com)$/.test(url.hostname)
        ? url.href
        : '';
    } catch {
      return '';
    }
  }
  // Three soft colors (top-left, center, bottom-right of the cover) for the drifting haze.
  function setAuroraPalette(pixels) {
    const region = (x0, y0, x1, y1) => {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * 96 + x) * 4;
          r += pixels[i];
          g += pixels[i + 1];
          b += pixels[i + 2];
          n++;
        }
      }
      const avg = [r / n, g / n, b / n];
      const mean = (avg[0] + avg[1] + avg[2]) / 3;
      // Slightly more saturated and a little darker, so the haze tints rather than brightens.
      return avg.map(v => Math.max(0, Math.min(255, Math.round((mean + (v - mean) * 1.5) * 0.8)))).join(' ');
    };
    root.style.setProperty('--mg-aurora-1', region(0, 0, 40, 40));
    root.style.setProperty('--mg-aurora-2', region(28, 28, 68, 68));
    root.style.setProperty('--mg-aurora-3', region(56, 56, 96, 96));
  }
  // Without readable pixels (or artwork), fall back to the neutral haze instead of the last song's colors.
  function clearAuroraPalette() {
    for (const key of ['--mg-aurora-1', '--mg-aurora-2', '--mg-aurora-3']) root.style.removeProperty(key);
  }
  // The haze lives in the player page, above its surface bitmap and below the content.
  let aurora;
  function ensureAurora() {
    const page = keptQuery('ytmusic-player-page');
    if (!themeEnabled() || !page?.prepend) {
      aurora?.remove();
      aurora = null;
      return;
    }
    if (!aurora) {
      aurora = document.createElement('div');
      aurora.className = 'music-glass-aurora';
      aurora.setAttribute('aria-hidden', 'true');
    }
    if (aurora.parentNode !== page) {
      const surface = surfaces.get(page);
      if (surface?.after) surface.after(aurora);
      else page.prepend(aurora);
    }
  }
  // Mean luminance above the target is reduced with a light black layer (at most 25%).
  function backdropShadeAlpha(pixels) {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 16) {
      sum += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
      count++;
    }
    const luma = count ? sum / count : 0;
    backdropIsLight = luma > 0.32; // no brighter: the texts on it are white
    const target = 0.4;
    return luma > target ? Math.min(0.25, 1 - target / luma) : 0;
  }
  function update() {
    if (document.hidden) return;
    watchArtwork();
    paintSurfaces(false, true);
    if (!themeEnabled() || !settings.musicGlassArtwork || !document.body) return;
    ensureBackdrop();
    const art = currentArtwork();
    if (art === lastArt) return;
    lastArt = art;
    root.style.removeProperty('--ytmls-art-accent');
    // Keep the previous frame until the replacement image has decoded.
    const token = ++generation;
    const canvas = backdrop;
    // Its pixels are read for the song's colors: said the first time the context is asked for, or it is ignored.
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (art) loadArtwork(art, context, () => token === generation && backdrop === canvas);
  }
  function ensureBackdrop() {
    if (backdrop && backdrop.parentNode === document.body) return;
    backdrop?.remove();
    backdrop = document.createElement('canvas');
    backdrop.width = BACKDROP_PIXELS;
    backdrop.height = BACKDROP_PIXELS;
    backdrop.id = 'music-glass-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.prepend(backdrop);
    lastArt = '';
  }
  function currentArtwork() {
    for (const selector of artSelectors) {
      const img = document.querySelector(selector);
      const art = safeImage((img?.srcset ? img.currentSrc : img?.src) || img?.currentSrc || '');
      if (art) return art;
    }
    return '';
  }
  // Read with its pixels first (cors); a cover that refuses that is still shown, without its colors.
  function loadArtwork(art, context, stillWanted, cors = true) {
    const image = new Image();
    if (cors) image.crossOrigin = 'anonymous';
    image.onerror = () => {
      if (!stillWanted()) return;
      root.style.removeProperty('--ytmls-art-accent');
      if (cors) loadArtwork(art, context, stillWanted, false);
    };
    image.onload = () => {
      if (stillWanted() && image.naturalWidth && image.naturalHeight) showArtwork(image, context);
    };
    image.src = art;
  }
  function showArtwork(image, context) {
    const canvas = backdrop;
    if (artworkReady) {
      canvas.dataset.paint = '1';
      fadeOldCanvas(canvas, document.body, true);
    }
    // Bake blur into a tiny bitmap once per cover, not a viewport filter.
    const size = BACKDROP_PIXELS;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const left = (image.naturalWidth - side) / 2;
    const top = (image.naturalHeight - side) / 2;
    canvas.width = size;
    canvas.height = size;
    context.clearRect(0, 0, size, size);
    context.filter = 'blur(5px) saturate(1.55) brightness(.62)';
    context.drawImage(image, left, top, side, side, -12, -12, size + 24, size + 24);
    try {
      useArtworkColors(context);
    } catch (_) {
      root.style.removeProperty('--ytmls-art-accent');
      clearAuroraPalette();
    }
    lightBackdrop(context);
    artworkReady = true;
    artworkRevision++;
    paintSurfaces(false, true);
    document.dispatchEvent?.(new Event('ytmls-glass-artwork-painted'));
  }
  // 背景の明るさ (settings.js marks the page): after the song's colors were read, so those stay the same.
  function lightBackdrop(context) {
    const choice = root.dataset?.ytmlsBackdrop;
    const size = BACKDROP_PIXELS;
    context.filter = 'none';
    if (choice === 'dim') {
      context.fillStyle = 'rgba(0,0,0,.45)';
      context.fillRect(0, 0, size, size);
    } else if (choice === 'bright' && !backdropIsLight) {
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = 0.25;
      context.drawImage(context.canvas, 0, 0);
      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';
    }
  }
  document.addEventListener('ytmls-backdrop-light', () => {
    lastArt = '';
    update();
  });
  let backdropIsLight = false;
  function useArtworkColors(context) {
    const size = BACKDROP_PIXELS;
    const pixels = context.getImageData(0, 0, size, size).data;
    const accent = strongestColor(pixels);
    if (accent) {
      const light = accent.map(value => Math.min(255, Math.round(value * 0.55 + 140)));
      root.style.setProperty('--ytmls-art-accent', light.join(' '));
    } else {
      root.style.removeProperty('--ytmls-art-accent');
    }
    setAuroraPalette(pixels);
    // Bright covers make white lyrics hard to read: darken only those, toward a fixed brightness.
    const shade = backdropShadeAlpha(pixels);
    if (shade <= 0) return;
    context.filter = 'none';
    context.fillStyle = `rgba(0,0,0,${shade})`;
    context.fillRect(0, 0, size, size);
  }
  // The most colorful pixel that is not too dark (every 16th is looked at); null for a gray cover.
  function strongestColor(pixels) {
    let best = null;
    let score = 0;
    for (let i = 0; i < pixels.length; i += 64) {
      const color = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const high = Math.max(...color);
      const weight = (high - Math.min(...color)) * Math.min(high, 180);
      if (weight <= score) continue;
      score = weight;
      best = color;
    }
    return best;
  }
  function schedule() {
    if (!timer && themeEnabled() && settings.musicGlassArtwork) {
      timer = setTimeout(() => {
        timer = null;
        update();
      }, 0);
    }
  }
  function trimGuideAtPlayer() {
    if (document.hidden || !themeEnabled()) return;
    const player = document.querySelector?.('ytmusic-player-bar') || document.querySelector?.('ytmusic-miniplayer');
    if (!player?.getBoundingClientRect) return;
    const edge = player.getBoundingClientRect();
    const nav = document.querySelector('ytmusic-nav-bar');
    const navBounds = nav?.getBoundingClientRect?.();
    // Only trim the stationary guide. The scrolling content must use native clipping.
    for (const selector of ['ytmusic-app-layout #guide-wrapper', 'ytmusic-app-layout #mini-guide-background']) {
      const guide = document.querySelector(selector);
      if (!guide?.getBoundingClientRect) continue;
      const bounds = guide.getBoundingClientRect();
      const overlap = edge.height > 0 ? Math.max(0, Math.min(bounds.height, bounds.bottom - edge.top)) : 0;
      const top =
        navBounds?.height > 0 ? Math.max(0, Math.min(bounds.height - overlap, navBounds.bottom - bounds.top)) : 0;
      const topValue = top + 'px';
      const bottomValue = overlap + 'px';
      if (guide.style.getPropertyValue('--mg-guide-top-clip') !== topValue) {
        guide.style.setProperty('--mg-guide-top-clip', topValue);
      }
      if (guide.style.getPropertyValue('--mg-guide-bottom-clip') !== bottomValue) {
        guide.style.setProperty('--mg-guide-bottom-clip', bottomValue);
      }
    }
  }
  globalThis.addEventListener?.('resize', trimGuideAtPlayer);
  // A fallback only (resize calls it): each run measures the page.
  setInterval(trimGuideAtPlayer, 10000);
  let watchedMenu;
  let menuObserver;
  function syncExpandedControls() {
    if (document.hidden) return;
    const menu = document.querySelector?.('ytmusic-player-expanding-menu#expanding-menu');
    if (menu !== watchedMenu) {
      menuObserver?.disconnect();
      watchedMenu = menu;
      if (menu && typeof MutationObserver !== 'undefined') {
        menuObserver = new MutationObserver(syncExpandedControls);
        menuObserver.observe(menu, {
          attributes: true,
          attributeFilter: ['style', 'class', 'aria-hidden', 'hidden', 'opened']
        });
      }
    }
    let open = false;
    if (themeEnabled() && menu?.getClientRects && typeof getComputedStyle === 'function') {
      const style = getComputedStyle(menu);
      open = menu.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    }
    root.classList.toggle('music-glass-controls-open', open);
  }
  // The menu's own attribute changes call it at once; this is only a fallback (it reads styles).
  setInterval(syncExpandedControls, 5000);
  function apply() {
    root.classList.toggle('music-glass', themeEnabled());
    root.classList.toggle('music-glass-hide-scrollbar', extensionEnabled && settings.musicGlassHideScrollbar === true);
    root.style.setProperty(
      '--mg-art-opacity',
      String(Math.max(0, Math.min(100, Number(settings.musicGlassIntensity) || 0)) / 100)
    );
    // Measured after all that is written on the page's root: in turn, each measuring styled the whole
    // page anew.
    trimGuideAtPlayer();
    syncExpandedControls();
    if (!themeEnabled() || !settings.musicGlassArtwork) {
      root.style.removeProperty('--ytmls-art-accent');
      clearAuroraPalette();
      generation++;
      artworkReady = false;
      backdrop?.remove();
      backdrop = null;
      lastArt = '';
    } else {
      update();
    }
    if (!themeEnabled()) {
      surfaceResizeObserver?.disconnect();
      for (const canvas of surfaces.values()) canvas.remove();
      surfaces.clear();
    } else {
      paintSurfaces();
    }
    ensureAurora();
  }
  // Both stores are read before it is first put on (it was done twice, the first time for nothing).
  let toRead = chrome.storage.sync ? 2 : 1;
  const readOne = () => {
    if (--toRead === 0) apply();
  };
  chrome.storage.sync?.get({enabled: true}, stored => {
    extensionEnabled = stored.enabled !== false;
    readOne();
  });
  // Read together, so the first paint already knows whether the Mac-style screen keeps the theme on.
  chrome.storage.local.get({...defaults, appleShellEnabled: true}, stored => {
    macShell = stored.appleShellEnabled !== false;
    const {appleShellEnabled, ...theme} = stored;
    settings = {...defaults, ...theme};
    readOne();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enabled) {
      extensionEnabled = changes.enabled.newValue !== false;
      apply();
      return;
    }
    if (area === 'local' && changes.appleShellEnabled) {
      macShell = changes.appleShellEnabled.newValue !== false;
      if (!Object.keys(defaults).some(key => changes[key])) {
        apply();
        return;
      }
    }
    if (area !== 'local' || !Object.keys(defaults).some(key => changes[key])) return;
    for (const key of Object.keys(defaults)) if (changes[key]) settings[key] = changes[key].newValue ?? defaults[key];
    apply();
  });
  // pointer-events:none lets clicks fall through to the native player.
  // Capture artwork activation before it reaches the player's handlers instead.
  function blockArtworkActivation(event) {
    if (!themeEnabled()) return;
    const path = event.composedPath?.() || [event.target];
    if (!path.some(node => node?.matches?.('ytmusic-player #song-image'))) return;
    if (event.type === 'keydown' && ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown']) {
    document.addEventListener(type, blockArtworkActivation, true);
  }
  // A bounded check avoids observing every lyrics/list DOM mutation.
  // The player bar's picture is watched (load events, src changes); this is only a fallback, and each
  // run measures where the glass surfaces sit.
  // Not while the theme is off (nothing to paint then).
  setInterval(() => {
    if (!document.hidden && settings.musicGlassArtwork && themeEnabled()) update();
  }, 8000);
  document.addEventListener('visibilitychange', schedule);
})();
