// ---------- shared controls (also used by the Now Playing screen in content.js) ----------
const bridge = globalThis.ytmlsBridge;
const volumeState = {volume: null, muted: false, holdUntil: 0};
const lastSnapshot = {videoId: '', at: 0, time: NaN, duration: NaN, state: NaN, rate: 1};
// When the song last changed (not the first song seen: that one may be resumed part way), and the
// previous song's length (see playbackPosition).
let songChange = {at: 0, prevDuration: NaN, prevTime: NaN, prevAt: 0, prevRate: 1, prevPlaying: false};
let lastSongId = '';
bridge?.listen?.(message => {
  if (message?.type !== 'snapshot') return;
  const payload = message.payload || {};
  const id = String(payload.videoId || '');
  if (id && lastSongId && id !== lastSongId) {
    songChange = {
      at: performance.now(),
      prevDuration: lastSnapshot.duration,
      prevTime: lastSnapshot.time,
      prevAt: lastSnapshot.at,
      prevRate: lastSnapshot.rate,
      prevPlaying: lastSnapshot.state === 1
    };
  }
  if (id) lastSongId = id;
  lastSnapshot.videoId = id;
  lastSnapshot.at = performance.now();
  lastSnapshot.time = Number(payload.currentTime);
  lastSnapshot.duration = Number(payload.duration);
  lastSnapshot.state = Number(payload.playerState);
  lastSnapshot.rate = Number(payload.playbackRate) > 0 ? Number(payload.playbackRate) : 1;
  if (performance.now() < volumeState.holdUntil) return;
  if (Number.isFinite(payload.volume)) volumeState.volume = payload.volume;
  if (typeof payload.muted === 'boolean') volumeState.muted = payload.muted;
});
function getVolume() {
  if (volumeState.volume !== null) return {volume: volumeState.volume, muted: volumeState.muted};
  const media = currentVideo();
  return media ? {volume: Math.round(media.volume * 100), muted: media.muted} : {volume: 100, muted: false};
}
function setVolume(value) {
  const volume = Math.round(Math.min(100, Math.max(0, Number(value) || 0)));
  volumeState.volume = volume;
  if (volume > 0) volumeState.muted = false;
  volumeState.holdUntil = performance.now() + 700;
  if (bridge) {
    bridge.send({type: 'set-volume', payload: {volume}});
  } else {
    const media = currentVideo();
    if (media) media.volume = volume / 100;
  }
  syncVolumeControls();
}
function toggleMute() {
  volumeState.muted = !getVolume().muted;
  if (volumeState.volume === null) volumeState.volume = getVolume().volume;
  volumeState.holdUntil = performance.now() + 700;
  if (bridge) {
    bridge.send({type: 'toggle-mute'});
  } else {
    const media = currentVideo();
    if (media) media.muted = !media.muted;
  }
  syncVolumeControls();
}
function likeRenderer() {
  return playerBar()?.querySelector('ytmusic-like-button-renderer, segmented-like-dislike-button-view-model') || null;
}
function likeButton() {
  const renderer = likeRenderer();
  return (
    renderer?.querySelector(
      '#button-shape-like button, #button-shape-like, .like button, tp-yt-paper-icon-button.like, .like, like-button-view-model button'
    ) || null
  );
}
function isLiked() {
  const renderer = likeRenderer();
  if (renderer?.getAttribute('like-status')) return renderer.getAttribute('like-status') === 'LIKE';
  const button = likeButton();
  return (button?.querySelector?.('button') || button)?.getAttribute?.('aria-pressed') === 'true';
}
function toggleLike() {
  return press(likeButton());
}
// Play / pause goes through the player itself (the bridge), like the Space key; without a recent
// player sample, the <video>. Previous / next / shuffle / repeat press YouTube Music's buttons.
const transport = {
  play: () => {
    // By hand: it shows at once (songPlaying).
    betweenAt = skipAt = -Infinity;
    if (bridge && lastSnapshot.videoId && performance.now() - lastSnapshot.at < 1500) {
      bridge.send({type: 'toggle-playback', payload: {videoId: lastSnapshot.videoId}});
      return;
    }
    const media = currentVideo();
    if (media) {
      if (media.paused) media.play();
      else media.pause();
    } else press(barButton('play'));
  },
  // (skip-back.js: 前へ soon after 次へ goes on from where that song was.)
  prev: () => {
    skipAt = performance.now();
    globalThis.ytmlsSkipBack?.();
    return pressChanging(barButton('prev'), trackState);
  },
  next: () => {
    skipAt = performance.now();
    globalThis.ytmlsNoteSkip?.();
    return pressChanging(barButton('next'), trackState);
  },
  // YouTube Music's shuffle is on/off (press again to stop). Its button may not say which, so
  // what changes on it between the two is learned from our own presses (see shuffleOn).
  shuffle: () => {
    const el = barButton('shuffle');
    if (!el) return;
    const before = shuffleSignature();
    const wasOn = shuffleOn();
    pressChanging(el, stateOf);
    shuffleLearned.local = !wasOn;
    syncShuffleRepeat();
    setTimeout(() => {
      const after = shuffleSignature();
      if (after && after !== before) {
        shuffleLearned.on = wasOn ? before : after;
        shuffleLearned.off = wasOn ? after : before;
      }
      syncShuffleRepeat();
    }, 700);
  },
  repeat: () => {
    pressChanging(barButton('repeat'), stateOf);
    setTimeout(syncShuffleRepeat, 150);
    setTimeout(syncShuffleRepeat, 500);
    setTimeout(syncShuffleRepeat, 1000);
  }
};

// A volume control: speaker button (mute) and a slider. Any number can be made; all stay in step.
const volumeControls = new Set();
// A small label under a control (the volume while it changes, the time under the pointer on the
// progress bar). One for the page, fixed over everything: the toolbar's capsules clip what sticks
// out of them, and the fullscreen lyrics cover the page.
let tipEl = null;
let tipTimer = 0;
let tipOwner = null;
// lyric: shown after the time (the progress bar's tip). beside: the tip starts just right of
// x instead of being centred on it, so the pointer does not cover it (left of x only when there is
// no room on the right).
function showTip(text, x, y, hideAfter = 0, owner = null, {lyric = '', beside = false, note = false} = {}) {
  tipOwner = owner;
  if (!tipEl || !tipEl.isConnected) {
    tipEl = document.createElement('div');
    tipEl.className = 'ytmls-am-tip';
    tipEl.setAttribute('aria-hidden', 'true');
    tipEl.innerHTML = '<span class="ytmls-am-tip-time"></span><span class="ytmls-am-tip-lyric"></span>';
    document.body.append(tipEl);
  }
  const [timeEl, lyricEl] = tipEl.children;
  if (timeEl.textContent !== text) timeEl.textContent = text;
  if (lyricEl.textContent !== lyric) lyricEl.textContent = lyric;
  lyricEl.hidden = !lyric;
  tipEl.classList.toggle('has-lyric', Boolean(lyric));
  tipEl.classList.toggle('is-beside', Boolean(beside));
  tipEl.classList.toggle('is-note', note);
  // Centred on the point, kept inside the window by its own width (a longer tip, such as the volume
  // with what 曲ごとの音量をそろえる does, ran off the right edge by the volume slider).
  const half = (tipEl.offsetWidth || 48) / 2;
  let leftPx = Math.min(innerWidth - 8 - half, Math.max(8 + half, x));
  if (beside === 'left') leftPx = Math.max(8, x - 14 - tipEl.offsetWidth);
  else if (beside) {
    const gap = 32;
    const width = tipEl.offsetWidth; // clear of the pointer (a hand reaches ~20-30 px right of its point)
    leftPx = x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - gap - width);
  }
  const left = `${Math.round(leftPx)}px`;
  const top = `${Math.round(y)}px`;
  if (tipEl.style.left !== left) tipEl.style.left = left;
  if (tipEl.style.top !== top) tipEl.style.top = top;
  if (!tipEl.classList.contains('is-on')) tipEl.classList.add('is-on');
  clearTimeout(tipTimer);
  if (hideAfter) tipTimer = setTimeout(hideTip, hideAfter);
}
function hideTip() {
  clearTimeout(tipTimer);
  tipEl?.classList.remove('is-on');
}
// A bar that went to another place while held (the page closed, or took another form): the pointer is
// now over some other point of it, and the volume jumped to 0 or 100.
function barPlace(el) {
  const {left, top, width} = el.getBoundingClientRect();
  return {left, top, width};
}
function barMoved(el, held) {
  const now = barPlace(el);
  return ['left', 'top', 'width'].some(side => Math.abs(now[side] - held[side]) > 2);
}
function createVolumeControl(className = '') {
  const wrap = document.createElement('div');
  wrap.className = `ytmls-am-volume ${className}`.trim();
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'ytmls-am-btn ytmls-am-volume-icon';
  mute.addEventListener('click', toggleMute);
  const slider = document.createElement('div');
  slider.className = 'ytmls-am-volume-slider';
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-label', '音量');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '100');
  slider.tabIndex = 0;
  slider.innerHTML =
    '<span class="ytmls-am-volume-track"><span class="ytmls-am-volume-fill"></span></span><span class="ytmls-am-volume-knob"></span>';
  let dragging = false;
  let held = null;
  let hovering = false;
  let pointerX = 0;
  // The volume as a number under the knob: while the pointer is over the slider or it is dragged,
  // and for a moment after the wheel or a key changed it. With the pointer there, left of the pointer:
  // an arrow reaches right and down from its point, and hid a number under the knob.
  const tip = (hideAfter = 0) => {
    const rect = slider.getBoundingClientRect();
    if (!rect.width) return;
    const {volume, muted} = getVolume();
    // Under the number, what 曲ごとの音量をそろえる does to this song (content.js), if anything.
    let level = '';
    try {
      level = muted ? '' : String(globalThis.ytmlsSongLevelNote?.() || '');
    } catch (_) {}
    const pointed = hovering || dragging;
    showTip(
      muted ? '消音' : `${volume}%`,
      pointed
        ? Math.min(rect.right, Math.max(rect.left, pointerX))
        : rect.left + rect.width * (muted ? 0 : volume / 100),
      tipAbove(slider) ?? (slider.closest('.ytmls-am-capsule') || slider).getBoundingClientRect().bottom + 6,
      hideAfter,
      slider,
      {lyric: level, beside: pointed && 'left', note: true}
    );
  };
  const fromPointer = event => {
    const rect = slider.getBoundingClientRect();
    pointerX = event.clientX;
    setVolume(((event.clientX - rect.left) / Math.max(1, rect.width)) * 100);
    tip();
  };
  slider.addEventListener('pointerenter', event => {
    hovering = true;
    pointerX = event.clientX;
    tip();
  });
  slider.addEventListener('pointerleave', () => {
    hovering = false;
    if (!dragging) hideTip();
  });
  slider.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    dragging = true;
    held = barPlace(slider);
    slider.setPointerCapture?.(event.pointerId);
    slider.classList.add('is-dragging');
    fromPointer(event);
    event.preventDefault();
  });
  slider.addEventListener('pointermove', event => {
    pointerX = event.clientX;
    if (dragging && barMoved(slider, held)) end();
    else if (dragging) fromPointer(event);
    else if (hovering) tip();
  });
  const end = () => {
    dragging = false;
    slider.classList.remove('is-dragging');
    if (!hovering) tip(700);
  };
  slider.addEventListener('pointerup', end);
  slider.addEventListener('pointercancel', end);
  slider.addEventListener('keydown', event => {
    const step = {ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5}[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    setVolume(getVolume().volume + step);
    tip(900);
  });
  // Over the speaker too. Turned down while muted: muted it stays.
  wrap.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      if (!event.deltaY) return;
      const {volume, muted} = getVolume();
      if (event.deltaY < 0 || !muted) setVolume(volume + (event.deltaY < 0 ? 4 : -4));
      tip(hovering ? 0 : 900);
    },
    {passive: false}
  );
  slider.addEventListener('blur', () => {
    if (!hovering && !dragging) hideTip();
  });
  wrap.append(mute, slider);
  volumeControls.add({wrap, mute, slider});
  syncVolumeControls();
  return wrap;
}
function syncVolumeControls() {
  const {volume, muted} = getVolume();
  const shown = muted ? 0 : volume;
  for (const control of volumeControls) {
    if (!control.wrap.isConnected && control.wrap.dataset.mounted) {
      volumeControls.delete(control);
      continue;
    }
    // Each write only when the value changed (this runs with every toolbar refresh).
    if (control.wrap.isConnected && control.wrap.dataset.mounted !== '1') control.wrap.dataset.mounted = '1';
    if (control.slider.style.getPropertyValue('--level') !== String(shown / 100)) {
      control.slider.style.setProperty('--level', String(shown / 100));
    }
    if (control.slider.getAttribute('aria-valuenow') !== String(shown)) {
      control.slider.setAttribute('aria-valuenow', String(shown));
    }
    const valueText = muted ? '消音' : `${volume}%`;
    if (control.slider.getAttribute('aria-valuetext') !== valueText) {
      control.slider.setAttribute('aria-valuetext', valueText);
    }
    const label = muted ? '消音を解除' : '消音';
    if (control.mute.getAttribute('aria-label') !== label) {
      control.mute.setAttribute('aria-label', label);
    }
    // One icon, its waves shown by the level (0 to 3), and a slash when muted.
    if (control.mute.dataset.icon !== 'waves') {
      control.mute.dataset.icon = 'waves';
      control.mute.innerHTML = ICONS.speakerWaves;
    }
    const level = String(muted || volume === 0 ? 0 : volume < 34 ? 1 : volume < 67 ? 2 : 3);
    if (control.mute.dataset.level !== level) control.mute.dataset.level = level;
    if (control.mute.dataset.muted !== String(muted)) control.mute.dataset.muted = String(muted);
  }
}

globalThis.ytmlsAppleControls = Object.freeze({
  transport,
  // Shuffle and repeat as YouTube Music has them now (the fullscreen lyrics show them too).
  repeatMode: () => repeatMode(),
  shuffleOn: () => shuffleOn(),
  hasShuffle: () => Boolean(barButton('shuffle')),
  hasRepeat: () => Boolean(barButton('repeat')),
  // お気に入り, as the star of the toolbar (the fullscreen lyrics have one too).
  hasLike: () => Boolean(likeButton()),
  isLiked,
  toggleLike,
  createVolumeControl,
  icons: ICONS,
  songPlaying,
  betweenSongs,
  bindHoldScan: (button, direction) => bindHoldScan(button, direction),
  swapIcon: (button, name, from) => swapIcon(button, ICONS[name], from)
});
