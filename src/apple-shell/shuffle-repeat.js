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
  // (The extension's own shuffle mode is retired; kept false so nothing picks at random.)
  const shuffleMode = false;
  function shuffleOn() {
    return ytmShuffleOn();
  }
  // YouTube Music's own shuffle button state (the toolbar's shuffle, and an album's shuffle fallback).
  function ytmShuffleOn() {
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
    }
    // Without a recent player sample nothing is moved: the media element can still be the
    // previous song's, and its clock can count the songs played before in it.
  }
  function currentVideo() {
    return q('#movie_player video.html5-main-video') || q('ytmusic-player video') || q('video');
  }

