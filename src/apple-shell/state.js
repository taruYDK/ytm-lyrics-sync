'use strict';
const root = document.documentElement;
const defaults = {appleShellEnabled: true, appleAmbientEnabled: true, appleSideAutohide: true};
let wanted = true;
// Parts of the screen that can be switched off in the settings.
const options = {ambient: true, autohide: true};
function readOptions(stored) {
  if ('appleAmbientEnabled' in stored) options.ambient = stored.appleAmbientEnabled !== false;
  if ('appleSideAutohide' in stored) options.autohide = stored.appleSideAutohide !== false;
}
let settingsLoaded = false; // stay off until the saved switch is known (no flash when it is off)
let extensionEnabled = true;
let shell = null;
const ui = {};
let guideSignature = '';
let lastLayout = '';
// The progress loop waits on a timer (progressTimer), then a frame (progressFrame): two ids of two
// kinds, kept apart so each could be cancelled with its own call.
let progressFrame = 0;
let progressTimer = 0;
let inactiveCleaned = false;
let toolbarError = '';
let seeking = false;
let video = null;

// Written only when it changes (looked at every 0.7 s): saying the same again styled it anew.
const setHidden = (el, hidden) => {
  if (el.hidden !== hidden) el.hidden = hidden;
};

// The times change every second: inside the text already there (a new one has its whole line laid out again).
const setText = (el, text) => {
  const only = el.childNodes?.length === 1 ? el.firstChild : null;
  if (only?.nodeType === 3) only.data = text;
  else el.textContent = text;
};

const svg = (body, filled = false) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" ${filled ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;
// アニメーション off, or the system's reduced motion: the small motions of the toolbar are left out.
const motionStill = () =>
  root.classList.contains('ytmls-extra-motion-disabled') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICONS = {
  home: svg('<path d="M4 11 12 4.5 20 11v8a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>'),
  explore: svg('<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>'),
  library: svg('<path d="M5 4.5v15M9 4.5v15M13 5l4.5 14.5"/>'),
  samples: svg('<rect x="5.5" y="3.5" width="13" height="17" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>'),
  upgrade: svg('<path d="M12 3.5 14.4 9l5.6.5-4.3 3.7 1.3 5.6L12 15.9l-5 2.9 1.3-5.6L4 9.5 9.6 9z"/>'),
  liked: svg('<path d="M12 19.5s-7.5-4.4-7.5-9.7A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.2c0 5.3-7.5 9.7-7.5 9.7z"/>'),
  playlist: svg(
    '<path d="M4.5 6.5h11M4.5 11h11M4.5 15.5h6"/><circle cx="16.5" cy="17" r="2"/><path d="M18.5 17V9.5l2-.8"/>'
  ),
  item: svg('<circle cx="12" cy="12" r="3"/>'),
  search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/>'),
  sidebar: svg(
    '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/><path d="M5.8 8.5h1.6M5.8 11h1.6"/>'
  ),
  down: svg('<path d="m6 9.5 6 6 6-6"/>'),
  menu: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
  play: svg('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>', true),
  pause: svg(
    '<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>',
    true
  ),
  prev: svg(
    '<path d="M11.5 6.3v11.4a.6.6 0 0 1-1 .5L3.8 12.5a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5zm9 0v11.4a.6.6 0 0 1-1 .5l-6.7-5.7a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5z"/>',
    true
  ),
  next: svg(
    '<path d="M12.5 6.3v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1l-6.7-5.7a.6.6 0 0 0-1 .5zm-9 0v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1L4.5 5.8a.6.6 0 0 0-1 .5z"/>',
    true
  ),
  shuffle: svg(
    '<path d="M3.5 7h3.2c2 0 3.2 1 4.3 2.6l2 3c1 1.5 2.2 2.4 4.2 2.4h3.3M3.5 17h3.2c1.4 0 2.4-.5 3.3-1.4M14 8.4c.9-.9 1.9-1.4 3.2-1.4h3.3M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>'
  ),
  repeat: svg(
    '<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/>'
  ),
  // Repeat one: the same arrows with a small 1 in the middle, like Apple Music.
  repeatOne: svg(
    '<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/><path d="M10.9 10.5 12.5 9.3V14.7" stroke-width="1.8"/>'
  ),
  note: svg('<path d="M9 18V6.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  star: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>'),
  starFilled: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>', true),
  // The volume icon of the toolbar: the speaker, three waves and a slash, shown by the level
  // (apple-shell.css: the waves come and go, the slash is drawn in when muted).
  speakerWaves: svg(
    '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path class="ytmls-wave ytmls-wave-1" d="M15 10a2.8 2.8 0 0 1 0 4"/><path class="ytmls-wave ytmls-wave-2" d="M17.2 8a5.7 5.7 0 0 1 0 8"/><path class="ytmls-wave ytmls-wave-3" d="M19.4 6a8.6 8.6 0 0 1 0 12"/><path class="ytmls-slash" d="M3.5 4.5 20.5 19.5" pathLength="1"/>'
  ),
  account: svg('<circle cx="12" cy="9" r="3.5"/><path d="M5.5 19.5c1.2-3 3.7-4.5 6.5-4.5s5.3 1.5 6.5 4.5"/>')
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
  if (el) found.set(selector, el);
  else found.delete(selector);
  return el;
};
// The player bar: YouTube Music gives some visitors a newly built one (<ytmusic-miniplayer>, late 2026),
// where the same parts have other names. Every look into the bar names both.
const playerBar = () => q('ytmusic-player-bar') || q('ytmusic-miniplayer');
const BAR_TITLE = '.title, .ytmusicTrackInfoTitle';
const BAR_BYLINE = '.byline, .ytmusicTrackInfoByline';
const BAR_TIME = '.time-info, .ytMusicMiniPlayerTimeInfo';
const BAR_BUTTONS = {
  play: '#play-pause-button, .ytmusicPlayerControlsPlayPauseButton',
  prev: '.previous-button, .ytmusicPlayerControlsPreviousButton',
  next: '.next-button, .ytmusicPlayerControlsNextButton',
  shuffle: '.shuffle, .ytmusicPlayerControlsShuffleButton',
  repeat: '.repeat, .ytmusicPlayerControlsRepeatButton',
  page: '.toggle-player-page-button'
};
const layoutEl = () => q('ytmusic-app-layout');
function barButton(name) {
  const bar = playerBar();
  return bar ? bar.querySelector(BAR_BUTTONS[name]) : null;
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
      try {
        el.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true}));
      } catch (_) {}
    }, 600);
  }
  return true;
}
// ---------- shuffle / repeat state shown on our buttons ----------
function nativeLabel(el) {
  return el
    ? el.getAttribute('title') ||
        el.getAttribute('aria-label') ||
        el.querySelector?.('button')?.getAttribute('aria-label') ||
        ''
    : '';
}
// Repeat: off / all / one, from the player bar's mode attribute or the button's label
// (YouTube Music labels it with the current mode, e.g. リピートオフ / すべてリピート / 1 曲リピート).
function repeatMode() {
  const bar = playerBar();
  const attr = (bar?.getAttribute('repeat-mode') || bar?.getAttribute('repeat-mode_') || '').toUpperCase();
  if (attr === 'NONE' || attr === 'OFF') return 'off';
  if (attr === 'ALL') return 'all';
  if (attr === 'ONE') return 'one';
  const label = nativeLabel(barButton('repeat'));
  if (!label) return 'off';
  if (/1|one|１/i.test(label)) return 'one';
  if (/オフ|off|なし|無効/i.test(label)) return 'off';
  return 'all';
}
// Shuffle: on/off only if YouTube Music shows a pressed state; otherwise it is a one-time action.
function shuffleState() {
  const el = barButton('shuffle');
  const pressed = el?.getAttribute('aria-pressed') ?? el?.querySelector?.('button')?.getAttribute('aria-pressed');
  if (pressed === 'true' || pressed === 'false') return {toggle: true, on: pressed === 'true'};
  if (el?.classList.contains('active') || el?.hasAttribute('active')) return {toggle: true, on: true};
  return {toggle: false, on: false};
}
// How the shuffle button looks: its labels, pressed marks, classes and icon shape.
function shuffleSignature() {
  const el = barButton('shuffle');
  if (!el) return '';
  const inner = el.querySelector('button');
  const icon = el.querySelector('path');
  return [
    el.getAttribute('title'),
    el.getAttribute('aria-label'),
    el.getAttribute('aria-pressed'),
    el.getAttribute('class'),
    inner?.getAttribute('title'),
    inner?.getAttribute('aria-label'),
    inner?.getAttribute('aria-pressed'),
    icon?.getAttribute('d')
  ].join('|');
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
  if (ui.repeat.getAttribute('aria-label') !== repeatLabel) {
    ui.repeat.setAttribute('aria-label', repeatLabel);
  }
  const shuffleIsOn = shuffleOn();
  ui.shuffle.classList.toggle('is-active', shuffleIsOn);
  if (ui.shuffle.getAttribute('aria-pressed') !== String(shuffleIsOn)) {
    ui.shuffle.setAttribute('aria-pressed', String(shuffleIsOn));
  }
  const shuffleLabel = `シャッフル：${shuffleIsOn ? 'オン' : 'オフ'}`;
  if (ui.shuffle.getAttribute('aria-label') !== shuffleLabel) {
    ui.shuffle.setAttribute('aria-label', shuffleLabel);
  }
}
// What a press of a button should change: used to tell whether the click was taken.
function stateOf(el) {
  return el
    ? [
        el.getAttribute('title'),
        el.getAttribute('aria-label'),
        el.getAttribute('aria-pressed'),
        el.className,
        el.querySelector?.('button')?.getAttribute('aria-pressed'),
        el.querySelector?.('button')?.getAttribute('aria-label')
      ].join('|')
    : '';
}
function trackState() {
  const media = currentVideo();
  return [
    lastSnapshot.videoId,
    playerBar()?.querySelector(BAR_TITLE)?.textContent || '',
    media ? media.currentTime < 2 : ''
  ].join('|');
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
  const text = playerBar()?.querySelector(BAR_TIME)?.textContent || '';
  const parts = text.split('/').map(part => part.trim().split(':').map(Number));
  if (parts.length !== 2 || parts.some(p => !p.length || p.some(n => !Number.isFinite(n)))) return null;
  const seconds = p => p.reduce((sum, n) => sum * 60 + n, 0);
  return {time: seconds(parts[0]), duration: seconds(parts[1])};
}
function playbackPosition() {
  const now = performance.now();
  const age = now - lastSnapshot.at;
  if (
    age < 1000 &&
    Number.isFinite(lastSnapshot.time) &&
    Number.isFinite(lastSnapshot.duration) &&
    lastSnapshot.duration > 0
  ) {
    const ahead = lastSnapshot.state === 1 ? (Math.min(age, 250) / 1000) * lastSnapshot.rate : 0;
    let time = lastSnapshot.time + ahead;
    let duration = lastSnapshot.duration;
    const since = (now - songChange.at) / 1000;
    if (songChange.at && since < SONG_START_SECONDS) {
      const shown = ytmTimes();
      if (
        Number.isFinite(songChange.prevDuration) &&
        Math.abs(duration - songChange.prevDuration) < 0.5 &&
        shown &&
        shown.duration > 0 &&
        Math.abs(shown.duration - duration) > 1.5
      ) {
        duration = shown.duration;
      }
      // Where the previous song was last seen, or where it would be now had its clock gone on (the
      // player may give it stopped or still running).
      const oldClock =
        songChange.prevTime +
        (songChange.prevPlaying ? ((lastSnapshot.at - songChange.prevAt) / 1000) * songChange.prevRate : 0);
      const stale =
        Number.isFinite(songChange.prevTime) &&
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
  const fmt = n => (Number.isFinite(n) ? n.toFixed(1) : String(n));
  const fill = ui.progressFill?.style.transform || '-';
  return (
    `bar=${fill} shown=${ui.elapsed?.textContent || '-'}/${ui.remaining?.textContent || '-'} used=${fmt(pos.time)}/${fmt(pos.duration)} ` +
    `player=${fmt(lastSnapshot.time)}/${fmt(lastSnapshot.duration)} age=${Math.round(performance.now() - lastSnapshot.at)}ms state=${lastSnapshot.state} ` +
    `media=${fmt(Number(media?.currentTime))}/${fmt(Number(media?.duration))} mediaSame=${media === currentVideo()} ` +
    `ytm=${(playerBar()?.querySelector(BAR_TIME)?.textContent || '-').replace(/\s+/g, ' ').trim()} looping=${Boolean(progressFrame || progressTimer)} seeking=${seeking} error=${toolbarError || '-'}`
  );
};
function seekPlayback(time) {
  if (bridge && lastSnapshot.videoId && performance.now() - lastSnapshot.at < 1500) {
    bridge.send({type: 'seek', payload: {videoId: lastSnapshot.videoId, time: Math.max(0, time)}});
    songChange.at = 0; // a place chosen by hand is not the previous song's position
    // The next snapshot brings the new time; until then the bar stays where it was dropped.
    lastSnapshot.time = Math.max(0, time);
    lastSnapshot.at = performance.now();
  } else if (video) {
    video.currentTime = Math.max(0, time);
  }
}
function currentVideo() {
  return q('#movie_player video.html5-main-video') || q('ytmusic-player video') || q('video');
}
