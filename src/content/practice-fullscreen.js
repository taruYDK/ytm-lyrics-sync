function closePracticeFullscreen(animate = true) {
  const box = practiceFullscreen;
  if (!box || box.inert) return;
  box.inert = true;
  globalThis.ytmlsAmbientClose?.();
  returnPracticeMoreMenu(box);
  if (box.glassPainted) document.removeEventListener('ytmls-glass-artwork-painted', box.glassPainted);
  // The video goes back into its frame once the view is gone: the page waits for that.
  const waiting = animate !== false && fadeInPageOverVideo(true);
  // The page underneath moves again from the moment the lyrics start to fade away.
  document.documentElement.classList.remove('ytmls-fullscreen-open');
  globalThis.ytmlsMarkFullOverVideo?.();
  // The page is drawn again before the artwork flies back into it (it measures where to land).
  clearTimeout(box.stillTimer);
  document.documentElement.classList.remove('ytmls-fullscreen-still');
  // The panel's list scrolls by itself when the page is drawn again (or set aside): not by hand.
  autoScrollUntil = performance.now() + 400;
  // The panel's lyrics did not follow while hidden: back to the current line.
  if (typeof scheduleTrackingRealignment === 'function') scheduleTrackingRealignment();
  document.removeEventListener('keydown', handlePracticeFullscreenSpace, true);
  window.removeEventListener('keydown', strayFullscreenKey, true);
  document.removeEventListener('keyup', handlePracticeFullscreenSpace, true);
  clearTimeout(box.closeTimer);
  box.resizeObserver?.disconnect();
  box.videoButtonsGone?.abort();
  cancelAnimationFrame(box.nowFrame || 0);
  clearTimeout(box.nowTimer || 0);
  clearTimeout(box.idleTimer || 0);
  box.idleTimer = 0;
  box.nowCenterObserver?.disconnect();
  box.nowCenterObserver = null;
  clearTimeout(box.hintTimer || 0);
  clearTimeout(box.stillTimerCorners || 0);
  delete box.dataset.hint;
  cancelAnimationFrame(box.scrollFrame || 0);
  box.scrollFrame = 0;
  const finish = () => {
    practiceFullscreen = null;
    box.remove();
    globalThis.ytmlsFullscreenVideoSync?.();
    if (waiting) fadeInPageOverVideo();
    if (box.returnFocus?.isConnected) box.returnFocus.focus();
  };
  if (animate === false || !playerFeedbackEnabled()) {
    box.coverFlight?.cancel();
    finish();
    return;
  }
  // Fades out with a slight step back: only opacity and transform change, which the graphics card
  // does on its own. (It shrank back into the "その他" button before, by animating the clip of a
  // window-sized layer and the background's blur: both were drawn again for every frame.)
  flyPracticeCover(box, false);
  const leaving = box.melt
    ? meltFullscreen(box, false)
    : box.animate(
        [
          {opacity: 1, transform: 'none'},
          {opacity: 0, transform: 'scale(.985)'}
        ],
        {duration: 180, easing: 'ease-in', fill: 'forwards'}
      );
  leaving.finished.then(finish, finish);
}
// Over the video: the page's video is the view's background, with the rest of the page hidden
// (apple-shell.css). As the view closes, what was hidden comes back softly, not in one frame.
// wait: hidden for now, until called again.
function fadeInPageOverVideo(wait = false) {
  const root = document.documentElement;
  const parts = document.querySelectorAll(
    'ytmusic-player-page #side-panel, ytmusic-player-page ytmusic-av-toggle, body > #ytmls-am'
  );
  if (wait) {
    if (!root.matches('.ytmls-am-video-full.ytmls-am-page-open') || !playerFeedbackEnabled()) return false;
    // At once: the switch has a slow fade of its own.
    for (const el of parts) {
      el.style.setProperty('transition', 'none', 'important');
      el.style.setProperty('opacity', '0', 'important');
    }
    return true;
  }
  const over = root.matches('.ytmls-am-page-open') && document.querySelector('ytmusic-player[video-mode]');
  for (const el of parts) {
    if (el.style.getPropertyPriority?.('opacity')) {
      el.style.removeProperty('opacity');
      el.style.removeProperty('transition');
    }
    if (over && playerFeedbackEnabled()) el.animate?.([{opacity: 0}, {opacity: 1}], {duration: 260, easing: 'ease'});
  }
  return true;
}
// The background's colours change with the song: the last one stays on top as a copy and fades away
// (instead of switching in one frame). Music Glass paints its new background at once when the cover
// has loaded (ytmls-glass-artwork-painted); without it, when the picture drawn here changes.
function fadePracticeBackdrop(box, canvas) {
  if (!canvas?.width || !playerFeedbackEnabled() || typeof canvas.animate !== 'function') return;
  const old = document.createElement('canvas');
  old.width = canvas.width;
  old.height = canvas.height;
  old.className = canvas.className;
  old.setAttribute('aria-hidden', 'true');
  const ctx = old.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(canvas, 0, 0);
  canvas.after(old);
  old
    .animate([{opacity: getComputedStyle(canvas).opacity}, {opacity: 0}], {duration: 700, easing: 'ease'})
    .finished.then(
      () => old.remove(),
      () => old.remove()
    );
}
function paintPracticeBackground(box, fade = false) {
  const canvas = box.querySelector('canvas');
  const glass = document.getElementById('music-glass-backdrop');
  // The same picture as on it already (the regular tick asks three times a second).
  if (glass && canvas.glassShown === glass) return;
  canvas.glassShown = null;
  const ctx = canvas.getContext('2d');
  if (glass?.tagName === 'CANVAS') {
    if (fade) fadePracticeBackdrop(box, canvas);
    ctx.clearRect(0, 0, 96, 96);
    ctx.drawImage(glass, 0, 0, 96, 96);
    canvas.dataset.art = '';
    canvas.glassShown = glass;
    return;
  }
  const image = document.querySelector(`${YTM_BAR_COVER},ytmusic-player #song-image img`);
  const art = image?.currentSrc || image?.src || '';
  if (!image?.complete || !image.naturalWidth || canvas.dataset.art === art) return;
  if (canvas.dataset.art) fadePracticeBackdrop(box, canvas);
  canvas.dataset.art = art;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.clearRect(0, 0, 96, 96);
  ctx.filter = 'blur(5px) saturate(1.2) brightness(.55)';
  ctx.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    -12,
    -12,
    120,
    120
  );
  ctx.filter = 'none';
}
// at: 'once': there from its first frame (after a reload, under the cover of reload-cover.js).
function openPracticeFullscreen(at) {
  // Also without lyrics (the cover, the song and its controls; a note where the lyrics would be),
  // but not with no song at all.
  if (!STATE.enabled || practiceFullscreen || !practiceHasSong()) return;
  // The fullscreen lyrics follow the panel's rows (the current line, the sung words, the readings).
  // Opened before the lyrics tab was ever shown (from 次のコンテンツ, by pressing the cover), there
  // were no rows: the lines showed but never lit up or moved. The panel is made now, off the page,
  // and the lyrics drawn into it (the lyrics tab puts it in place when it is opened).
  if (typeof listEl !== 'undefined' && !listEl && typeof createPanel === 'function') {
    createPanel();
    if (listEl && typeof renderLines === 'function') renderLines();
  }
  const box = createFullscreenView();
  box.returnFocus = document.activeElement;
  document.body.append(box);
  // The window's moving background carries on in the view from its first frame (apple-shell ambient.js).
  globalThis.ytmlsAmbientOpen?.(box);
  practiceFullscreen = box;
  document.documentElement.classList.add('ytmls-fullscreen-open');
  globalThis.ytmlsMarkFullOverVideo?.();
  // Once it has opened (the artwork has flown in from the page), the page underneath, covered by it,
  // is not drawn (style.css, content-visibility): its styles were worked out again and again behind
  // the view (the lyrics panel follows the song there too), and scrolling the lyrics here stalled.
  box.stillTimer = setTimeout(() => {
    if (practiceFullscreen === box && !box.inert) document.documentElement.classList.add('ytmls-fullscreen-still');
    autoScrollUntil = performance.now() + 400;
  }, 700);
  trackingDisplayResumedAt = performance.now();
  document.addEventListener('keydown', handlePracticeFullscreenSpace, true);
  window.addEventListener('keydown', strayFullscreenKey, true);
  document.addEventListener('keyup', handlePracticeFullscreenSpace, true);
  practiceFullSignature = '';
  practiceFullIndex = -1;
  // The page's video comes behind the view.
  globalThis.ytmlsFullscreenVideoSync?.();
  if (typeof updateFullscreenVideoButtons === 'function') updateFullscreenVideoButtons(box);
  refreshPracticeFullscreen();
  box.tabIndex = -1;
  box.focus();
  box.resizeObserver = new ResizeObserver(() => {
    if (practiceFullscreen === box) {
      box.pendingFollow = true;
      syncPracticeFullscreenTracking();
    }
  });
  box.resizeObserver.observe(box.querySelector('.ytmls-full-list'));

  // It fills the browser window, not the whole screen: in the browser's fullscreen, Chrome puts its
  // own "×" at the top whenever the mouse goes up there, and nothing in the page can hide it (F11
  // still makes the browser fullscreen). It fades in with a slight step forward: only opacity and
  // transform change, which the graphics card does on its own (it grew out of the "その他" button
  // before, by animating the clip of a window-sized layer and the background's blur, both drawn
  // again for every frame).
  if (at !== 'once' && playerFeedbackEnabled()) {
    flyPracticeCover(box, true);
    if (box.melt) meltFullscreen(box, true);
    else {
      box.animate(
        [
          {opacity: 0, transform: 'scale(.985)'},
          {opacity: 1, transform: 'none'}
        ],
        {duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)'}
      );
    }
  }
}

// The view and everything in it, not in the page yet.
function createFullscreenView() {
  const box = fullscreenPart('div', '');
  box.id = 'ytmls-fullscreen';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', '全画面歌詞');
  box.setAttribute('aria-modal', 'true');
  const canvas = fullscreenPart('canvas', 'ytmls-full-backdrop');
  canvas.width = 96;
  canvas.height = 96;
  const haze = fullscreenPart('div', 'music-glass-aurora ytmls-full-aurora');
  haze.setAttribute('aria-hidden', 'true');
  box.append(canvas, haze);
  const close = addFullscreenCorner(box);
  const toolbar = addFullscreenSizes(box);
  showFullscreenButtonsNear(box, toolbar, close);
  addFullscreenHeader(box);
  const list = fullscreenPart('div', 'ytmls-full-list');
  box.append(list);
  if (typeof buildFullscreenNowPlaying === 'function') buildFullscreenNowPlaying(box);
  addFullscreenReturn(box, list, close);
  bindFullscreenKeys(box);
  return box;
}
function fullscreenPart(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

// Top right: 閉じる, and the lyrics tab's "…" menu while the view is open.
function addFullscreenCorner(box) {
  const corner = fullscreenPart('div', 'ytmls-full-corner');
  box.append(corner);
  const close = practiceButton(corner, '閉じる', closePracticeFullscreen);
  close.className = 'ytmls-full-close';
  adoptPracticeMoreMenu(box, corner, close);
  if (typeof addFullscreenQueue === 'function') addFullscreenQueue(box);
  box.glassPainted = () => {
    box.querySelector('canvas').glassShown = null;
    if (practiceFullscreen === box && !box.inert) paintPracticeBackground(box, true);
  };
  document.addEventListener('ytmls-glass-artwork-painted', box.glassPainted);
  // A round × like Apple's (the word 閉じる stays as its name for screen readers).
  close.setAttribute('aria-label', '閉じる');
  close.innerHTML =
    '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  return close;
}

// A− / A+: the size of the lyrics in this view, kept for the next time (saved once the presses stop).
let fullscreenScaleSave = 0;
function keepFullscreenScale(scale) {
  STATE.fullscreenFontScale = scale;
  clearTimeout(fullscreenScaleSave);
  fullscreenScaleSave = setTimeout(() => {
    const failed = error => reportSaveError(Error(error?.message || '保存できませんでした'));
    try {
      chrome.storage.sync.set({fullscreenFontScale: scale}, () => {
        if (chrome.runtime.lastError) failed(chrome.runtime.lastError);
      });
    } catch (error) {
      failed(error);
    }
  }, 300);
}
function addFullscreenSizes(box) {
  const toolbar = fullscreenPart('div', 'ytmls-full-size');
  const sizeControls = fullscreenPart('div', 'ytmls-full-group');
  sizeControls.setAttribute('role', 'group');
  sizeControls.setAttribute('aria-label', '歌詞の文字サイズ');
  toolbar.append(sizeControls);
  box.append(toolbar);
  // Starts (setting's first value: 90) a step below full size: at full size a long line filled the lyrics
  // column and wrapped.
  let scale = Number(STATE.fullscreenFontScale) || 90;
  const show = () => {
    box.style.setProperty('--ytmls-full-font-scale', String(scale / 100));
    smaller.disabled = scale <= 70;
    larger.disabled = scale >= 150;
  };
  const resize = delta => {
    scale = Math.min(150, Math.max(70, scale + delta));
    show();
    keepFullscreenScale(scale);
  };
  const smaller = practiceButton(sizeControls, 'A−', () => resize(-10));
  const larger = practiceButton(sizeControls, 'A+', () => resize(10));
  show();
  smaller.setAttribute('aria-label', '歌詞の文字を小さくする');
  larger.setAttribute('aria-label', '歌詞の文字を大きくする');
  return toolbar;
}

// 閉じる and A−/A+ appear only when the pointer comes near them (or one has keyboard focus), not
// whenever the mouse moves somewhere on the screen.
function showFullscreenButtonsNear(box, toolbar, close) {
  const near = (el, x, y) => {
    const r = el.getBoundingClientRect();
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) <= PRACTICE_NEAR_PX;
  };
  const setNear = (key, value) => {
    const v = String(value);
    if (box.dataset[key] !== v) box.dataset[key] = v;
  };
  box.addEventListener(
    'pointermove',
    e => {
      setNear('nearSize', near(toolbar, e.clientX, e.clientY));
      setNear(
        'nearClose',
        near(close, e.clientX, e.clientY) || Boolean(box.moreMenu && near(box.moreMenu, e.clientX, e.clientY))
      );
    },
    {passive: true}
  );
  box.addEventListener('pointerleave', () => {
    setNear('nearSize', false);
    setNear('nearClose', false);
  });
  // Nothing moved or pressed for 3 seconds: they go (data-still) even with the pointer resting beside them,
  // or the keyboard focus left on "…" (Esc on its menu puts it there); both kept them for good. Not under
  // the open menu.
  const stirred = () => {
    if (box.dataset.still) delete box.dataset.still;
    clearTimeout(box.stillTimerCorners);
    if (box.inert) return;
    box.stillTimerCorners = setTimeout(() => {
      if (box.inert || !box.isConnected) return;
      if (box.moreMenu?.open) stirred();
      else box.dataset.still = 'true';
    }, 3000);
  };
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin']) {
    box.addEventListener(type, stirred, {passive: true});
  }
  stirred();
  // Shown faintly for a few seconds once the view has opened, so they are found the first time
  // (style.css data-hint), then they fade away.
  box.hintTimer = setTimeout(() => {
    if (practiceFullscreen !== box || box.inert) return;
    box.dataset.hint = 'true';
    box.hintTimer = setTimeout(() => {
      delete box.dataset.hint;
    }, 2400);
  }, 600);
}

// Header: small cover, title and artist (kept in step with the song in refreshPracticeFullscreen).
function addFullscreenHeader(box) {
  const head = document.createElement('header');
  head.className = 'ytmls-full-head';
  const cover = document.createElement('img');
  cover.className = 'ytmls-full-cover';
  cover.alt = '';
  cover.decoding = 'async';
  const meta = document.createElement('div');
  meta.className = 'ytmls-full-meta';
  const title = document.createElement('h1');
  const artist = document.createElement('p');
  artist.className = 'ytmls-full-artist';
  meta.append(title, artist);
  head.append(cover, meta);
  box.append(head);
  updatePracticeFullscreenHeader(box);
}

// Scrolled away from the current line: a button back to it, at once (it also comes back by itself
// after the set time).
function addFullscreenReturn(box, list, close) {
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'ytmls-full-return';
  if (typeof createReturnRing === 'function') back.append(createReturnRing());
  back.append('今の歌詞に戻る');
  back.addEventListener('click', () => {
    box.manualUntil = 0;
    box.pendingFollow = true;
    syncPracticeFullscreenTracking();
    // Before the first line (no current line to go to): back to the top.
    if (box.dataset.browsing === 'true') {
      delete box.dataset.browsing;
      list.scrollTo({top: 0, behavior: 'smooth'});
    }
    box.focus({preventScroll: true});
  });
  box.append(back);
  // Top right, just left of 閉じる (centred on the same line), clear of the lyrics. It stays shown while
  // the lyrics are scrolled away; 閉じる itself shows only with the pointer near it.
  const placeReturn = () => {
    const b = box.getBoundingClientRect();
    const dots = box.moreMenu?.querySelector(':scope > summary')?.getBoundingClientRect();
    const c = dots?.width ? dots : close.getBoundingClientRect();
    if (!c.width) return;
    back.style.right = Math.round(b.right - c.left + 10) + 'px';
    back.style.left = 'auto';
    back.style.bottom = 'auto';
    back.style.top = Math.round(c.top - b.top + (c.height - back.offsetHeight) / 2) + 'px';
  };
  const pause = () => {
    if (typeof cancelLyricsWave === 'function') cancelLyricsWave(list, true);
    box.manualUntil = performance.now() + (STATE.manualScrollReturnMs || 3500);
    box.pendingFollow = true;
    // Placed when browsing starts, not at each turn of the wheel (it measured the view every time).
    if (box.dataset.browsing !== 'true') {
      box.dataset.browsing = 'true';
      placeReturn();
    }
    if (typeof restartReturnCountdown === 'function') {
      restartReturnCountdown(back.querySelector('.ytmls-return-ring'), STATE.manualScrollReturnMs || 3500);
    }
  };
  list.addEventListener('wheel', pause, {passive: true});
  list.addEventListener('touchmove', pause, {passive: true});
  list.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) pause();
  });
}

function bindFullscreenKeys(box) {
  box.addEventListener('keydown', e => fullscreenKey(box, e));
}
// A key while nothing in the view is chosen: the button pressed last has gone (its part closed, the song
// changed), and the browser gives the keys to the page. Escape did nothing then.
function strayFullscreenKey(e) {
  const box = practiceFullscreen;
  if (!box || box.inert || settingsOverlayEl || box.contains(e.target)) return;
  fullscreenKey(box, e);
}
function fullscreenKey(box, e) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    // (One on its way to its button is closed already: this Escape is for the view.)
    if (box.moreMenu?.open && box.moreMenu.dataset.closing !== 'true') {
      if (typeof closeMoreMenu === 'function') closeMoreMenu(box.moreMenu);
      else box.moreMenu.open = false;
      box.moreMenu.querySelector(':scope > summary')?.focus();
      return;
    }
    if (box.queue) {
      closeFullscreenQueue(box);
      return;
    }
    closePracticeFullscreen();
  } else if (e.key === 'Tab') {
    // Round and round inside the view, over what can be seen (今の歌詞に戻る, the last one, is mostly hidden).
    const stops = [...box.querySelectorAll('button:not(:disabled), summary, input, [tabindex]')].filter(
      el => el.tabIndex >= 0 && el.checkVisibility({checkVisibilityCSS: true})
    );
    const [first, last] = [stops[0], stops.at(-1)];
    const at = document.activeElement;
    if (!box.contains(at) || (e.shiftKey ? at === first || at === box : at === last)) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  }
}
// The song's artwork shown on the page now, to grow the fullscreen view's artwork out of (and to
// shrink it back into): the Now Playing page's large one, else the top bar's, else the player bar's.
function practiceCoverSource() {
  if (typeof straightenCoverTilt === 'function') straightenCoverTilt(); // measured as it lies
  const picks = ['ytmusic-player-page ytmusic-player #song-image img', '.ytmls-am-lcd img.ytmls-am-art', YTM_BAR_COVER];
  for (const selector of picks) {
    for (const img of document.querySelectorAll(selector)) {
      if (
        img.closest('#ytmls-fullscreen') ||
        img.hidden ||
        !img.complete ||
        !img.naturalWidth ||
        !(img.currentSrc || img.src)
      ) {
        continue;
      }
      const r = img.getBoundingClientRect();
      if (
        r.width < 16 ||
        r.height < 16 ||
        r.right <= 0 ||
        r.bottom <= 0 ||
        r.left >= innerWidth ||
        r.top >= innerHeight
      ) {
        continue;
      }
      const style = getComputedStyle(img);
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      return {img, rect: r};
    }
  }
  return null;
}
// The page's cover is smaller while paused (apple-shell.css). The page rests behind the fullscreen view, so
// after a play or pause in there it only starts to change size as the view closes: the flight measured
// the size it was leaving, landed on that, and the cover jumped to the other one. It takes its size at once.
function settlePageCover() {
  for (const box of document.querySelectorAll('ytmusic-player #song-image')) {
    for (const animation of box.getAnimations?.() || []) {
      if (animation.transitionProperty) animation.finish();
    }
  }
}
// Opening: a copy of the artwork flies from where it is on the page to the fullscreen view's large
// artwork and grows into it, while the view fades in around it. Closing: back the other way.
// Only transform and the corners move; the view's own artwork is hidden while the copy flies.
function flyPracticeCover(box, opening) {
  // A flight still running (closed right after opening) stops first.
  box.coverFlight?.cancel();
  box.coverFlight = null;
  const cover = box.querySelector('.ytmls-full-now .ytmls-full-cover');
  if (!cover || cover.hidden || typeof cover.animate !== 'function') return;
  if (!opening) settlePageCover();
  const source = practiceCoverSource();
  if (!source) return;
  const to = cover.getBoundingClientRect();
  if (to.width < 32 || to.height < 32) return;
  const from = source.rect;
  const coverRadius = parseFloat(getComputedStyle(cover).borderTopLeftRadius) || 14;
  const ghost = document.createElement('img');
  ghost.className = 'ytmls-full-cover-flight';
  ghost.alt = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.src = source.img.currentSrc || source.img.src;
  Object.assign(ghost.style, {
    left: to.left + 'px',
    top: to.top + 'px',
    width: to.width + 'px',
    height: to.height + 'px'
  });
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  // Only transform and opacity move: the graphics card runs those by itself. The corners and the
  // shadow changed along the way before, which made the page draw the cover again for every frame
  // just while it was busiest (the view being made): the flight stuttered. The shadow is an element
  // of its own under the copy, drawn once, that only fades.
  const shadow = document.createElement('div');
  shadow.className = 'ytmls-full-cover-flight';
  shadow.setAttribute('aria-hidden', 'true');
  Object.assign(shadow.style, {
    left: ghost.style.left,
    top: ghost.style.top,
    width: ghost.style.width,
    height: ghost.style.height,
    borderRadius: coverRadius + 'px',
    boxShadow: '0 24px 60px rgb(0 0 0 / .5)'
  });
  ghost.style.borderRadius = coverRadius + 'px';
  const away = `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${sx},${sy})`;
  document.body.append(shadow, ghost);
  cover.style.visibility = 'hidden';
  // Closing: the page's own artwork waits under the copy until it lands (else it shows twice).
  const landing = opening ? null : source.img;
  const landingWas = landing?.style.getPropertyValue('visibility') || '';
  if (landing) landing.style.visibility = 'hidden';
  // Its shadow too (a layer of its own behind the cover, apple-shell.css): it showed at the landing
  // place before the copy got there. It fades in once the copy has landed.
  const landingBox = landing?.closest('#song-image');
  landingBox?.setAttribute('data-ytmls-landing', '');
  const timing = {
    duration: opening ? 560 : 420,
    easing: opening ? 'cubic-bezier(.2,.9,.25,1.03)' : 'cubic-bezier(.4,0,.2,1)',
    fill: 'forwards'
  };
  const run = (el, small, large) => el.animate(opening ? [small, large] : [large, small], timing);
  run(shadow, {transform: away, opacity: 0}, {transform: 'none', opacity: 1});
  const flight = run(ghost, {transform: away}, {transform: 'none'});
  // The view's artwork comes back only when this flight is still the current one: one cancelled for
  // the closing flight settles a moment later and must not show it again under the closing copy.
  const done = () => {
    ghost.remove();
    shadow.remove();
    if (opening && box.coverFlight === flight) cover.style.removeProperty('visibility');
    if (landing) {
      if (landingWas) landing.style.visibility = landingWas;
      else landing.style.removeProperty('visibility');
    }
    landingBox?.removeAttribute('data-ytmls-landing');
  };
  box.coverFlight = flight;
  flight.finished.then(done, done);
}
