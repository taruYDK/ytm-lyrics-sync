  // ---------- Album and playlist pages: red 再生 / シャッフル capsules, like the Mac ----------
  // In front of YouTube Music's round play button (which is then hidden); 再生 presses it.
  // シャッフル uses the header's own シャッフル menu entry, else plays and turns shuffle on.
  function albumHeader() {
    return document.querySelector('ytmusic-browse-response:not([hidden]) :is(ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer)');
  }
  function menuEntry(pattern) {
    return [...document.querySelectorAll(':is(ytmusic-menu-popup-renderer, tp-yt-iron-dropdown) :is(ytmusic-menu-navigation-item-renderer, ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer, yt-list-item-view-model)')]
      .find(item => item.offsetParent !== null && pattern.test(item.textContent || '')) || null;
  }
  // The red "再生": the list from its first song (player-bridge.js 'play-header'). If the bridge does
  // not answer that it could, the header's own round button is pressed. That button pauses and
  // resumes when its list is already playing, so a pause or resume counts as taken (pressing it a
  // second time only undid the first press, and nothing seemed to happen).
  let albumPlayId = 0;
  function playAlbum(nativePlay, shuffle = false, fallback = () => pressHeaderPlay(nativePlay)) {
    const id = ++albumPlayId;
    if (!bridge) { fallback(); return; }
    let answered = false;
    const before = trackState();
    const stop = bridge.listen(message => {
      if (message?.type !== 'play-header-result' || message.payload?.id !== id) return;
      answered = true; stop();
      if (!message.payload.ok) { fallback(); return; }
      // Sent, but YouTube Music may not have taken it: then the old way after all.
      setTimeout(() => { if (id === albumPlayId && trackState() === before) fallback(); }, 1500);
    });
    bridge.send({type: 'play-header', payload: {id, shuffle}});
    setTimeout(() => { if (!answered) { stop(); fallback(); } }, 400);
  }
  function pressHeaderPlay(nativePlay) {
    const before = trackState(), paused = currentVideo()?.paused;
    press(nativePlay, () => trackState() !== before || currentVideo()?.paused !== paused);
  }
  // The red "シャッフル": the header's "シャッフル再生" through the bridge (playAlbum); if that cannot
  // be done, its ⋮ menu is opened and the entry pressed (the old way).
  function shuffleAlbum(header, nativePlay) {
    playAlbum(nativePlay, true, () => shuffleAlbumByMenu(header, nativePlay));
  }
  function shuffleAlbumByMenu(header, nativePlay) {
    const menuButton = header.querySelector('ytmusic-menu-renderer :is(yt-button-shape button, button, tp-yt-paper-icon-button), ytmusic-menu-renderer yt-icon-button');
    const fallback = () => {
      pressHeaderPlay(nativePlay);
      // YouTube Music's own shuffle button: reorders the album just started.
      // Not when the extension's own shuffle is on (both at once would fight over the order).
      setTimeout(() => { if (!shuffleMode && !ytmShuffleOn()) press(barButton('.shuffle')); }, 1400);
    };
    if (!menuButton) { fallback(); return; }
    menuButton.click();
    setTimeout(() => {
      const entry = menuEntry(/シャッフル|shuffle/i);
      if (entry) { (entry.querySelector('a, tp-yt-paper-item, #navigation-endpoint') || entry).click(); return; }
      // Closed again (a second press on its button; Escape sent to the page did not close it).
      if (document.querySelector('ytmusic-menu-popup-renderer')?.offsetParent) menuButton.click();
      fallback();
    }, 260);
  }
  // YouTube Music's own notifications ("高く評価した音楽に保存されました" and the like) close by
  // themselves a few seconds after they appear (some stayed until closed by hand). Not while the
  // mouse is on one. Its close button is pressed; if it does not go, it is faded out.
  const TOAST_SECONDS = 4.5;
  const toastSeen = new WeakMap();
  function tidyToasts() {
    const now = performance.now();
    // A label left by a control that went away under the pointer (the fullscreen lyrics' volume,
    // closed with Esc while the mouse was on it: no pointerleave comes).
    if (tipEl?.classList.contains('is-on') && tipOwner && (!tipOwner.isConnected || !tipOwner.getClientRects().length)) hideTip();
    for (const toast of document.querySelectorAll('tp-yt-paper-toast')) {
      const style = getComputedStyle(toast);
      const gone = toast.classList.contains('ytmls-am-toast-gone');
      // Open by its own mark when it has one (paper-toast's class or attribute); else by being drawn.
      // Our own fade (opacity 0) does not count as closed: it would show again the next moment.
      const marked = toast.classList.contains('paper-toast-open') || toast.hasAttribute('opened');
      const laidOut = style.display !== 'none' && style.visibility !== 'hidden' && toast.getClientRects().length > 0;
      let seen = toastSeen.get(toast);
      if (seen?.marked && !marked) { toastSeen.delete(toast); if (gone) toast.classList.remove('ytmls-am-toast-gone'); continue; }
      const shown = laidOut && (marked || gone || parseFloat(style.opacity) > .05);
      const key = (toast.textContent || '').replace(/\s+/g, ' ').trim();
      if (!shown || !key) {
        if (seen) toastSeen.delete(toast);
        if (!shown && toast.classList.contains('ytmls-am-toast-gone')) toast.classList.remove('ytmls-am-toast-gone');
        continue;
      }
      if (!seen || seen.key !== key || (marked && !seen.marked)) {
        seen = {key, at: now, pressedAt: 0, marked};
        toastSeen.set(toast, seen);
        toast.classList.remove('ytmls-am-toast-gone');
      }
      if (toast.matches(':hover')) { seen.at = now; continue; }
      if (!seen.pressedAt && now - seen.at > TOAST_SECONDS * 1000) {
        seen.pressedAt = now;
        // The button itself, not its wrapper (a list of selectors finds the wrapper first, being
        // earlier in the page).
        const host = toast.querySelector('#close-button, #dismiss-button, [aria-label="閉じる"], [aria-label="Close"], yt-icon-button');
        const close = host?.matches('button') ? host : (host?.querySelector('button') || host);
        if (close) close.click();
        else toast.classList.add('ytmls-am-toast-gone');
      } else if (seen.pressedAt && now - seen.pressedAt > 1000) toast.classList.add('ytmls-am-toast-gone');
    }
  }
  function ensureAlbumActions() {
    if (!options.album) {
      document.querySelectorAll('.ytmls-am-album-actions').forEach(box => box.remove());
      document.querySelectorAll('.ytmls-am-native-hidden').forEach(el => el.classList.remove('ytmls-am-native-hidden')); document.querySelectorAll('.ytmls-am-album-row').forEach(el => el.classList.remove('ytmls-am-album-row'));
      return;
    }
    const header = albumHeader();
    const nativePlay = header?.querySelector('ytmusic-play-button-renderer');
    document.querySelectorAll('.ytmls-am-album-actions').forEach(box => { if (!header || !header.contains(box)) box.remove(); });
    if (!header || !nativePlay) return;
    let box = header.querySelector('.ytmls-am-album-actions');
    if (!box) {
      box = document.createElement('div');
      box.className = 'ytmls-am-album-actions';
      const make = (name, label, icon, onClick) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `ytmls-am-pill ytmls-am-pill-${name}`;
        el.innerHTML = icon || '';
        const text = document.createElement('span');
        text.textContent = label;
        el.append(text);
        el.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); onClick(); });
        return el;
      };
      box.append(
        // The header's own button at the moment of the press (YouTube Music may replace it when it
        // reuses the header for another album).
        make('play', '再生', ICONS.play, () => playAlbum(albumHeader()?.querySelector('ytmusic-play-button-renderer') || nativePlay)),
        make('shuffle', 'シャッフル', ICONS.shuffle, () => { const current = albumHeader() || header; shuffleAlbum(current, current.querySelector('ytmusic-play-button-renderer') || nativePlay); }),
      );
      nativePlay.parentElement.insertBefore(box, nativePlay);
    }
    nativePlay.classList.add('ytmls-am-native-hidden');
    // The capsules get a row of their own above the round buttons (they did not fit beside them).
    box.parentElement?.classList.add('ytmls-am-album-row');
  }

