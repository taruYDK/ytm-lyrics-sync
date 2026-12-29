// ---------- Album and playlist pages: red 再生 / シャッフル capsules, like the Mac ----------
// In front of YouTube Music's round play button (which is then hidden). Both play through the bridge.
function albumHeader() {
  return document.querySelector(
    'ytmusic-browse-response:not([hidden]) :is(ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer)'
  );
}
// Through the bridge (player-bridge.js 'play-header'): the list from its first song, or shuffled. Only if
// it cannot, or YouTube Music has done nothing with it for 5 seconds, the fallback. (After 1.5 seconds a
// list still loading was taken for one that failed: the fallback's press then paused the song just begun.)
const ALBUM_START_MS = 5000;
let albumPlayId = 0;
// Whether the page of the song playing opens for this シャッフル (setting shuffleOpens): 'first' = not when
// the list shuffled last is shuffled again.
let shuffledList = '';
function shuffleOpensPage() {
  const list = location.pathname + location.search;
  const again = list === shuffledList;
  shuffledList = list;
  const when = root.dataset.ytmlsShuffleOpens;
  return when !== 'never' && !(when === 'first' && again);
}
function playAlbum(shuffle, fallback) {
  const opens = shuffle && shuffleOpensPage();
  const id = ++albumPlayId;
  if (!bridge) {
    fallback();
    return;
  }
  let answered = false;
  const state = () => `${location.href}|${trackState()}|${currentVideo()?.paused}`;
  const before = state();
  const track = trackState();
  let started = false;
  const stop = bridge.listen(message => {
    if (message?.type !== 'play-header-result' || message.payload?.id !== id) return;
    answered = true;
    stop();
    if (!message.payload.ok) {
      fallback();
      return;
    }
    if (message.payload.here) {
      if (opens) openPlayerPage();
      return;
    }
    const until = performance.now() + ALBUM_START_MS;
    const look = () => {
      if (id !== albumPlayId) return;
      started ||= state() !== before;
      // Opened once its first song is there. (With Premium, YouTube Music opens it only for a music video.)
      if (started && (!opens || trackState() !== track)) {
        if (opens) openPlayerPage();
        return;
      }
      if (performance.now() < until) setTimeout(look, 200);
      else if (!started) fallback();
    };
    look();
  });
  bridge.send({type: 'play-header', payload: {id, shuffle, closed: shuffle && !opens}});
  setTimeout(() => {
    if (answered) return;
    stop();
    if (id === albumPlayId) fallback();
  }, 3000); // (While a song plays, the page can be busy for over a second.)
}
// The header's own round button. It pauses when its list is already playing: then it is pressed once more.
function pressHeaderPlay(nativePlay) {
  const before = trackState();
  const paused = currentVideo()?.paused;
  press(nativePlay, () => trackState() !== before || currentVideo()?.paused !== paused);
  if (paused !== false) return;
  setTimeout(() => {
    if (trackState() === before && currentVideo()?.paused) press(nativePlay);
  }, 900);
}
// YouTube Music's own "シャッフル再生", through the bridge.
function shuffleAlbum(nativePlay) {
  playAlbum(true, () => {
    pressHeaderPlay(nativePlay);
    setTimeout(() => {
      if (!shuffleOn()) transport.shuffle();
    }, 1400);
  });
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
  if (tipEl?.classList.contains('is-on') && tipOwner && (!tipOwner.isConnected || !tipOwner.getClientRects().length)) {
    hideTip();
  }
  // The next-song card, when its 次へ went away under the pointer (the toolbar rebuilt: no pointerleave).
  if (peekEl?.classList.contains('is-on') && (!peekAnchor?.isConnected || !peekAnchor.matches(':hover'))) hidePeek();
  for (const toast of document.querySelectorAll('tp-yt-paper-toast')) {
    // Closed and never seen open: not measured.
    if (toast.style.display === 'none' && !toastSeen.has(toast)) continue;
    const style = getComputedStyle(toast);
    const gone = toast.classList.contains('ytmls-am-toast-gone');
    // Open by its own mark when it has one (paper-toast's class or attribute); else by being drawn.
    // Our own fade (opacity 0) does not count as closed: it would show again the next moment.
    const marked = toast.classList.contains('paper-toast-open') || toast.hasAttribute('opened');
    const laidOut = style.display !== 'none' && style.visibility !== 'hidden' && toast.getClientRects().length > 0;
    let seen = toastSeen.get(toast);
    if (seen?.marked && !marked) {
      toastSeen.delete(toast);
      if (gone) toast.classList.remove('ytmls-am-toast-gone');
      continue;
    }
    const shown = laidOut && (marked || gone || parseFloat(style.opacity) > 0.05);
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
    if (toast.matches(':hover')) {
      seen.at = now;
      continue;
    }
    if (!seen.pressedAt && now - seen.at > TOAST_SECONDS * 1000) {
      seen.pressedAt = now;
      // The button itself, not its wrapper (a list of selectors finds the wrapper first, being
      // earlier in the page).
      const host = toast.querySelector(
        '#close-button, #dismiss-button, [aria-label="閉じる"], [aria-label="Close"], yt-icon-button'
      );
      const close = host?.matches('button') ? host : host?.querySelector('button') || host;
      if (close) close.click();
      else toast.classList.add('ytmls-am-toast-gone');
    } else if (seen.pressedAt && now - seen.pressedAt > 1000) {
      toast.classList.add('ytmls-am-toast-gone');
    }
  }
}
function ensureAlbumActions() {
  const header = albumHeader();
  const nativePlay = header?.querySelector('ytmusic-play-button-renderer');
  document.querySelectorAll('.ytmls-am-album-actions').forEach(box => {
    if (!header || !header.contains(box)) box.remove();
  });
  if (!header || !nativePlay) return;
  let box = header.querySelector('.ytmls-am-album-actions');
  if (!box) {
    box = document.createElement('div');
    box.className = 'ytmls-am-album-actions';
    const make = (name, label, icon, onClick) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `ytmls-am-pill ytmls-am-pill-${name}`;
      el.innerHTML = `${icon}<span>${label}</span>`;
      el.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
      return el;
    };
    box.append(
      // The header's own button at the moment of the press (YouTube Music may replace it when it
      // reuses the header for another album).
      make('play', '再生', ICONS.play, () =>
        playAlbum(false, () =>
          pressHeaderPlay(albumHeader()?.querySelector('ytmusic-play-button-renderer') || nativePlay)
        )
      ),
      make('shuffle', 'シャッフル', ICONS.shuffle, () => {
        shuffleAlbum(albumHeader()?.querySelector('ytmusic-play-button-renderer') || nativePlay);
      })
    );
    nativePlay.parentElement.insertBefore(box, nativePlay);
  }
  nativePlay.classList.add('ytmls-am-native-hidden');
  // The capsules get a row of their own above the round buttons (they did not fit beside them).
  box.parentElement?.classList.add('ytmls-am-album-row');
}
