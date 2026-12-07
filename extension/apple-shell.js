// Mac Music-style screen over YouTube Music.
// YouTube Music's own top bar, side menu and player bar stay where they are (hidden),
// so the page keeps its layout. Our own sidebar and toolbar are laid over exactly
// the space they take up, measured from the page. Buttons press YouTube Music's
// own hidden buttons, so playback keeps working the way YouTube Music expects.
(() => {
  'use strict';
  const root = document.documentElement;
  const defaults = {appleShellEnabled: true, appleAmbientEnabled: true, appleSideAutohide: true, appleAlbumButtons: true};
  let wanted = true;
  // Parts of the screen that can be switched off in the settings.
  const options = {ambient: true, autohide: true, album: true};
  function readOptions(stored) {
    if ('appleAmbientEnabled' in stored) options.ambient = stored.appleAmbientEnabled !== false;
    if ('appleSideAutohide' in stored) options.autohide = stored.appleSideAutohide !== false;
    if ('appleAlbumButtons' in stored) options.album = stored.appleAlbumButtons !== false;
  }
  let settingsLoaded = false; // stay off until the saved switch is known (no flash when it is off)
  let extensionEnabled = true;
  let shell = null;
  const ui = {};
  let guideSignature = '';
  let lastLayout = '';
  let progressFrame = 0;
  let toolbarError = '';
  let seeking = false;
  let video = null;

  const svg = (body, filled = false) => `<svg viewBox="0 0 24 24" aria-hidden="true" ${filled ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;
  const ICONS = {
    home: svg('<path d="M4 11 12 4.5 20 11v8a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>'),
    explore: svg('<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>'),
    library: svg('<path d="M5 4.5v15M9 4.5v15M13 5l4.5 14.5"/>'),
    samples: svg('<rect x="5.5" y="3.5" width="13" height="17" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>'),
    upgrade: svg('<path d="M12 3.5 14.4 9l5.6.5-4.3 3.7 1.3 5.6L12 15.9l-5 2.9 1.3-5.6L4 9.5 9.6 9z"/>'),
    liked: svg('<path d="M12 19.5s-7.5-4.4-7.5-9.7A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.2c0 5.3-7.5 9.7-7.5 9.7z"/>'),
    playlist: svg('<path d="M4.5 6.5h11M4.5 11h11M4.5 15.5h6"/><circle cx="16.5" cy="17" r="2"/><path d="M18.5 17V9.5l2-.8"/>'),
    item: svg('<circle cx="12" cy="12" r="3"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/>'),
    sidebar: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/><path d="M5.8 8.5h1.6M5.8 11h1.6"/>'),
    menu: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
    play: svg('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>', true),
    pause: svg('<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>', true),
    prev: svg('<path d="M11.5 6.3v11.4a.6.6 0 0 1-1 .5L3.8 12.5a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5zm9 0v11.4a.6.6 0 0 1-1 .5l-6.7-5.7a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5z"/>', true),
    next: svg('<path d="M12.5 6.3v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1l-6.7-5.7a.6.6 0 0 0-1 .5zm-9 0v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1L4.5 5.8a.6.6 0 0 0-1 .5z"/>', true),
    shuffle: svg('<path d="M3.5 7h3.2c2 0 3.2 1 4.3 2.6l2 3c1 1.5 2.2 2.4 4.2 2.4h3.3M3.5 17h3.2c1.4 0 2.4-.5 3.3-1.4M14 8.4c.9-.9 1.9-1.4 3.2-1.4h3.3M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>'),
    repeat: svg('<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/>'),
    // Repeat one: the same arrows with a small 1 in the middle, like Apple Music.
    repeatOne: svg('<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/><path d="M10.9 10.5 12.5 9.3V14.7" stroke-width="1.8"/>'),
    lyrics: svg('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8.5 10h1M8.5 12.8h1M12 10h3.5M12 12.8h3.5"/>'),
    queue: svg('<path d="M4.5 6.5h15M4.5 11h15M4.5 15.5h8"/><path d="m15.5 14 4 2.5-4 2.5z"/>'),
    note: svg('<path d="M9 18V6.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
    star: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>'),
    starFilled: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>', true),
    speaker: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
    speakerLow: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>'),
    speakerMuted: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m15.5 9.5 5 5M20.5 9.5l-5 5"/>'),
    miniplayer: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><rect x="11.5" y="11.5" width="7" height="5.5" rx="1.2" fill="currentColor" stroke="none"/>'),
    account: svg('<circle cx="12" cy="9" r="3.5"/><path d="M5.5 19.5c1.2-3 3.7-4.5 6.5-4.5s5.3 1.5 6.5 4.5"/>'),
  };

  function iconFor(title, sectionIndex) {
    const t = String(title || '');
    if (/ホーム|^home$/i.test(t)) return 'home';
    if (/探索|explore/i.test(t)) return 'explore';
    if (/ライブラリ|library/i.test(t)) return 'library';
    if (/サンプル|samples/i.test(t)) return 'samples';
    if (/アップグレード|upgrade|premium/i.test(t)) return 'upgrade';
    if (/高評価|liked/i.test(t)) return 'liked';
    return sectionIndex > 0 ? 'playlist' : 'item';
  }

  // YouTube Music's own parts (one of each, for the life of the page), found once and kept while they
  // are on the page: the player bar, for one, comes after the page's content, and every look for it
  // walked past each row of a long playlist first.
  const found = new Map();
  const q = selector => {
    const kept = found.get(selector);
    if (kept?.isConnected) return kept;
    const el = document.querySelector(selector);
    if (el) found.set(selector, el); else found.delete(selector);
    return el;
  };
  const playerBar = () => q('ytmusic-player-bar');
  const layoutEl = () => q('ytmusic-app-layout');
  function barButton(selector) {
    const bar = playerBar();
    return bar ? bar.querySelector(selector) : null;
  }
  // Press one of YouTube Music's (hidden) buttons. If `changed` is given and nothing changed shortly
  // after the click, the button's own "tap" event is sent as well (its Polymer buttons listen for it).
  function press(el, changed) {
    if (!el) return false;
    const target = el.querySelector?.('button') || el;
    target.click();
    if (changed) {
      setTimeout(() => {
        if (changed()) return;
        try { el.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {}
      }, 600);
    }
    return true;
  }
  // ---------- shuffle / repeat state shown on our buttons ----------
  function nativeLabel(el) {
    return el ? (el.getAttribute('title') || el.getAttribute('aria-label') || el.querySelector?.('button')?.getAttribute('aria-label') || '') : '';
  }
  // Repeat: off / all / one, from the player bar's mode attribute or the button's label
  // (YouTube Music labels it with the current mode, e.g. リピートオフ / すべてリピート / 1 曲リピート).
  function repeatMode() {
    const bar = playerBar();
    const attr = (bar?.getAttribute('repeat-mode') || bar?.getAttribute('repeat-mode_') || '').toUpperCase();
    if (attr === 'NONE' || attr === 'OFF') return 'off';
    if (attr === 'ALL') return 'all';
    if (attr === 'ONE') return 'one';
    const label = nativeLabel(barButton('.repeat'));
    if (!label) return 'off';
    if (/1|one|１/i.test(label)) return 'one';
    if (/オフ|off|なし|無効/i.test(label)) return 'off';
    return 'all';
  }
  // Shuffle: on/off only if YouTube Music shows a pressed state; otherwise it is a one-time action.
  function shuffleState() {
    const el = barButton('.shuffle');
    const pressed = el?.getAttribute('aria-pressed') ?? el?.querySelector?.('button')?.getAttribute('aria-pressed');
    if (pressed === 'true' || pressed === 'false') return {toggle: true, on: pressed === 'true'};
    if (el?.classList.contains('active') || el?.hasAttribute('active')) return {toggle: true, on: true};
    return {toggle: false, on: false};
  }
  // How the shuffle button looks: its labels, pressed marks, classes and icon shape.
  function shuffleSignature() {
    const el = barButton('.shuffle');
    if (!el) return '';
    const inner = el.querySelector('button');
    const icon = el.querySelector('path');
    return [el.getAttribute('title'), el.getAttribute('aria-label'), el.getAttribute('aria-pressed'), el.getAttribute('class'),
      inner?.getAttribute('title'), inner?.getAttribute('aria-label'), inner?.getAttribute('aria-pressed'), icon?.getAttribute('d')].join('|');
  }
  // on / off looks, once seen; until then (or if the button looks the same either way), our own count.
  const shuffleLearned = {on: '', off: '', local: false};
  function shuffleOn() {
    const state = shuffleState();
    if (state.toggle) return state.on;
    const signature = shuffleSignature();
    if (shuffleLearned.on && signature === shuffleLearned.on) return true;
    if (shuffleLearned.off && signature === shuffleLearned.off) return false;
    return shuffleLearned.local;
  }
  function syncShuffleRepeat() {
    if (!ui.repeat) return;
    const mode = repeatMode();
    if (ui.repeat.dataset.mode !== mode) {
      ui.repeat.dataset.mode = mode;
      ui.repeat.innerHTML = mode === 'one' ? ICONS.repeatOne : ICONS.repeat;
      ui.repeat.classList.toggle('is-active', mode !== 'off');
      ui.repeat.setAttribute('aria-pressed', String(mode !== 'off'));
    }
    const repeatLabel = {off: 'リピート：オフ', all: 'リピート：すべて', one: 'リピート：1曲'}[mode];
    if (ui.repeat.getAttribute('aria-label') !== repeatLabel) { ui.repeat.setAttribute('aria-label', repeatLabel); }
    const shuffleIsOn = shuffleOn();
    ui.shuffle.classList.toggle('is-active', shuffleIsOn);
    if (ui.shuffle.getAttribute('aria-pressed') !== String(shuffleIsOn)) ui.shuffle.setAttribute('aria-pressed', String(shuffleIsOn));
    const shuffleLabel = `シャッフル：${shuffleIsOn ? 'オン' : 'オフ'}`;
    if (ui.shuffle.getAttribute('aria-label') !== shuffleLabel) { ui.shuffle.setAttribute('aria-label', shuffleLabel); }
  }
  function flashButton(el) {
    if (!el) return;
    el.classList.remove('is-flash');
    void el.offsetWidth;
    el.classList.add('is-flash');
    setTimeout(() => el.classList.remove('is-flash'), 650);
  }

  // What a press of a button should change: used to tell whether the click was taken.
  function stateOf(el) {
    return el ? [el.getAttribute('title'), el.getAttribute('aria-label'), el.getAttribute('aria-pressed'), el.className,
      el.querySelector?.('button')?.getAttribute('aria-pressed'), el.querySelector?.('button')?.getAttribute('aria-label')].join('|') : '';
  }
  function trackState() {
    const media = currentVideo();
    return [lastSnapshot.videoId, playerBar()?.querySelector('.title')?.textContent || '', media ? media.currentTime < 2 : ''].join('|');
  }
  function pressChanging(el, read) {
    const before = read(el);
    return press(el, () => read(el) !== before);
  }
  // Where the song is: from the player (the bridge's snapshot, sent about 30 times a second), else
  // from the media element. YouTube Music can play the next song on in the same media element, whose
  // clock then counts the songs before it too (a new song showed its bar almost full); the player
  // counts each song from its start.
  // Just after the song changes, the player can still give the previous song's position (and for a
  // moment its length): for the first seconds, a position that is the previous song's clock running
  // on (and further on than the new song can have got to) is not taken, and a length still the
  // previous song's is checked against the time YouTube Music shows in its own player bar. Any other
  // position is the new song's own and is shown at once: a song that starts part way (resumed), or
  // one noticed late (the tab was in the background, where the snapshots slow down) showed 0:00 for
  // the first seconds and then jumped on to where it really was.
  const SONG_START_SECONDS = 3;
  function ytmTimes() {
    const text = playerBar()?.querySelector('.time-info')?.textContent || '';
    const parts = text.split('/').map(part => part.trim().split(':').map(Number));
    if (parts.length !== 2 || parts.some(p => !p.length || p.some(n => !Number.isFinite(n)))) return null;
    const seconds = p => p.reduce((sum, n) => sum * 60 + n, 0);
    return {time: seconds(parts[0]), duration: seconds(parts[1])};
  }
  function playbackPosition() {
    const now = performance.now();
    const age = now - lastSnapshot.at;
    if (age < 1000 && Number.isFinite(lastSnapshot.time) && Number.isFinite(lastSnapshot.duration) && lastSnapshot.duration > 0) {
      const ahead = lastSnapshot.state === 1 ? Math.min(age, 250) / 1000 * lastSnapshot.rate : 0;
      let time = lastSnapshot.time + ahead, duration = lastSnapshot.duration;
      const since = (now - songChange.at) / 1000;
      if (songChange.at && since < SONG_START_SECONDS) {
        const shown = ytmTimes();
        if (Number.isFinite(songChange.prevDuration) && Math.abs(duration - songChange.prevDuration) < .5 && shown && shown.duration > 0 && Math.abs(shown.duration - duration) > 1.5) duration = shown.duration;
        // Where the previous song was last seen, or where it would be now had its clock gone on (the
        // player may give it stopped or still running).
        const oldClock = songChange.prevTime + (songChange.prevPlaying ? (lastSnapshot.at - songChange.prevAt) / 1000 * songChange.prevRate : 0);
        const stale = Number.isFinite(songChange.prevTime) &&
          (Math.abs(lastSnapshot.time - songChange.prevTime) < 1.5 || Math.abs(lastSnapshot.time - oldClock) < 1.5);
        if (stale && time > since + 1.5) time = shown && shown.time <= since + 1.5 ? shown.time : 0;
      }
      return {time: Math.min(duration, Math.max(0, time)), duration};
    }
    // No word from the player: YouTube Music's own player bar counts each song from its start; the
    // media element can count the songs played before it in the same element too.
    const shown = ytmTimes();
    if (shown && shown.duration > 0) return {time: Math.min(shown.duration, shown.time), duration: shown.duration};
    const media = video;
    return {time: Number(media?.currentTime), duration: Number(media?.duration)};
  }
  // For the diagnostics (Toolbar progress:): what the bar shows and where each clock is.
  globalThis.ytmlsToolbarProgressDebug = () => {
    const pos = playbackPosition();
    const media = video;
    const fmt = n => Number.isFinite(n) ? n.toFixed(1) : String(n);
    const fill = ui.progressFill?.style.transform || '-';
    return `bar=${fill} shown=${ui.elapsed?.textContent || '-'}/${ui.remaining?.textContent || '-'} used=${fmt(pos.time)}/${fmt(pos.duration)} ` +
      `player=${fmt(lastSnapshot.time)}/${fmt(lastSnapshot.duration)} age=${Math.round(performance.now() - lastSnapshot.at)}ms state=${lastSnapshot.state} ` +
      `media=${fmt(Number(media?.currentTime))}/${fmt(Number(media?.duration))} mediaSame=${media === currentVideo()} ` +
      `ytm=${(playerBar()?.querySelector('.time-info')?.textContent || '-').replace(/\s+/g, ' ').trim()} looping=${Boolean(progressFrame)} seeking=${seeking} error=${toolbarError || '-'}`;
  };
  function seekPlayback(time) {
    if (bridge && lastSnapshot.videoId && performance.now() - lastSnapshot.at < 1500) {
      bridge.send({type: 'seek', payload: {videoId: lastSnapshot.videoId, time: Math.max(0, time)}});
      songChange.at = 0; // a place chosen by hand is not the previous song's position
      // The next snapshot brings the new time; until then the bar stays where it was dropped.
      lastSnapshot.time = Math.max(0, time); lastSnapshot.at = performance.now();
    } else if (video) video.currentTime = Math.max(0, time);
  }
  function currentVideo() {
    return q('#movie_player video.html5-main-video') || q('ytmusic-player video') || q('video');
  }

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
    if (bridge) bridge.send({type: 'set-volume', payload: {volume}});
    else { const media = currentVideo(); if (media) media.volume = volume / 100; }
    syncVolumeControls();
  }
  function toggleMute() {
    volumeState.muted = !getVolume().muted;
    if (volumeState.volume === null) volumeState.volume = getVolume().volume;
    volumeState.holdUntil = performance.now() + 700;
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
  // lyric: shown after the time (the progress bar's tip). beside: the tip starts just right of
  // x instead of being centred on it, so the pointer does not cover it (left of x only when there is
  // no room on the right).
  function showTip(text, x, y, hideAfter = 0, owner = null, {lyric = '', beside = false} = {}) {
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
    tipEl.classList.toggle('is-beside', beside);
    let leftPx = Math.min(innerWidth - 24, Math.max(24, x));
    if (beside) {
      const gap = 32, width = tipEl.offsetWidth; // clear of the pointer (a hand reaches ~20-30 px right of its point)
      leftPx = x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - gap - width);
    }
    const left = `${Math.round(leftPx)}px`, top = `${Math.round(y)}px`;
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
    icons: ICONS,
  });

  // ---------- where YouTube Music's chrome sits ----------
  function visibleRect(el) {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right > 0 ? rect : null;
  }
  // Where YouTube Music's bar and side menu are changes only when the window or the side menu
  // changes: measured again then (resize, the menu's attributes, a layout follow), otherwise reused
  // for a few seconds. Measuring every 700ms made the browser lay the (large) page out each time.
  let measured = null, measuredAt = 0, measureObserver = null;
  function invalidateMeasure() { measured = null; }
  addEventListener('resize', invalidateMeasure);
  function measure() {
    const now = performance.now();
    if (measured && now - measuredAt < 5000) return {...measured};
    if (!measureObserver && typeof MutationObserver === 'function' && q('tp-yt-app-drawer#guide')) {
      measureObserver = new MutationObserver(invalidateMeasure);
      for (const el of [q('tp-yt-app-drawer#guide'), layoutEl(), q('ytmusic-app')].filter(Boolean)) {
        measureObserver.observe(el, {attributes: true, attributeFilter: ['opened', 'persistent', 'guide-collapsed', 'mini-guide-visible', 'player-page-open', 'player-fullscreened', 'is-bauhaus-sidenav-enabled']});
      }
    }
    const result = measureNow();
    if (result) { measured = result; measuredAt = now; }
    return result && {...result};
  }
  function measureNow() {
    const navRect = visibleRect(q('ytmusic-nav-bar'));
    if (!navRect || navRect.height < 32 || !playerBar()) return null;
    let side = 0;
    const drawer = q('tp-yt-app-drawer#guide');
    if (drawer?.hasAttribute('opened') && drawer.hasAttribute('persistent')) {
      const rect = visibleRect(drawer.querySelector('#contentContainer') || drawer);
      if (rect && rect.left <= 1) side = Math.max(side, rect.right);
    }
    for (const selector of ['#mini-guide', 'div#mini-col', 'ytmusic-guide-renderer#mini-guide-renderer', 'ytmusic-mini-guide-renderer']) {
      const rect = visibleRect(q(selector));
      if (rect && rect.left <= 1) side = Math.max(side, rect.right);
    }
    return {top: Math.round(navRect.bottom), side: Math.round(Math.min(side, 420))};
  }

  // ---------- side menu ----------
  function guideSections() {
    const renderer = q('ytmusic-guide-renderer#guide-renderer') || q('ytmusic-guide-renderer#mini-guide-renderer') || q('ytmusic-guide-renderer') || q('ytmusic-mini-guide-renderer');
    if (!renderer) return [];
    let sections = [...renderer.querySelectorAll('ytmusic-guide-section-renderer')];
    if (!sections.length) sections = [renderer];
    return sections.map((section, sectionIndex) => [...section.querySelectorAll('ytmusic-guide-entry-renderer, ytmusic-mini-guide-entry-renderer')]
      .map(entry => {
        const titleEl = entry.querySelector('.title-column .title, .title-group, .title');
        const title = (titleEl || entry).textContent.replace(/\s+/g, ' ').trim();
        return {entry, title, active: entry.hasAttribute('active'), icon: iconFor(title, sectionIndex)};
      })
      .filter(item => item.title))
      .filter(items => items.length);
  }

  function renderGuide() {
    if (!ui.nav) return;
    const sections = guideSections();
    const signature = JSON.stringify(sections.map(items => items.map(item => [item.title, item.active])));
    if (signature === guideSignature) return;
    guideSignature = signature;
    ui.nav.replaceChildren();
    sections.forEach((items, index) => {
      const group = document.createElement('div');
      group.className = 'ytmls-am-group';
      if (index > 0) {
        const heading = document.createElement('div');
        heading.className = 'ytmls-am-heading';
        heading.textContent = 'プレイリスト';
        group.append(heading);
      }
      for (const item of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ytmls-am-item';
        button.setAttribute('aria-label', item.title);
        if (item.active) { button.classList.add('is-active'); button.setAttribute('aria-current', 'page'); }
        button.innerHTML = `<span class="ytmls-am-item-icon" data-icon="${item.icon}">${ICONS[item.icon]}</span>`;
        const label = document.createElement('span');
        label.className = 'ytmls-am-item-label';
        label.textContent = item.title;
        button.append(label);
        button.addEventListener('click', () => {
          closeDrawer();
          // Going to a page from the sidebar also leaves the Now Playing page, so the page shows.
          closePlayerPage();
          press(item.entry.querySelector('tp-yt-paper-item') || item.entry);
        });
        group.append(button);
      }
      ui.nav.append(group);
    });
  }

  function runSearch(query) {
    const text = String(query || '').trim();
    if (!text) return;
    const input = q('ytmusic-search-box input#input') || q('ytmusic-search-box input');
    closeDrawer();
    if (!input) { location.assign(`/search?q=${encodeURIComponent(text)}`); return; }
    input.value = text;
    input.dispatchEvent(new Event('input', {bubbles: true, composed: true}));
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, composed: true}));
    // If YouTube Music did not take the search, open the results page directly.
    setTimeout(() => {
      if (!location.pathname.startsWith('/search')) location.assign(`/search?q=${encodeURIComponent(text)}`);
    }, 1500);
  }

  function guideButton() {
    return q('ytmusic-nav-bar #guide-button') || q('ytmusic-nav-bar yt-icon-button.guide-button') || q('#guide-button');
  }
  function closeDrawer() {
    root.classList.remove('ytmls-am-drawer-open');
    ui.searchBox?.classList.remove('is-open');
  }

  // ---------- now playing ----------
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const s = Math.floor(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateProgress() {
    const media = video;
    if (!ui.progressFill || !media) return;
    const {time, duration} = playbackPosition();
    const ratio = Number.isFinite(duration) && duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
    // Written only when it changes: this runs every frame while a song plays, and setting even the
    // same text replaces the text and makes the browser lay the page out again on every frame
    // (a big YouTube Music page made that the main cost of playing).
    const transform = `scaleX(${ratio.toFixed(4)})`;
    if (!seeking && ui.progressFill.style.transform !== transform) ui.progressFill.style.transform = transform;
    const elapsed = formatTime(time);
    if (ui.elapsed.textContent !== elapsed) ui.elapsed.textContent = elapsed;
    const remaining = Number.isFinite(duration) && duration > 0 ? `-${formatTime(duration - time)}` : '';
    if (ui.remaining.textContent !== remaining) ui.remaining.textContent = remaining;
  }

  function progressLoop(...args) {
   const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
   try { return progressLoopMeasured(...args); } finally { if (started) globalThis.ytmlsPerfAdd?.('toolbar progress frames', performance.now() - started); }
  }
  function progressLoopMeasured() {
    progressFrame = 0;
    updateProgress();
    // Five times a second is enough: the bar moves about a pixel a second and the times change once a
    // second. Every frame (60 times a second) was work that happened only while a song played.
    if (video && !video.paused && !document.hidden && root.classList.contains('ytmls-am')) {
      progressFrame = setTimeout(() => requestAnimationFrame(progressLoop), 200);
    }
  }
  function startProgress() {
    if (!progressFrame) progressFrame = requestAnimationFrame(progressLoop);
  }

  function updatePlayState() {
    if (!ui.play) return;
    const playing = Boolean(video && !video.paused);
    // Only when it changes: refresh() calls this every 700ms, and replacing the icon each time
    // rebuilt the SVG and made the browser recheck styles and layout of the toolbar.
    if (ui.play.dataset.playing !== String(playing)) {
      ui.play.dataset.playing = String(playing);
      ui.play.innerHTML = playing ? ICONS.pause : ICONS.play;
      ui.play.setAttribute('aria-label', playing ? '一時停止' : '再生');
      ui.play.setAttribute('aria-label', playing ? '一時停止' : '再生');
    }
    // The Now Playing page's artwork floats up while a song plays and settles back when paused
    // (apple-shell.css). Only once something has been seen playing or paused (no media: unchanged).
    if (video) root.classList.toggle('ytmls-am-paused', !playing);
    if (playing) startProgress(); else updateProgress();
  }

  function bindVideo() {
    const media = currentVideo();
    if (media === video) return;
    if (video) for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) video.removeEventListener(type, onMediaEvent);
    video = media;
    if (video) for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) video.addEventListener(type, onMediaEvent);
    if (video && !video.ytmlsSeekWatch) { video.ytmlsSeekWatch = true; video.addEventListener('seeked', () => { songChange.at = 0; }); }
    updatePlayState();
  }
  function onMediaEvent(event) {
    if (event.type === 'play' || event.type === 'pause') updatePlayState();
    else updateProgress();
  }

  // A small "now playing" banner when the song changes (not on the first song after the page opens).
  let toastTimer = 0;
  function showToast(title, subtitle, art, label = '再生中') {
    if (!shell || document.hidden) return;
    let toast = ui.toast;
    if (!toast) {
      toast = ui.toast = document.createElement('div');
      toast.className = 'ytmls-am-toast';
      toast.setAttribute('role', 'status');
      toast.innerHTML = '<img alt=""><span class="ytmls-am-toast-text"><span class="ytmls-am-toast-label">再生中</span><span class="ytmls-am-toast-title"></span><span class="ytmls-am-toast-sub"></span></span>';
      shell.append(toast);
    }
    const img = toast.querySelector('img');
    if (art) img.setAttribute('src', art); else img.removeAttribute('src');
    img.hidden = !art;
    toast.querySelector('.ytmls-am-toast-label').textContent = label;
    toast.querySelector('.ytmls-am-toast-title').textContent = title;
    toast.querySelector('.ytmls-am-toast-sub').textContent = subtitle;
    toast.classList.remove('is-shown');
    void toast.offsetWidth;
    toast.classList.add('is-shown');
    // While it shows, YouTube Music's own notifications go below it (apple-shell.css).
    root.classList.add('ytmls-am-own-toast');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.classList.remove('is-shown'); root.classList.remove('ytmls-am-own-toast'); }, 3600);
  }

  // Long titles and artist lines glide sideways under the pointer, like the Mac's now-playing
  // display (the full text, then back), instead of staying cut off with "…".
  let scrollTextGeneration = 0;
  addEventListener('resize', () => { scrollTextGeneration += 1; });
  function setScrollingText(holder, text) {
    let inner = holder.firstElementChild;
    if (!inner) { inner = document.createElement('span'); inner.className = 'ytmls-am-scroll'; holder.replaceChildren(inner); }
    // Measured again only when the text or the window changes (reading the width every refresh made
    // the browser lay the page out each time).
    if (inner.textContent === text && holder.dataset.measuredFor === String(scrollTextGeneration)) return;
    if (inner.textContent !== text) inner.textContent = text;
    holder.dataset.measuredFor = String(scrollTextGeneration);
    requestAnimationFrame(() => {
      const over = inner.scrollWidth - holder.clientWidth;
      holder.classList.toggle('is-long', over > 2);
      holder.style.setProperty('--ytmls-am-scroll', `${-Math.ceil(Math.max(0, over))}px`);
      holder.style.setProperty('--ytmls-am-scroll-time', `${Math.min(14, Math.max(4, over / 28 + 3)).toFixed(1)}s`);
    });
  }
  function updateNowPlaying() {
    if (!ui.lcd) return;
    const bar = playerBar();
    const title = bar?.querySelector('.title')?.textContent.trim() || '';
    const byline = (bar?.querySelector('.byline')?.textContent || '').split(/[•·]/).map(part => part.trim()).filter(Boolean);
    const subtitle = byline.slice(0, 2).join(' — ');
    const img = bar?.querySelector('img.image, .thumbnail-image-wrapper img, img');
    const art = img?.currentSrc || img?.src || '';
    ui.lcd.classList.toggle('is-empty', !title);
    const liked = isLiked();
    ui.star.hidden = !likeButton();
    ui.star.classList.toggle('is-on', liked);
    if (ui.star.dataset.on !== String(liked)) {
      // Turned on by a press here: a small pop (not when a new song is simply already a favourite).
      const pop = liked && ui.star.dataset.on === 'false' && Date.now() - Number(ui.star.dataset.pressedAt || 0) < 3000;
      ui.star.dataset.on = String(liked);
      if (pop) { ui.star.classList.remove('is-pop'); void ui.star.offsetWidth; ui.star.classList.add('is-pop'); }
      ui.star.innerHTML = liked ? ICONS.starFilled : ICONS.star;
      ui.star.setAttribute('aria-pressed', String(liked));
    }
    syncVolumeControls();
    setScrollingText(ui.title, title);
    setScrollingText(ui.subtitle, subtitle);
    if (art && ui.art.getAttribute('src') !== art) ui.art.setAttribute('src', art);
    ui.art.hidden = !art || !title;
    for (const [name, selector] of [['shuffle', '.shuffle'], ['repeat', '.repeat']]) {
      const native = barButton(selector);
      ui[name].hidden = !native;
    }
    syncShuffleRepeat();
    const avatar = q('ytmusic-nav-bar ytmusic-settings-button img');
    const avatarSrc = avatar?.currentSrc || avatar?.src || '';
    if (avatarSrc && /^https:/.test(avatarSrc)) {
      let img = ui.account.querySelector('img');
      if (!img) { img = document.createElement('img'); img.alt = ''; ui.account.replaceChildren(img); }
      if (img.getAttribute('src') !== avatarSrc) img.setAttribute('src', avatarSrc);
    } else if (!ui.account.firstElementChild) ui.account.innerHTML = ICONS.account;
    ui.account.hidden = !q('ytmusic-nav-bar ytmusic-settings-button');
  }

  function seekFromPointer(event) {
    const rect = ui.progress.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    ui.progressFill.style.transform = `scaleX(${ratio})`;
    return ratio;
  }
  // The time at the pointer, under the LCD: while the pointer is over the progress bar or drags it.
  function progressTip(event, hideAfter = 0) {
    const {duration} = playbackPosition();
    if (!Number.isFinite(duration) || duration <= 0) { hideTip(); return; }
    const rect = ui.progress.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const lcd = ui.lcd.getBoundingClientRect();
    // The lyric sung at that point (content.js), beside the pointer so the pointer does not hide it.
    let lyric = '';
    try { lyric = globalThis.ytmlsLyricAt?.(ratio * duration, duration) || ''; } catch (_) {}
    showTip(formatTime(ratio * duration), rect.left + rect.width * ratio, lcd.bottom + 6, hideAfter, ui.progress, {lyric, beside: true});
  }
  function bindProgress() {
    ui.progress.addEventListener('pointerleave', () => { if (!seeking) hideTip(); });
    ui.progress.addEventListener('pointerdown', event => {
      const {duration} = playbackPosition();
      if (!Number.isFinite(duration) || duration <= 0) return;
      seeking = true;
      ui.progress.setPointerCapture?.(event.pointerId);
      ui.progress.classList.add('is-seeking');
      seekFromPointer(event);
      progressTip(event);
      event.preventDefault();
    });
    ui.progress.addEventListener('pointermove', event => {
      if (seeking) seekFromPointer(event);
      if (event.pointerType !== 'touch' || seeking) progressTip(event);
    });
    const finish = event => {
      if (!seeking) return;
      seeking = false;
      ui.progress.classList.remove('is-seeking');
      const ratio = seekFromPointer(event);
      const {duration} = playbackPosition();
      if (Number.isFinite(duration) && duration > 0) seekPlayback(ratio * duration);
      updateProgress();
      if (event.type === 'pointercancel' || event.pointerType === 'touch' || !ui.progress.matches(':hover')) progressTip(event, 600);
    };
    ui.progress.addEventListener('pointerup', finish);
    ui.progress.addEventListener('pointercancel', finish);
  }

  // Open the Now Playing page and, if asked, one of its tabs (lyrics / up next).
  function playerPageOpen() {
    return Boolean(layoutEl()?.hasAttribute('player-page-open'));
  }
  // Close the Now Playing page (YouTube Music's own ⌄ button sits in its hidden player bar).
  function closePlayerPage() {
    if (!playerPageOpen()) return false;
    // The pages behind are not drawn while it is open (content-visibility, apple-shell.css). Bring
    // them back first, while the page still covers them, and close two frames later: drawing a big
    // home page in the first frame of the closing motion made it stutter.
    // The first closes were still heavy: the page behind had to be laid out again and its pictures
    // decoded in the middle of the motion (nothing of it was ready yet). So that work is done first,
    // while the Now Playing page still covers it: its layout at once, and the pictures in view decoded
    // (at most a short wait), and only then does the page start to close.
    markPageMoving();
    requestAnimationFrame(() => {
      const behind = layoutEl()?.querySelector(':scope > #content, :scope > [slot="content"]');
      let pictures = [];
      try {
        void behind?.offsetHeight;
        pictures = [...(behind?.querySelectorAll('img') || [])].filter(img => {
          if (!(img.currentSrc || img.src) || img.complete === false) return false;
          const r = img.getBoundingClientRect();
          return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        }).slice(0, 48);
      } catch (_) {}
      const ready = Promise.allSettled(pictures.map(img => img.decode?.()));
      Promise.race([ready, new Promise(resolve => setTimeout(resolve, 200))]).then(() => requestAnimationFrame(() => {
        // The motion's light styles last from here (the wait above came out of their 0.7 s).
        markPageMoving();
        if (playerPageOpen()) press(barButton('.toggle-player-page-button')) || playerBar()?.click();
      }));
    });
    return true;
  }
  // Opening and closing in other ways (YouTube Music's own buttons, Esc): mark the motion at once,
  // not at the next refresh, so the moving background rests for all of it.
  let pageObserved = null;
  function observePageOpen() {
    const layout = layoutEl();
    if (!layout || layout === pageObserved) return;
    pageObserved = layout;
    new MutationObserver(() => markPageMoving()).observe(layout, {attributes: true, attributeFilter: ['player-page-open']});
  }
  // The now-playing display opens the Now Playing page, and closes it again, like the Mac.
  function togglePlayerPage() {
    if (!closePlayerPage()) openPlayerPage();
  }
  function openPlayerPage(tab) {
    const layout = layoutEl();
    const open = layout?.hasAttribute('player-page-open');
    // As on closing: the "moving" styles (no blur while it moves) first, the press two frames later,
    // so their work is not done in the first frame of the motion.
    if (!open) {
      markPageMoving();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!layoutEl()?.hasAttribute('player-page-open')) press(barButton('.toggle-player-page-button')) || playerBar()?.click();
      }));
    }
    if (!tab) return;
    let tries = 0;
    const pick = () => {
      const tabs = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-tab')];
      const target = tab === 'lyrics'
        ? tabs.find(el => /歌詞|lyrics/i.test(el.textContent))
        : tabs[0];
      if (target) {
        if (target.getAttribute('aria-selected') === 'true' && open && tab === lastTab) {
          press(barButton('.toggle-player-page-button')) || playerBar()?.click();
        } else target.click();
        lastTab = tab;
        return;
      }
      if (++tries < 20) setTimeout(pick, 100);
    };
    pick();
  }
  let lastTab = '';

  // ---------- lyrics panel / mini player (content.js: side-lyrics.js) ----------
  // While the Now Playing page is open it already shows the lyrics, so the button picks its tab;
  // otherwise it opens the lyrics panel on the right, like the Mac.
  function toggleLyricsView() {
    const side = globalThis.ytmlsSideLyrics;
    if (layoutEl()?.hasAttribute('player-page-open') || !side) { side?.toggle(false); openPlayerPage('lyrics'); return; }
    if (side.toggle()) toggleQueuePanel(false);
    syncViewButtons();
  }

  // ---------- "Up Next" panel on the right (the Mac's queue sidebar) ----------
  // Reads YouTube Music's own queue (the 次のコンテンツ tab's items, there even while the Now Playing
  // page is closed) and plays an item by pressing it.
  let queuePanel = null;
  let queueSignature = '';
  function queueItems() {
    // The same list, in the same order, as the bridge's queue-info.
    return [...document.querySelectorAll('ytmusic-player-queue-item')];
  }
  // Pictures from the bridge (index → {videoId, thumb}); asked for again when the list changes.
  let queueThumbs = [];
  let queueThumbsFor = '';
  bridge?.listen?.(message => {
    if (message?.type !== 'queue-info' || !Array.isArray(message.payload)) return;
    queueThumbs = message.payload;
    queueSignature = '';
    renderQueuePanel();
  });
  function queueThumbAt(index) {
    const info = queueThumbs[index];
    if (!info) return '';
    if (/^https:\/\//.test(info.thumb)) return info.thumb;
    return /^[\w-]{6,20}$/.test(info.videoId) ? `https://i.ytimg.com/vi/${info.videoId}/default.jpg` : '';
  }
  function queueItemInfo(item, index) {
    const text = selector => item.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || '';
    const img = item.querySelector('img');
    const state = item.getAttribute('play-button-state') || '';
    return {
      title: text('.song-title') || text('.title'),
      byline: text('.byline'),
      duration: text('.duration'),
      art: [img?.currentSrc, img?.src].find(src => /^https:\/\//.test(src || '')) || queueThumbAt(index),
      selected: item.hasAttribute('selected'),
      playingState: state === 'playing' || state === 'paused',
      current: false,
    };
  }
  function playQueueItem(item) {
    const before = trackState();
    const target = item.querySelector('.song-info, .left-items, .song-title') || item;
    target.click();
    setTimeout(() => {
      if (trackState() !== before) return;
      try { item.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {}
    }, 700);
  }
  // 次に再生 (the playing song and what follows) or 履歴 (the songs before it, latest at the bottom).
  let queueView = 'next';
  // YouTube Music's 自動再生 switch above its queue (adds similar songs at the end).
  function autoplayToggle() {
    const toggles = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-toggle-button, ytmusic-player-page [role="switch"]')];
    return toggles.find(toggle => /自動再生|autoplay/i.test(toggle.closest('#automix-container, .autoplay, #autoplay, ytmusic-tab-renderer > *, div')?.textContent || '') || /自動再生|autoplay/i.test(toggle.getAttribute('aria-label') || '')) || null;
  }
  function autoplayOn(toggle = autoplayToggle()) {
    if (!toggle) return false;
    return toggle.hasAttribute('checked') || toggle.hasAttribute('active') || toggle.getAttribute('aria-pressed') === 'true' || toggle.getAttribute('aria-checked') === 'true';
  }
  function pressAutoplay() {
    const toggle = autoplayToggle();
    if (!toggle) return;
    const before = autoplayOn(toggle);
    toggle.click();
    setTimeout(() => {
      if (autoplayOn(toggle) === before) { try { toggle.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {} }
      queueSignature = '';
      renderQueuePanel();
    }, 400);
  }
  function queueSectionHead(text, withAutoplay) {
    const head = document.createElement('div');
    head.className = 'ytmls-queue-section';
    const label = document.createElement('span');
    label.textContent = text;
    head.append(label);
    const toggle = withAutoplay ? autoplayToggle() : null;
    if (toggle) {
      const on = autoplayOn(toggle);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ytmls-queue-autoplay';
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', on ? '自動再生：オン（似た曲を最後に追加）' : '自動再生：オフ');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12c-2-2.6-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.4 5.5-4Zm0 0c2 2.6 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.4-5.5 4Z"/></svg><span>自動再生</span>';
      button.addEventListener('click', event => { event.stopPropagation(); pressAutoplay(); });
      head.append(button);
    }
    return head;
  }
  function buildQueuePanel() {
    if (queuePanel) return queuePanel;
    queuePanel = document.createElement('aside');
    queuePanel.id = 'ytmls-side-queue';
    queuePanel.className = 'ytmls-side-panel';
    queuePanel.setAttribute('aria-label', '次に再生');
    queuePanel.hidden = true;
    queuePanel.innerHTML = '<div class="ytmls-side-head"><span class="ytmls-side-title">次に再生</span><button type="button" class="ytmls-side-close" aria-label="閉じる"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div><div class="ytmls-queue-tabs" role="tablist" aria-label="表示"><button type="button" role="tab" data-view="next" aria-selected="true">次に再生</button><button type="button" role="tab" data-view="history" aria-selected="false">履歴</button></div><p class="ytmls-side-message"></p><div class="ytmls-queue-list" role="list"></div>';
    queuePanel.querySelector('.ytmls-side-close').addEventListener('click', () => toggleQueuePanel(false));
    for (const tab of queuePanel.querySelectorAll('.ytmls-queue-tabs [data-view]')) {
      tab.addEventListener('click', () => {
        if (queueView === tab.dataset.view) return;
        queueView = tab.dataset.view;
        for (const other of queuePanel.querySelectorAll('.ytmls-queue-tabs [data-view]')) other.setAttribute('aria-selected', String(other === tab));
        queueSignature = '';
        delete queuePanel.dataset.scrolled;
        renderQueuePanel();
      });
    }
    queuePanel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); toggleQueuePanel(false); } });
    document.body.append(queuePanel);
    return queuePanel;
  }
  function renderQueuePanel() {
    if (!queuePanel || queuePanel.hidden) return;
    const items = queueItems();
    const infos = items.map((item, index) => queueItemInfo(item, index));
    // Exactly one song is the current one: the one whose video id is playing (the queue can hold a
    // second marked item, e.g. in the automix part); without ids, the first marked item.
    const playingId = lastSnapshot.videoId;
    let currentIndex = playingId && queueThumbs.length === items.length ? queueThumbs.findIndex(info => info?.videoId === playingId) : -1;
    if (currentIndex < 0) currentIndex = infos.findIndex(info => info.selected);
    if (currentIndex < 0) currentIndex = infos.findIndex(info => info.playingState);
    if (currentIndex >= 0) infos[currentIndex].current = true;
    // A new or changed list: ask the player for its pictures.
    const listKey = infos.map(info => info.title).join('\n');
    if (listKey !== queueThumbsFor && bridge) { queueThumbsFor = listKey; bridge.send({type: 'queue-info'}); }
    const autoplay = autoplayToggle();
    const signature = JSON.stringify([queueView, Boolean(autoplay), autoplayOn(autoplay), infos.map(info => [info.title, info.byline, info.current, info.art])]);
    if (signature === queueSignature) return;
    queueSignature = signature;
    // Which songs this view shows: history is everything before the playing song.
    const start = currentIndex >= 0 ? currentIndex : 0;
    const shown = queueView === 'history'
      ? items.map((item, index) => index).filter(index => currentIndex >= 0 && index < currentIndex)
      : items.map((item, index) => index).filter(index => index >= start);
    const message = queuePanel.querySelector('.ytmls-side-message');
    message.textContent = shown.length ? '' : queueView === 'history' ? 'このキューで、まだ前に再生した曲はありません。' : '再生待ちの曲はありません。曲を再生すると、ここに並びます。';
    message.hidden = Boolean(shown.length);
    const list = queuePanel.querySelector('.ytmls-queue-list');
    const scroll = list.scrollTop;
    list.replaceChildren();
    if (queueView === 'next' && shown.length) {
      if (currentIndex >= 0) list.append(queueSectionHead('再生中', false));
    }
    shown.forEach((index, position) => {
      const item = items[index];
      const info = infos[index];
      if (queueView === 'next' && (currentIndex < 0 ? position === 0 : index === currentIndex + 1)) list.append(queueSectionHead('次に再生', true));
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ytmls-queue-row';
      row.setAttribute('role', 'listitem');
      if (info.current) { row.classList.add('is-current'); row.setAttribute('aria-current', 'true'); }
      const art = document.createElement('img');
      art.className = 'ytmls-queue-art';
      art.alt = '';
      art.loading = 'lazy';
      if (/^https:/.test(info.art)) art.src = info.art;
      const textBox = document.createElement('span');
      textBox.className = 'ytmls-queue-text';
      const title = document.createElement('span');
      title.className = 'ytmls-queue-title';
      title.textContent = info.title || '—';
      const byline = document.createElement('span');
      byline.className = 'ytmls-queue-byline';
      byline.textContent = info.byline;
      textBox.append(title, byline);
      const duration = document.createElement('span');
      duration.className = 'ytmls-queue-duration';
      duration.textContent = info.current ? '' : info.duration;
      if (info.current) duration.innerHTML = '<span class="ytmls-queue-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
      row.append(art, textBox, duration);
      row.setAttribute('aria-label', [info.title, info.byline].filter(Boolean).join(' — '));
      row.addEventListener('click', () => playQueueItem(item));
      list.append(row);
    });
    // The 次に再生 head (with 自動再生) even when nothing follows the playing song.
    if (queueView === 'next' && currentIndex >= 0 && currentIndex === items.length - 1) list.append(queueSectionHead('次に再生', true));
    list.scrollTop = scroll;
    if (!queuePanel.dataset.scrolled) {
      queuePanel.dataset.scrolled = '1';
      list.scrollTop = queueView === 'history' ? list.scrollHeight : 0;
    }
  }
  function toggleQueuePanel(force) {
    const panel = buildQueuePanel();
    const open = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !open;
    root.classList.toggle('ytmls-side-queue-open', open);
    if (open) {
      globalThis.ytmlsSideLyrics?.toggle(false);
      queueSignature = '';
      delete panel.dataset.scrolled;
      renderQueuePanel();
    }
    syncViewButtons();
    return open;
  }
  function toggleQueueView() {
    if (layoutEl()?.hasAttribute('player-page-open')) { toggleQueuePanel(false); openPlayerPage('queue'); return; }
    toggleQueuePanel();
  }
  function toggleMiniPlayer() {
    const mini = globalThis.ytmlsMiniPlayer;
    if (!mini?.supported()) { showToast('ミニプレーヤーを使えません', 'Chrome 116 以降で使えます', '', 'ミニプレーヤー'); return; }
    Promise.resolve(mini.toggle()).finally(syncViewButtons);
  }
  function syncViewButtons() {
    const side = globalThis.ytmlsSideLyrics, mini = globalThis.ytmlsMiniPlayer;
    if (ui.lyrics) ui.lyrics.classList.toggle('is-on', Boolean(side?.isOpen()));
    if (ui.queue) ui.queue.classList.toggle('is-on', Boolean(queuePanel && !queuePanel.hidden));
    if (ui.miniplayer) {
      ui.miniplayer.classList.toggle('is-on', Boolean(mini?.isOpen()));
      ui.miniplayer.hidden = mini ? !mini.supported() : true;
    }
  }

  // ---------- Mac-style shortcuts (Ctrl on Windows, ⌘ on Mac) ----------
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const MOD = isMac ? '⌘' : 'Ctrl+';
  const SHIFT = isMac ? '⇧' : 'Shift+';
  const SHORTCUTS = [
    {name: 'next', label: '次へ', keys: `${MOD}→`, match: e => !e.shiftKey && e.key === 'ArrowRight', run: () => transport.next(), text: false},
    {name: 'prev', label: '前へ', keys: `${MOD}←`, match: e => !e.shiftKey && e.key === 'ArrowLeft', run: () => transport.prev(), text: false},
    {name: 'volumeUp', label: '音量を上げる', keys: `${MOD}↑`, match: e => !e.shiftKey && e.key === 'ArrowUp', run: () => setVolume(getVolume().volume + 10), text: false},
    {name: 'volumeDown', label: '音量を下げる', keys: `${MOD}↓`, match: e => !e.shiftKey && e.key === 'ArrowDown', run: () => setVolume(getVolume().volume - 10), text: false},
    {name: 'search', label: '検索', keys: `${MOD}F`, match: e => !e.shiftKey && e.code === 'KeyF', run: focusSearch, text: true},
    {name: 'lyrics', label: '歌詞', keys: `${SHIFT}${MOD}L`, match: e => e.shiftKey && e.code === 'KeyL', run: () => toggleLyricsView(), text: true},
    {name: 'queue', label: '次に再生', keys: `${SHIFT}${MOD}U`, match: e => e.shiftKey && e.code === 'KeyU', run: () => toggleQueueView(), text: true},
    {name: 'miniplayer', label: 'ミニプレーヤー', keys: `${SHIFT}${MOD}P`, match: e => e.shiftKey && e.code === 'KeyP', run: () => toggleMiniPlayer(), text: true},
  ];
  function editableTarget(event) {
    return event.composedPath().some(el => el instanceof Element && (el.isContentEditable || el.matches('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])')));
  }
  function focusSearch() {
    const input = ui.searchBox?.querySelector('input');
    if (!input) return;
    if (root.classList.contains('ytmls-am-no-side')) root.classList.add('ytmls-am-drawer-open');
    else if (root.classList.contains('ytmls-am-compact')) ui.searchBox.classList.add('is-open');
    input.focus();
    input.select();
  }
  document.addEventListener('keydown', event => {
    if (!root.classList.contains('ytmls-am') || event.altKey || event.isComposing) return;
    if (!(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return;
    const shortcut = SHORTCUTS.find(item => item.match(event));
    if (!shortcut) return;
    // Arrow keys with Ctrl move by word in a text field: leave those to the field.
    if (!shortcut.text && editableTarget(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat || shortcut.name.startsWith('volume')) shortcut.run();
  }, true);
  function addShortcutHints() {
    for (const shortcut of SHORTCUTS) {
      const el = ui[shortcut.name];
      if (!el) continue;
      const label = `${shortcut.label}（${shortcut.keys}）`;
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-keyshortcuts', shortcut.keys.replace('⌘', 'Meta+').replace('⇧', 'Shift+'));
    }
    const input = ui.searchBox?.querySelector('input');
    if (input) input.placeholder = `検索（${MOD}F）`;
  }

  // ---------- building ----------
  function button(name, label, icon, onClick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `ytmls-am-btn ytmls-am-${name}`;
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-label', label);
    el.innerHTML = ICONS[icon];
    el.addEventListener('click', onClick);
    ui[name] = el;
    return el;
  }

  function build() {
    if (shell) return;
    shell = document.createElement('div');
    shell.id = 'ytmls-am';

    // Sidebar
    const sidebar = document.createElement('nav');
    sidebar.className = 'ytmls-am-sidebar';
    sidebar.setAttribute('aria-label', 'メニュー');
    const searchBox = document.createElement('form');
    searchBox.className = 'ytmls-am-search';
    searchBox.setAttribute('role', 'search');
    searchBox.innerHTML = `<span class="ytmls-am-search-icon">${ICONS.search}</span>`;
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = '検索';
    input.setAttribute('aria-label', '曲、アルバム、アーティストを検索');
    searchBox.append(input);
    searchBox.addEventListener('submit', event => { event.preventDefault(); runSearch(input.value); input.blur(); });
    const searchToggle = document.createElement('button');
    searchToggle.type = 'button';
    searchToggle.className = 'ytmls-am-search-toggle ytmls-am-item';
    searchToggle.setAttribute('aria-label', '検索');
    searchToggle.innerHTML = `<span class="ytmls-am-item-icon">${ICONS.search}</span>`;
    searchToggle.addEventListener('click', () => {
      searchBox.classList.toggle('is-open');
      if (searchBox.classList.contains('is-open')) input.focus();
    });
    ui.searchBox = searchBox;
    ui.nav = document.createElement('div');
    ui.nav.className = 'ytmls-am-nav';
    // Wide / icon-only sidebar: YouTube Music's own ≡ button (hidden with its top bar) switches its
    // side menu between the two, and the sidebar follows the space it takes.
    const sideHead = document.createElement('div');
    sideHead.className = 'ytmls-am-side-head';
    const sideToggle = document.createElement('button');
    sideToggle.type = 'button';
    sideToggle.className = 'ytmls-am-btn ytmls-am-side-toggle';
    sideToggle.innerHTML = ICONS.sidebar;
    sideToggle.addEventListener('click', () => {
      press(guideButton());
      followLayout(900);
    });
    ui.sideToggle = sideToggle;
    sideHead.append(sideToggle);
    sidebar.append(sideHead, searchBox, searchToggle, ui.nav);
    // Shown when the pointer reaches the window's left edge, hidden once it has moved well to the
    // right of the sidebar (sidePeekPointer). Position-based, not enter / leave: those fired again
    // and again while the sidebar slid in under a still pointer, and it flickered.
    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'ytmls-am-toolbar';
    const left = document.createElement('div');
    left.className = 'ytmls-am-cluster ytmls-am-left';
    const menu = button('menu', 'メニュー', 'menu', () => root.classList.toggle('ytmls-am-drawer-open'));
    const controls = document.createElement('div');
    controls.className = 'ytmls-am-capsule ytmls-am-controls';
    controls.append(
      button('shuffle', 'シャッフル', 'shuffle', transport.shuffle),
      button('prev', '前へ', 'prev', transport.prev),
      button('play', '再生', 'play', transport.play),
      button('next', '次へ', 'next', transport.next),
      button('repeat', 'リピート', 'repeat', transport.repeat),
    );
    // The sidebar stays out of the way (like the Mac's full screen player); the pointer at the
    // window's left edge brings it over the page.
    left.append(menu, controls);

    const lcd = document.createElement('div');
    lcd.className = 'ytmls-am-lcd is-empty';
    ui.lcd = lcd;
    ui.art = document.createElement('img');
    ui.art.className = 'ytmls-am-art';
    ui.art.alt = '';
    ui.art.hidden = true;
    const placeholder = document.createElement('span');
    placeholder.className = 'ytmls-am-placeholder';
    placeholder.innerHTML = ICONS.note;
    const info = document.createElement('button');
    info.type = 'button';
    info.className = 'ytmls-am-info';
    // No hover tooltip (it covered the display while reading the title); screen readers still get the name.
    info.setAttribute('aria-label', '再生中の画面を開く・閉じる（Esc でも閉じる）');
    ui.title = document.createElement('span');
    ui.title.className = 'ytmls-am-title';
    ui.subtitle = document.createElement('span');
    ui.subtitle.className = 'ytmls-am-subtitle';
    info.append(ui.title, ui.subtitle);
    info.addEventListener('click', togglePlayerPage);
    ui.art.addEventListener('click', togglePlayerPage);
    ui.progress = document.createElement('div');
    ui.progress.className = 'ytmls-am-progress';
    ui.progress.setAttribute('aria-label', '再生位置');
    ui.progress.innerHTML = '<span class="ytmls-am-progress-track"><span class="ytmls-am-progress-fill"></span></span>';
    ui.progressFill = ui.progress.querySelector('.ytmls-am-progress-fill');
    ui.elapsed = document.createElement('span');
    ui.elapsed.className = 'ytmls-am-time ytmls-am-elapsed';
    ui.remaining = document.createElement('span');
    ui.remaining.className = 'ytmls-am-time ytmls-am-remaining';
    const star = button('star', 'お気に入り（高評価）', 'star', () => { ui.star.dataset.pressedAt = String(Date.now()); toggleLike(); setTimeout(updateNowPlaying, 250); setTimeout(updateNowPlaying, 900); });
    star.addEventListener('animationend', () => star.classList.remove('is-pop'));
    lcd.append(ui.art, placeholder, info, star, ui.elapsed, ui.remaining, ui.progress);
    bindProgress();

    const right = document.createElement('div');
    right.className = 'ytmls-am-cluster ytmls-am-right';
    const views = document.createElement('div');
    views.className = 'ytmls-am-capsule';
    views.append(
      button('lyrics', '歌詞', 'lyrics', toggleLyricsView),
      button('queue', '次に再生', 'queue', toggleQueueView),
      button('miniplayer', 'ミニプレーヤー', 'miniplayer', toggleMiniPlayer),
    );
    ui.volume = createVolumeControl('ytmls-am-capsule');
    right.append(ui.volume, views, button('account', 'アカウント', 'account', () => {
      const native = q('ytmusic-nav-bar ytmusic-settings-button');
      press(native?.querySelector('button, tp-yt-paper-icon-button, #button, img') || native);
    }));

    toolbar.append(left, lcd, right);
    const scrim = document.createElement('div');
    scrim.className = 'ytmls-am-scrim';
    scrim.addEventListener('click', closeDrawer);
    shell.append(scrim, sidebar, toolbar);
    document.body.append(shell);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      closeDrawer();
      // Esc leaves the Now Playing page, unless something on top of it takes Esc first (menus,
      // panes, text fields, the lyrics tools…).
      if (event.defaultPrevented || !root.classList.contains('ytmls-am') || !playerPageOpen()) return;
      if (editableTarget(event)) return;
      if (document.querySelector('tp-yt-iron-dropdown:not([aria-hidden="true"]):not([style*="display: none"]) ytmusic-menu-popup-renderer, #ytmls-more[open], #ytmls-tools-pane:not([hidden]), #ytmls-track-offset-popover:not([hidden]), #ytmls-fullscreen, tp-yt-paper-dialog[opened]')) return;
      closePlayerPage();
    });
    addShortcutHints();
  }

  // ---------- keeping it in place ----------
  function active() {
    return settingsLoaded && wanted && extensionEnabled && !document.fullscreenElement && !layoutEl()?.hasAttribute('player-fullscreened');
  }

  let lastSide = 0;
  let sideGoneSince = 0;
  // Follow the side menu every frame for a short while (after the sidebar switch).
  function followLayout(ms) {
    const until = performance.now() + ms;
    const step = () => { invalidateMeasure(); refresh(); if (performance.now() < until) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  // ---------- Moving artwork background (whole window and fullscreen lyrics) ----------
  // Like the Mac's and iPhone's lyrics screen: the cover, blurred into a few large soft shapes that
  // drift slowly. Light on the machine: each shape is blurred once per song into a small canvas
  // (drawing only, no pixels are read), then only moved and turned (the compositor's work, no
  // re-blurring while it moves). A new song fades in over the old one.
  function largeArtwork(url) {
    if (!/^https:\/\//.test(url || '')) return '';
    return url.replace(/=w\d+-h\d+(-[^/?#]*)?$/, '=w544-h544-l90-rj').replace(/\/(?:default|mqdefault|sddefault)\.jpg/, '/hqdefault.jpg');
  }
  function ambientHosts() {
    // The whole window (behind every page, like the Mac app's background; the Now Playing page is
    // see-through here, so it shows the same one), and again in the fullscreen lyrics, which cover
    // the window with their own backing.
    return [document.body, document.getElementById('ytmls-fullscreen')].filter(Boolean);
  }
  // Which part of the cover each shape shows (x, y of the crop's centre, 0–1).
  const AMBIENT_CROPS = [[.5, .5], [.8, .2], [.2, .8], [.5, .5]];
  function paintAmbientShape(canvas, image, [cx, cy]) {
    const size = 208, radius = 64, side = Math.min(image.naturalWidth, image.naturalHeight) * .7;
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const sx = Math.max(0, Math.min(image.naturalWidth - side, image.naturalWidth * cx - side / 2));
    const sy = Math.max(0, Math.min(image.naturalHeight - side, image.naturalHeight * cy - side / 2));
    ctx.filter = 'blur(10px) saturate(1.8) brightness(.9)';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
    ctx.save();
    ctx.clip();
    ctx.drawImage(image, sx, sy, side, side, size / 2 - radius - 14, size / 2 - radius - 14, (radius + 14) * 2, (radius + 14) * 2);
    ctx.restore();
    // The clip's hard edge, softened by drawing the clipped shape again through the blur.
    const soft = document.createElement('canvas');
    soft.width = size; soft.height = size;
    const softCtx = soft.getContext('2d');
    softCtx.filter = 'blur(12px)';
    softCtx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(soft, 0, 0);
  }
  // The four shapes are drawn together into ONE small canvas (about a quarter of the window's size,
  // stretched to fill it), twice a second, with the veil baked in. Before, each shape was
  // its own window-sized layer moved by CSS, and the four large layers plus the veil had to be
  // blended for every frame the page drew (scrolling, lyrics moving): the main cost on a big screen.
  // Shape: [left, top, size] in vw (from the window's left/top; W and H are the window's width and
  // height in vw), the motion's end [x, y in vw, turn in degrees, scale from, scale to], seconds,
  // starting reversed, opacity.
  const AMBIENT_SHAPES = [
    {at: (W, H) => [-15, -25, 100], to: [24, 14, 140, 1, 1.25], period: 46, reverse: false, alpha: 1},
    {at: (W, H) => [W - 75, -10, 100], to: [-22, 19, -160, 1.1, .9], period: 58, reverse: false, alpha: 1},
    {at: (W, H) => [5, H - 55, 100], to: [16, -24, 120, .95, 1.2], period: 52, reverse: false, alpha: 1},
    {at: (W, H) => [W - 70, H - 50, 80], to: [24, 14, 140, 1, 1.25], period: 64, reverse: true, alpha: .8},
  ];
  // Twice a second: each new picture makes the browser draw the whole window again (everything over
  // the background with it), and the shapes move so slowly under their blur that a step is not seen.
  const AMBIENT_FPS = 2, AMBIENT_SCALE = .25;
  // While the page or a list scrolls, the background holds still, so the scroll has the machine to
  // itself (a long playlist fell behind the wheel); it carries on a moment after.
  let ambientScrollUntil = 0;
  const holdAmbientForScroll = () => { ambientScrollUntil = performance.now() + 800; };
  addEventListener('wheel', holdAmbientForScroll, {capture: true, passive: true});
  addEventListener('scroll', holdAmbientForScroll, {capture: true, passive: true});
  addEventListener('touchmove', holdAmbientForScroll, {capture: true, passive: true});
  const ambientLayers = new Set();
  let ambientTimer = 0;
  // The drift's own clock: it runs at full speed while a song plays, slows to a stop over about two
  // seconds when it is paused (the screen settles with the sound), and picks up again on play.
  let ambientClock = performance.now() / 1000, ambientClockAt = performance.now(), ambientSpeed = 1;
  function ambientSeconds() {
    const now = performance.now(), dt = Math.min(.5, Math.max(0, (now - ambientClockAt) / 1000));
    ambientClockAt = now;
    const target = root.classList.contains('ytmls-am-paused') ? 0 : 1;
    ambientSpeed += (target - ambientSpeed) * Math.min(1, dt * 1.8);
    if (Math.abs(target - ambientSpeed) < .02) ambientSpeed = target;
    ambientClock += dt * ambientSpeed;
    return ambientClock;
  }
  // Paused and fully slowed down: nothing moves, so it is drawn like a still background.
  const ambientResting = () => ambientSpeed === 0 && root.classList.contains('ytmls-am-paused');
  function ambientStill() {
    return root.classList.contains('ytmls-extra-motion-disabled') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function drawAmbient(layer, seconds) {
    const canvas = layer.ambientCanvas, shapes = layer.ambientShapes;
    if (!canvas || !shapes) return;
    // Both hosts cover the window: its size, without asking the page for a layout every time.
    const rect = {width: innerWidth, height: innerHeight};
    if (!rect.width || !rect.height) return;
    const width = Math.max(64, Math.round(rect.width * AMBIENT_SCALE)), height = Math.max(36, Math.round(rect.height * AMBIENT_SCALE));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const vw = width / 100, W = 100, H = height / vw;
    AMBIENT_SHAPES.forEach((shape, index) => {
      const sprite = shapes[index];
      if (!sprite) return;
      const cycle = seconds / shape.period;
      let f = cycle - Math.floor(cycle);
      if ((Math.floor(cycle) % 2 === 1) !== shape.reverse) f = 1 - f;
      const [left, top, size0] = shape.at(W, H);
      const size = Math.min(size0 * vw, 1800 * AMBIENT_SCALE);
      const [dx, dy, turn, s0, s1] = shape.to;
      ctx.save();
      ctx.globalAlpha = shape.alpha;
      ctx.translate((left + dx * f) * vw + size / 2, (top + dy * f) * vw + size / 2);
      ctx.rotate(turn * f * Math.PI / 180);
      const scale = s0 + (s1 - s0) * f;
      ctx.scale(scale, scale);
      ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
      ctx.restore();
    });
    // The veil that keeps lyrics and controls readable over bright covers: the same everywhere, the
    // fullscreen lyrics' lighter one (the window's own used to be darker, .4).
    ctx.fillStyle = 'rgb(0 0 0 / .28)';
    ctx.fillRect(0, 0, width, height);
  }
  function ambientTick(...args) {
   const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
   try { return ambientTickMeasured(...args); } finally { if (started) globalThis.ytmlsPerfAdd?.('moving background', performance.now() - started); }
  }
  function ambientTickMeasured() {
    ambientTimer = 0;
    for (const layer of ambientLayers) if (!layer.isConnected) ambientLayers.delete(layer);
    if (!ambientLayers.size) return;
    // Resting while the tab is hidden, and while the Now Playing page opens or closes.
    const rest = document.hidden || root.classList.contains('ytmls-am-page-moving') || performance.now() < ambientScrollUntil;
    const seconds = ambientSeconds();
    const reduced = ambientStill(), still = reduced || ambientResting();
    // Coming to rest or starting again: draw every frame until it is still.
    if (!still) for (const layer of ambientLayers) layer.ambientDrawn = false;
    if (!rest) {
      // The window's own background is not drawn while the fullscreen lyrics cover it.
      const covered = Boolean(document.getElementById('ytmls-fullscreen'));
      for (const layer of ambientLayers) {
        if (covered && layer.parentElement === document.body) continue;
        if (!still || !layer.ambientDrawn) { drawAmbient(layer, reduced ? 0 : seconds); layer.ambientDrawn = true; }
      }
    }
    ambientTimer = setTimeout(() => requestAnimationFrame(ambientTick), still ? 1000 : 1000 / AMBIENT_FPS);
  }
  function startAmbient(layer) {
    ambientLayers.add(layer);
    layer.ambientDrawn = false;
    if (!ambientTimer) ambientTick();
  }
  addEventListener('resize', () => { for (const layer of ambientLayers) layer.ambientDrawn = false; });
  globalThis.ytmlsAmbientStats = () => `ambientLayers=${ambientLayers.size}/${document.querySelectorAll('.ytmls-am-ambient').length}`;
  function placeAmbient(host, art) {
    const layers = [...host.querySelectorAll(':scope > .ytmls-am-ambient')];
    const top = layers.at(-1);
    if (top?.dataset.art === art) return;
    const layer = document.createElement('div');
    layer.className = 'ytmls-am-ambient';
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.art = art;
    const canvas = document.createElement('canvas');
    canvas.className = 'ytmls-am-ambient-canvas';
    layer.append(canvas);
    layer.ambientCanvas = canvas;
    // Behind the page's content, above Music Glass's still backdrop (the same back layer).
    const after = top || host.querySelector(':scope > #music-glass-backdrop, :scope > .music-glass-surface, :scope > .ytmls-full-backdrop, :scope > .ytmls-full-aurora');
    host.insertBefore(layer, after ? after.nextSibling : host.firstChild);
    const image = new Image();
    const paint = () => {
      if (!layer.isConnected) return;
      // Not in the middle of the page opening or closing: wait for it to settle.
      if (root.classList.contains('ytmls-am-page-moving')) { setTimeout(paint, 250); return; }
      layer.ambientShapes = AMBIENT_CROPS.map(crop => { const sprite = document.createElement('canvas'); paintAmbientShape(sprite, image, crop); return sprite; });
      startAmbient(layer);
      drawAmbient(layer, ambientStill() ? 0 : ambientClock);
      requestAnimationFrame(() => layer.classList.add('is-ready'));
      // The old background stays underneath until this one has faded in (1.2s), then fades out:
      // it never leaves before the new picture is there, so the window does not dim in between.
      setTimeout(() => {
        for (const old of host.querySelectorAll(':scope > .ytmls-am-ambient')) {
          if (old === layer || old.classList.contains('is-leaving')) continue;
          if (old.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_PRECEDING) continue; // a newer one
          old.classList.add('is-leaving');
          setTimeout(() => { old.remove(); ambientLayers.delete(old); }, 1400);
        }
      }, 1250);
    };
    const whenIdle = typeof requestIdleCallback === 'function' ? fn => requestIdleCallback(fn, {timeout: 600}) : fn => setTimeout(fn, 0);
    image.onload = () => {
      // The picture is decoded away from the page's thread before it is drawn.
      const decoded = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve();
      decoded.then(() => whenIdle(paint));
    };
    // A picture that cannot load: drop the new layer and keep the one already showing.
    image.onerror = () => { layer.remove(); ambientLayers.delete(layer); };
    image.src = art;
  }
  // ---------- The cover crossfades when the song changes, like Apple Music ----------
  // A copy of the old picture is laid over the cover and fades out once the new one has loaded
  // (YouTube Music swaps the picture at once, and shows nothing while the new one loads).
  function crossfadeImage(img, oldSrc) {
    if (!img?.isConnected || !oldSrc || oldSrc === img.getAttribute('src') || ambientStill()) return;
    const host = img.parentElement;
    if (!host || !img.offsetWidth) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.querySelectorAll(':scope > .ytmls-cover-ghost').forEach(old => old.remove());
    const ghost = document.createElement('img');
    ghost.className = 'ytmls-cover-ghost';
    ghost.alt = ''; ghost.setAttribute('aria-hidden', 'true'); ghost.src = oldSrc;
    const style = getComputedStyle(img);
    Object.assign(ghost.style, {
      left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px`,
      borderRadius: style.borderRadius, objectFit: style.objectFit,
    });
    host.append(ghost);
    let done = false;
    const fade = () => {
      if (done) return; done = true;
      requestAnimationFrame(() => { ghost.classList.add('is-leaving'); setTimeout(() => ghost.remove(), 600); });
    };
    if (img.complete && img.naturalWidth) fade();
    else { img.addEventListener('load', fade, {once: true}); img.addEventListener('error', fade, {once: true}); setTimeout(fade, 1500); }
  }
  globalThis.ytmlsCrossfadeImage = crossfadeImage;
  let coverWatched = null, coverObserver = null;
  function watchCover() {
    const img = document.querySelector?.('ytmusic-player #song-image img');
    if (!img || img === coverWatched || typeof MutationObserver !== 'function') return;
    coverObserver ||= new MutationObserver(records => {
      for (const record of records) if (record.attributeName === 'src' && record.oldValue) crossfadeImage(record.target, record.oldValue);
    });
    coverObserver.disconnect();
    coverWatched = img;
    coverObserver.observe(img, {attributes: true, attributeFilter: ['src'], attributeOldValue: true});
  }
  function updateAmbient() {
    if (!options.ambient) { document.querySelectorAll('.ytmls-am-ambient').forEach(layer => layer.remove()); return; }
    const img = playerBar()?.querySelector('img.image, .thumbnail-image-wrapper img, img');
    const art = largeArtwork(img?.currentSrc || img?.src || '');
    // No picture for a moment (while the next song loads): keep the last one instead of flashing.
    if (!art) return;
    for (const host of ambientHosts()) placeAmbient(host, art);
  }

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
      setTimeout(() => { if (!shuffleOn()) transport.shuffle(); }, 1400);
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
        el.innerHTML = `${icon}<span>${label}</span>`;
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
  let peekByHover = false, peekHideTimer = 0, peekShowTimer = 0;
  function cancelPeekShow() { clearTimeout(peekShowTimer); peekShowTimer = 0; }
  function toggleSidePeek(force, byHover = false) {
    const on = typeof force === 'boolean' ? force : !root.classList.contains('ytmls-am-side-peek');
    peekByHover = on && byHover;
    clearTimeout(peekHideTimer);
    cancelPeekShow();
    root.classList.toggle('ytmls-am-side-peek', on);
  }
  function sidePeekPointer(event) {
    if (event.pointerType === 'touch' || !options.autohide || !root.classList.contains('ytmls-am') || document.fullscreenElement) return;
    const x = event.clientX, shown = root.classList.contains('ytmls-am-side-peek');
    if (!shown) {
      clearTimeout(peekHideTimer);
      peekHideTimer = 0;
      // At the very edge, below the toolbar, and still there a moment later.
      if (x <= 6 && event.clientY > (ui.lcd?.getBoundingClientRect().bottom || 64)) {
        // Still moving (more than a couple of pixels since the last event): wait for it to stop.
        if (Math.abs(event.movementX || 0) > 2 || Math.abs(event.movementY || 0) > 2) cancelPeekShow();
        if (!peekShowTimer) peekShowTimer = setTimeout(() => { peekShowTimer = 0; toggleSidePeek(true, true); }, PEEK_STILL_MS);
      } else cancelPeekShow();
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
  // The pointer left the window (to the other screen, say): no show on the way out, and one shown by
  // the edge goes away.
  document.addEventListener('mouseout', event => {
    if (event.relatedTarget) return;
    cancelPeekShow();
    const sidebar = document.querySelector('#ytmls-am .ytmls-am-sidebar');
    if (peekByHover && root.classList.contains('ytmls-am-side-peek') && !sidebar?.contains(document.activeElement)) toggleSidePeek(false);
  });
  addEventListener('blur', cancelPeekShow);
  document.addEventListener('pointerdown', event => {
    if (!root.classList.contains('ytmls-am-side-peek')) return;
    if (event.target?.closest?.('.ytmls-am-sidebar, ytmusic-menu-popup-renderer, tp-yt-iron-dropdown')) return;
    toggleSidePeek(false);
  }, true);
  let pageFitTimer = 0, pageMovingTimer = 0, shownBehind = null, behindOffTimer = 0;
  // While the Now Playing page opens or closes, the moving background's drift rests (and a new
  // background waits to be drawn), so the motion has the machine to itself.
  function markPageMoving() {
    root.classList.add('ytmls-am-page-moving');
    clearTimeout(pageMovingTimer);
    pageMovingTimer = setTimeout(() => root.classList.remove('ytmls-am-page-moving'), 700);
  }
  function fitPlayerPage() {
    const layout = layoutEl();
    const page = layout?.querySelector(':scope > ytmusic-player-page');
    if (!page) return;
    const open = active() && root.classList.contains('ytmls-am') && layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened');
    clearTimeout(pageFitTimer);
    if (open !== root.classList.contains('ytmls-am-page-open')) markPageMoving();
    root.classList.toggle('ytmls-am-page-open', open);
    // The page behind is switched off (apple-shell.css, .ytmls-am-behind-off) once the opening slide is
    // over, and back on the moment the page starts to close.
    if (!open) { clearTimeout(behindOffTimer); behindOffTimer = 0; root.classList.remove('ytmls-am-behind-off'); }
    else if (!root.classList.contains('ytmls-am-behind-off') && !behindOffTimer) {
      behindOffTimer = setTimeout(() => {
        behindOffTimer = 0;
        if (root.classList.contains('ytmls-am-page-open')) root.classList.add('ytmls-am-behind-off');
      }, 360);
    }
    // The page behind, as it was on screen: already laid out, so it needs no warming up later.
    if (!open) shownBehind = behindKey(behindPage());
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
  let prewarmedBehind = null, prewarmTimer = 0, prewarming = false;
  function behindPage() {
    return layoutEl()?.querySelector(':scope > #content, :scope > [slot="content"]') || null;
  }
  function behindKey(behind) {
    return behind?.querySelector('ytmusic-browse-response, ytmusic-search-page') || behind?.firstElementChild || null;
  }
  function schedulePrewarm() {
    if (prewarming || prewarmTimer || !root.classList.contains('ytmls-am-page-open')) return;
    const behind = behindPage(), key = behindKey(behind);
    if (!behind || !key || key === prewarmedBehind) return;
    if (key === shownBehind) { prewarmedBehind = key; return; }
    // Only at a quiet moment (see prewarmQuiet); refresh asks again every 700ms until there is one.
    if (!prewarmQuiet()) return;
    prewarmTimer = setTimeout(() => {
      prewarmTimer = 0;
      const idle = globalThis.requestIdleCallback || (fn => setTimeout(fn, 1));
      idle(prewarmBehind, {timeout: 4000});
    }, document.hidden ? 0 : 1500);
  }
  // Laying out a long page takes the browser a moment (some 0.2s for 1,000 songs), and while the
  // lyrics played that showed as a hitch. So it is done only when nobody is watching the motion: the
  // tab in the background (the layout is worked out all the same) or the song paused. Otherwise the
  // first close does it, as it would without the warm-up.
  const prewarmQuiet = () => document.hidden || root.classList.contains('ytmls-am-paused');
  document.addEventListener('visibilitychange', () => { if (document.hidden) schedulePrewarm(); });
  // Frames do not come in a background tab: the steps go on timers there.
  const prewarmStep = fn => document.hidden ? setTimeout(fn, 0) : requestAnimationFrame(fn);
  function prewarmBehind() {
    const behind = behindPage(), key = behindKey(behind);
    // Only while it is open and still, and the person is not in the middle of something on it.
    if (!behind || !key || key === prewarmedBehind || !root.classList.contains('ytmls-am-page-open') || root.classList.contains('ytmls-am-page-moving') || !prewarmQuiet()) return;
    prewarming = true;
    root.classList.add('ytmls-am-prewarm');
    prewarmStep(() => {
      let pictures = [];
      try {
        void behind.offsetHeight;
        pictures = [...behind.querySelectorAll('img')].filter(img => {
          if (!(img.currentSrc || img.src) || img.complete === false) return false;
          const r = img.getBoundingClientRect();
          return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        }).slice(0, 60);
      } catch (_) {}
      Promise.race([Promise.allSettled(pictures.map(img => img.decode?.())), new Promise(resolve => setTimeout(resolve, 1500))]).then(() => {
        // One painted frame with it laid out, then back out of the way.
        prewarmStep(() => prewarmStep(() => {
          root.classList.remove('ytmls-am-prewarm');
          prewarmedBehind = key;
          prewarming = false;
        }));
      });
    });
  }

  // What kind of page each browse page is, as attributes for apple-shell.css: an album or playlist
  // (it has a header: striped rows) or a library page (filter chips and no carousels). The CSS used
  // to ask this itself (ytmusic-browse-response:has(…) …), and then the browser restyled the whole
  // page, every row of a long playlist, whenever anything in it changed (the playing song's mark, a
  // hundred more songs loading in): some 16,000 parts at a time for 1,000 songs. Asked again every
  // couple of seconds at most; a page keeps its kind while it is open.
  const browseKindAt = new WeakMap();
  // A live list the browser keeps up to date (no walk over the page on each look).
  const browsePages = document.getElementsByTagName?.('ytmusic-browse-response') || [];
  function markBrowsePages() {
    const now = performance.now();
    for (const page of browsePages) {
      if (now - (browseKindAt.get(page) || -1e9) < 2000) continue;
      browseKindAt.set(page, now);
      const has = tag => page.getElementsByTagName(tag).length > 0;
      const header = has('ytmusic-responsive-header-renderer') || has('ytmusic-detail-header-renderer');
      const library = has('ytmusic-chip-cloud-renderer') && !has('ytmusic-carousel-shelf-renderer');
      if (page.hasAttribute('data-ytmls-header') !== header) page.toggleAttribute('data-ytmls-header', header);
      if (page.hasAttribute('data-ytmls-library') !== library) page.toggleAttribute('data-ytmls-library', library);
    }
  }

  function refreshMeasured() {
    if (!active()) {
      root.classList.remove('ytmls-am', 'ytmls-am-ambient-on', 'ytmls-am-compact', 'ytmls-am-no-side', 'ytmls-am-autohide', 'ytmls-am-side-peek');
      document.querySelectorAll('.ytmls-am-album-actions').forEach(box => box.remove());
      // Only the browser's fullscreen (the fullscreen lyrics): keep its moving background.
      if (settingsLoaded && wanted && extensionEnabled && document.fullscreenElement) updateAmbient();
      else document.querySelectorAll('.ytmls-am-ambient').forEach(layer => layer.remove());
      fitPlayerPage();
      document.querySelectorAll('.ytmls-am-native-hidden').forEach(el => el.classList.remove('ytmls-am-native-hidden')); document.querySelectorAll('.ytmls-am-album-row').forEach(el => el.classList.remove('ytmls-am-album-row'));
      if (queuePanel && !queuePanel.hidden) toggleQueuePanel(false);
      return;
    }
    const layout = measure();
    if (!layout) { root.classList.remove('ytmls-am'); return; }
    // While YouTube Music switches its side menu, for a moment neither the wide nor the narrow one
    // is there: keep the last width until the gap has lasted a while (no flash of a missing sidebar).
    const now = performance.now();
    if (layout.side < 40 && lastSide >= 40) {
      if (!sideGoneSince) sideGoneSince = now;
      if (now - sideGoneSince < 700) { layout.side = lastSide; setTimeout(queueRefresh, 120); }
    } else sideGoneSince = 0;
    lastSide = layout.side;
    schedulePrewarm();
    markBrowsePages();
    build();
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
    watchCover();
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

  chrome.storage.sync?.get({enabled: true}, stored => { extensionEnabled = stored.enabled !== false; queueRefresh(); });
  chrome.storage.local.get(defaults, stored => { wanted = stored.appleShellEnabled !== false; readOptions(stored); settingsLoaded = true; queueRefresh(); });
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
})();
