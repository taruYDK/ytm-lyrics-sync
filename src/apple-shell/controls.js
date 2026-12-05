  // ---------- shared controls (also used by the Now Playing screen in content.js) ----------
  const bridge = globalThis.ytmlsBridge;
  const volumeState = {volume: null, muted: false, holdUntil: 0};
  const lastSnapshot = {videoId: '', at: 0, time: NaN, duration: NaN, state: NaN, rate: 1};
  // When the song last changed (not the first song seen: that one may be resumed part way), and the
  // previous song's length (see playbackPosition).
  let songChange = {at: 0, prevDuration: NaN, prevTime: NaN, prevAt: 0, prevRate: 1, prevPlaying: false}, lastSongId = '';
  bridge?.listen?.(message => {
    if (message?.type !== 'snapshot') return;
    const payload = message.payload || {};
    const id = String(payload.videoId || '');
    if (id && lastSongId && id !== lastSongId) {
      songChange = {at: performance.now(), prevDuration: lastSnapshot.duration, prevTime: lastSnapshot.time,
        prevAt: lastSnapshot.at, prevRate: lastSnapshot.rate, prevPlaying: lastSnapshot.state === 1};
    }
    if (id) lastSongId = id;
    lastSnapshot.videoId = id;
    lastSnapshot.at = performance.now();
    lastSnapshot.time = Number(payload.currentTime);
    lastSnapshot.duration = Number(payload.duration);
    lastSnapshot.state = Number(payload.playerState);
    lastSnapshot.rate = Number(payload.playbackRate) > 0 ? Number(payload.playbackRate) : 1;
    restoreVolumeOnce(payload);
    if (performance.now() < volumeState.holdUntil) return;
    if (Number.isFinite(payload.volume)) volumeState.volume = payload.volume;
    if (typeof payload.muted === 'boolean') volumeState.muted = payload.muted;
    noteVolumeForSaving();
  });

  // ---------- The volume kept by the extension itself ----------
  // YouTube Music does not reliably start at the volume set last (player.setVolume is not saved, and
  // its own saved copy is not always what it reads at start). So the extension keeps the volume in
  // chrome.storage.local and puts it back once, on the first snapshot after the page opens. Saved from
  // the snapshots, so a change from any slider (this one or YouTube Music's) counts; written 500ms
  // after the last change, so a drag writes once and the short dip of a fade-out pause (put back
  // before the timer runs) is never saved.
  const VOLUME_KEY = 'ytmlsVolumeV1';
  let volumeRestoreDone = false, volumeRestoreReady = false, volumeTouchedByUser = false;
  let volumeSaveTimer = 0, volumeLastSaved = '';
  // For a few seconds after putting the volume back, YouTube Music may still apply its own starting
  // volume: then the saved one is put back again (at most twice a second) instead of being replaced.
  let volumeRestored = null, volumeGuardUntil = 0, volumeGuardSentAt = 0;
  function restoreVolumeOnce(payload) {
    if (volumeRestoreDone || !Number.isFinite(payload.volume)) return;
    volumeRestoreDone = true;
    const ready = () => { volumeRestoreReady = true; noteVolumeForSaving(); };
    try {
      chrome.storage.local.get({[VOLUME_KEY]: null}, data => {
        try {
          if (chrome.runtime.lastError) return;
          const saved = data?.[VOLUME_KEY];
          if (!saved || !Number.isFinite(saved.volume)) return;
          volumeLastSaved = `${saved.volume}|${!!saved.muted}`;
          // Someone already moved the volume before the saved one arrived: theirs wins.
          if (volumeTouchedByUser || !bridge) return;
          const volume = Math.round(Math.min(100, Math.max(0, saved.volume)));
          volumeRestored = {volume, muted: typeof saved.muted === 'boolean' ? saved.muted : null};
          volumeGuardUntil = performance.now() + 5000;
          if (volume !== payload.volume) {
            volumeState.volume = volume;
            volumeState.holdUntil = performance.now() + 700;
            bridge.send({type: 'set-volume', payload: {volume}});
          }
          if (typeof saved.muted === 'boolean' && typeof payload.muted === 'boolean' && saved.muted !== payload.muted) {
            volumeState.muted = saved.muted;
            volumeState.holdUntil = performance.now() + 700;
            bridge.send({type: 'toggle-mute'});
          }
          syncVolumeControls();
        } finally { ready(); }
      });
    } catch (_) { ready(); }
  }
  function noteVolumeForSaving() {
    // Not before the saved volume was put back: the page's starting volume would overwrite it.
    if (!volumeRestoreReady || volumeState.volume === null) return;
    if (volumeRestored && !volumeTouchedByUser && performance.now() < volumeGuardUntil && bridge &&
        (volumeState.volume !== volumeRestored.volume || (volumeRestored.muted !== null && volumeState.muted !== volumeRestored.muted))) {
      if (performance.now() - volumeGuardSentAt > 500) {
        volumeGuardSentAt = performance.now();
        if (volumeState.volume !== volumeRestored.volume) bridge.send({type: 'set-volume', payload: {volume: volumeRestored.volume}});
        if (volumeRestored.muted !== null && volumeState.muted !== volumeRestored.muted) bridge.send({type: 'toggle-mute'});
      }
      return;
    }
    if (`${volumeState.volume}|${volumeState.muted}` === volumeLastSaved) { clearTimeout(volumeSaveTimer); return; }
    clearTimeout(volumeSaveTimer);
    volumeSaveTimer = setTimeout(() => {
      const {volume, muted} = getVolume();
      if (!Number.isFinite(volume)) return;
      const mark = `${volume}|${muted}`;
      if (mark === volumeLastSaved) return;
      volumeLastSaved = mark;
      try { chrome.storage.local.set({[VOLUME_KEY]: {volume, muted}}); } catch (_) {}
    }, 500);
  }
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
    volumeTouchedByUser = true;
    if (bridge) bridge.send({type: 'set-volume', payload: {volume}});
    else { const media = currentVideo(); if (media) media.volume = volume / 100; }
    syncVolumeControls();
  }
  function toggleMute() {
    volumeState.muted = !getVolume().muted;
    if (volumeState.volume === null) volumeState.volume = getVolume().volume;
    volumeState.holdUntil = performance.now() + 700;
    volumeTouchedByUser = true;
    if (bridge) bridge.send({type: 'toggle-mute'});
    else { const media = currentVideo(); if (media) media.muted = !media.muted; }
    syncVolumeControls();
  }
  function likeRenderer() {
    return playerBar()?.querySelector('ytmusic-like-button-renderer') || null;
  }
  function likeButton() {
    const renderer = likeRenderer();
    return renderer?.querySelector('#button-shape-like button, #button-shape-like, .like button, tp-yt-paper-icon-button.like, .like') || null;
  }
  function isLiked() {
    const renderer = likeRenderer();
    if (renderer?.getAttribute('like-status')) return renderer.getAttribute('like-status') === 'LIKE';
    const button = likeButton();
    return (button?.querySelector?.('button') || button)?.getAttribute?.('aria-pressed') === 'true';
  }
  function toggleLike() { return press(likeButton()); }
  // Play / pause goes through the player itself (the bridge), like the Space key; without a recent
  // player sample, the <video>. Previous / next / shuffle / repeat press YouTube Music's buttons.
  const transport = {
    play: () => {
      if (bridge && lastSnapshot.videoId && performance.now() - lastSnapshot.at < 1500) {
        bridge.send({type: 'toggle-playback', payload: {videoId: lastSnapshot.videoId}});
        return;
      }
      const media = currentVideo();
      if (media) media.paused ? media.play() : media.pause();
      else press(barButton('#play-pause-button'));
    },
    prev: () => pressChanging(barButton('.previous-button'), trackState),
    next: () => pressChanging(barButton('.next-button'), trackState),
    // YouTube Music's shuffle is on/off (press again to stop). Its button may not say which, so
    // what changes on it between the two is learned from our own presses (see shuffleOn).
    shuffle: () => {
      const el = barButton('.shuffle');
      if (!el) return;
      const before = shuffleSignature(), wasOn = shuffleOn();
      pressChanging(el, stateOf);
      shuffleLearned.local = !wasOn;
      flashButton(ui.shuffle);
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
      pressChanging(barButton('.repeat'), stateOf);
      flashButton(ui.repeat);
      setTimeout(syncShuffleRepeat, 150); setTimeout(syncShuffleRepeat, 500); setTimeout(syncShuffleRepeat, 1000);
    },
  };

  // A volume control: speaker button (mute) and a slider. Any number can be made; all stay in step.
  const volumeControls = new Set();
  // A small label under a control (the volume while it changes, the time under the pointer on the
  // progress bar). One for the page, fixed over everything: the toolbar's capsules clip what sticks
  // out of them, and the fullscreen lyrics cover the page.
  let tipEl = null, tipTimer = 0, tipOwner = null;
  // beside: put it to the right of the pointer (x), clear of the arrow, instead of centred on x;
  // to the pointer's left when there is no room on the right.
  function showTip(text, x, y, hideAfter = 0, owner = null, beside = false) {
    tipOwner = owner;
    if (!tipEl || !tipEl.isConnected) {
      tipEl = document.createElement('div');
      tipEl.className = 'ytmls-am-tip';
      tipEl.setAttribute('aria-hidden', 'true');
      document.body.append(tipEl);
    }
    if (tipEl.textContent !== text) tipEl.textContent = text;
    tipEl.classList.toggle('is-beside', beside);
    let leftX = Math.min(innerWidth - 24, Math.max(24, x));
    if (beside) {
      const width = tipEl.offsetWidth;
      // Clear of the arrow even when the system enlarges the pointer (Windows display scaling).
      const gap = 30;
      leftX = x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - 12 - width);
    }
    const left = `${Math.round(leftX)}px`, top = `${Math.round(y)}px`;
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
  function volumeIcon(volume, muted) {
    return muted || volume === 0 ? ICONS.speakerMuted : volume < 50 ? ICONS.speakerLow : ICONS.speaker;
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
    slider.innerHTML = '<span class="ytmls-am-volume-track"><span class="ytmls-am-volume-fill"></span></span><span class="ytmls-am-volume-knob"></span>';
    let dragging = false, hovering = false;
    // The volume as a number under the knob: while the pointer is over the slider or it is dragged,
    // and for a moment after the wheel or a key changed it.
    const tip = (hideAfter = 0) => {
      const rect = slider.getBoundingClientRect();
      if (!rect.width) return;
      const {volume, muted} = getVolume();
      showTip(muted ? '消音' : `${volume}%`, rect.left + rect.width * (muted ? 0 : volume / 100), rect.bottom + 6, hideAfter, slider);
    };
    const fromPointer = event => {
      const rect = slider.getBoundingClientRect();
      setVolume(((event.clientX - rect.left) / Math.max(1, rect.width)) * 100);
      tip();
    };
    slider.addEventListener('pointerenter', () => { hovering = true; tip(); });
    slider.addEventListener('pointerleave', () => { hovering = false; if (!dragging) hideTip(); });
    slider.addEventListener('pointerdown', event => {
      dragging = true; slider.setPointerCapture?.(event.pointerId); slider.classList.add('is-dragging'); fromPointer(event); event.preventDefault();
    });
    slider.addEventListener('pointermove', event => { if (dragging) fromPointer(event); });
    const end = () => { dragging = false; slider.classList.remove('is-dragging'); if (!hovering) tip(700); };
    slider.addEventListener('pointerup', end);
    slider.addEventListener('pointercancel', end);
    slider.addEventListener('keydown', event => {
      const step = {ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5}[event.key];
      if (step === undefined) return;
      event.preventDefault(); event.stopPropagation();
      setVolume(getVolume().volume + step);
      tip(900);
    });
    slider.addEventListener('wheel', event => { event.preventDefault(); setVolume(getVolume().volume + (event.deltaY < 0 ? 4 : -4)); tip(hovering ? 0 : 900); }, {passive: false});
    slider.addEventListener('blur', () => { if (!hovering && !dragging) hideTip(); });
    wrap.append(mute, slider);
    volumeControls.add({wrap, mute, slider});
    syncVolumeControls();
    return wrap;
  }
  function syncVolumeControls() {
    const {volume, muted} = getVolume();
    const shown = muted ? 0 : volume;
    for (const control of volumeControls) {
      if (!control.wrap.isConnected && control.wrap.dataset.mounted) { volumeControls.delete(control); continue; }
      // Each write only when the value changed (this runs with every toolbar refresh).
      if (control.wrap.isConnected && control.wrap.dataset.mounted !== '1') control.wrap.dataset.mounted = '1';
      if (control.slider.style.getPropertyValue('--level') !== String(shown / 100)) control.slider.style.setProperty('--level', String(shown / 100));
      if (control.slider.getAttribute('aria-valuenow') !== String(shown)) control.slider.setAttribute('aria-valuenow', String(shown));
      const valueText = muted ? '消音' : `${volume}%`;
      if (control.slider.getAttribute('aria-valuetext') !== valueText) control.slider.setAttribute('aria-valuetext', valueText);
      const label = muted ? '消音を解除' : '消音';
      if (control.mute.getAttribute('aria-label') !== label) { control.mute.setAttribute('aria-label', label); }
      const icon = volumeIcon(volume, muted);
      if (control.mute.dataset.icon !== icon) { control.mute.dataset.icon = icon; control.mute.innerHTML = icon; }
    }
  }

  globalThis.ytmlsAppleControls = Object.freeze({
    transport, getVolume, setVolume, toggleMute, isLiked, toggleLike,
    hasLike: () => Boolean(likeButton()),
    // Shuffle and repeat as YouTube Music has them now (the fullscreen lyrics show them too).
    repeatMode: () => repeatMode(), shuffleOn: () => shuffleOn(),
    hasShuffle: () => Boolean(barButton('.shuffle')), hasRepeat: () => Boolean(barButton('.repeat')),
    createVolumeControl, syncVolumeControls,
    // The small label under a control (the fullscreen lyrics' progress bar uses it too).
    showTip: (text, x, y, hideAfter = 0, owner = null) => showTip(text, x, y, hideAfter, owner), hideTip: () => hideTip(),
    timeWithLyrics: seconds => timeWithLyrics(seconds),
    icons: ICONS,
  });

