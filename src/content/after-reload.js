// ---------- 更新（再読み込み）の前と同じ状態に戻す ----------
// YouTube Music forgets where it was when the page is reloaded: on the Now Playing page the song starts
// from 0:00, on any other page there is no song at all. What was there is noted as the page goes away
// (sessionStorage: this tab only, gone with it) and put back after a reload, and only after a reload:
// a page opened anew, or gone back to, starts as YouTube Music has it.
const RELOAD_NOTE = 'ytmlsBeforeReload';
const RELOAD_NOTE_MS = 2 * 60 * 1000;
// Long enough for the advertisements before the song.
const RELOAD_GIVE_UP_MS = 3 * 60 * 1000;
let reloadNote = takeReloadNote();
// The list the song plays from: only the Now Playing page's address says it.
let watchedList = '';

function takeReloadNote() {
  try {
    const note = JSON.parse(sessionStorage.getItem(RELOAD_NOTE) || 'null');
    sessionStorage.removeItem(RELOAD_NOTE);
    const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    if (!reloaded || !/^[\w-]{11}$/.test(note?.videoId || '') || Date.now() - note.at > RELOAD_NOTE_MS) return null;
    return note;
  } catch (_) {
    return null;
  }
}
function noteWatchedList() {
  if (location.pathname === '/watch') watchedList = new URLSearchParams(location.search).get('list') || '';
}
function playerPageIsOpen() {
  return Boolean(document.querySelector('ytmusic-app-layout')?.hasAttribute('player-page-open'));
}
function writeReloadNote() {
  // Reloaded again before everything was back: what it was before the first time.
  if (reloadNote) {
    try {
      sessionStorage.setItem(RELOAD_NOTE, JSON.stringify({...reloadNote, at: Date.now()}));
    } catch (_) {}
    return;
  }
  if (!STATE.enabled) return;
  const videoId = getAuthoritativeVideoId();
  if (!videoId || !practiceHasSong()) return;
  noteWatchedList();
  const media = getVideoElement();
  const tabs = getPlayerPageTabs();
  try {
    sessionStorage.setItem(
      RELOAD_NOTE,
      JSON.stringify({
        at: Date.now(),
        videoId,
        list: watchedList,
        time: getAuthoritativePlaybackTime(media) || 0,
        duration: getAuthoritativeDuration(media) || 0,
        paused: media ? media.paused : true,
        pageOpen: playerPageIsOpen(),
        tab: tabs.indexOf(getSelectedPlayerTab()),
        fullscreen: Boolean(practiceFullscreen && !practiceFullscreen.inert),
        repeat: globalThis.ytmlsAppleControls?.repeatMode?.() || ''
      })
    );
  } catch (_) {}
}
globalThis.addEventListener?.('pagehide', writeReloadNote);
globalThis.addEventListener?.('yt-navigate-finish', noteWatchedList, true);

// The song on again (its id and length: not an advertisement before it, nor another song).
function noteSongIsOn(note) {
  // (A hidden tab's news comes only about once a second.)
  const snap = getFreshPlayerSnapshot(3000);
  if (snap?.videoId !== note.videoId || !(snap.duration > 0)) return null;
  return !note.duration || Math.abs(snap.duration - note.duration) < 3 ? snap : null;
}

const advertisementIsOn = () =>
  Boolean(document.querySelector('ytmusic-player')?.hasAttribute('is-advertisement-playing'));

async function restoreAfterReload() {
  const note = reloadNote;
  if (!note) return;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (ready, ms) => {
    // Counted only while the page is looked at: a hidden tab (reloaded with the extension, from its own
    // page) is drawn by YouTube Music when it is opened again.
    for (let left = ms; left > 0; left -= document.hidden ? 0 : 120) {
      const value = ready();
      if (value) return value;
      await wait(120);
    }
    return null;
  };
  // Pressed anything meanwhile: play, pause and the place in the song are the person's again (not
  // 広告をスキップ and the like, nor Ctrl+R itself still held down).
  let touched = false;
  const touch = event => {
    if (!event.isTrusted || advertisementIsOn()) return;
    if (event.type === 'keydown' && (event.repeat || event.ctrlKey || event.metaKey || event.key === 'F5')) return;
    touched = true;
  };
  // It was paused: YouTube Music starts the song by itself, stopped here each time. Once all is back, a start in a hidden tab is the earphones' or keyboard's.
  let restored = false;
  const stopIfPaused = media => {
    if (note.paused && !touched && !advertisementIsOn() && media && !media.paused) media.pause();
  };
  const holdPaused = event => {
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (restored && document.hidden) touched = true;
    else stopIfPaused(event.target);
  };
  document.addEventListener('pointerdown', touch, true);
  document.addEventListener('keydown', touch, true);
  document.addEventListener('play', holdPaused, true);
  try {
    await until(() => STATE.settingsLoaded && document.querySelector('ytmusic-player-page'), 20000);
    if (!STATE.enabled) return;
    // Started before this script was here to hear it.
    stopIfPaused(getVideoElement());
    // Not on the Now Playing page: no song comes back by itself.
    const started = location.pathname !== '/watch';
    if (started) {
      await wait(1200);
      if (touched || getFreshPlayerSnapshot(3000)?.videoId) return;
      sendToPlayerBridge({type: 'play-song', payload: {videoId: note.videoId, list: note.list}});
    }
    // Something else chosen before it came: nothing is put back any more, later on either.
    await until(() => touched || noteSongIsOn(note), RELOAD_GIVE_UP_MS);
    if (touched || !noteSongIsOn(note)) return;
    if (started && !note.pageOpen && !touched) await closeReopenedPage(until);

    stopIfPaused(getVideoElement());
    // Near its end: from the start is better than its last second.
    const target = note.duration && note.time > note.duration - 3 ? 0 : note.time;
    const asked = performance.now();
    for (let i = 0; i < 4 && !touched && target > 2; i++) {
      const snap = noteSongIsOn(note);
      if (!snap || snap.currentTime > target - 2) break;
      requestPlayerSeek(note.videoId, target + (note.paused ? 0 : (performance.now() - asked) / 1000));
      await wait(700);
    }
    if (!note.paused && !touched && noteSongIsOn(note) && getVideoElement()?.paused) requestPlayerToggle(note.videoId);

    const controls = globalThis.ytmlsAppleControls;
    const modes = ['off', 'all', 'one'];
    for (let i = 0; i < 2 && modes.includes(note.repeat) && controls?.hasRepeat?.(); i++) {
      if (controls.repeatMode() === note.repeat) break;
      controls.transport.repeat();
      await wait(900);
    }
    restored = true;
    if (note.pageOpen && playerPageIsOpen()) restoreReloadedTab(note.tab);
    if (note.fullscreen && !practiceFullscreen && !touched) {
      // With its lyrics, when they come soon.
      await until(() => !document.hidden && (STATE.lines.length || touched), 4000);
      if (!touched && !practiceFullscreen) openPracticeFullscreen();
    }
    if (note.paused) await until(() => touched, 1500);
  } finally {
    document.removeEventListener('pointerdown', touch, true);
    document.removeEventListener('keydown', touch, true);
    document.removeEventListener('play', holdPaused, true);
    reloadNote = null;
  }
}
// The song started from here opens the Now Playing page: closed again, back to the page that was there.
async function closeReopenedPage(until) {
  if (!(await until(playerPageIsOpen, 1500))) return;
  const bar = ytmBar();
  const arrow = bar?.querySelector('.toggle-player-page-button');
  (arrow?.querySelector('button') || arrow || bar)?.click();
  await until(() => !playerPageIsOpen(), 1500);
}
// The tab that was chosen (次のコンテンツ still goes on to 歌詞 by itself where that setting is on).
function restoreReloadedTab(index) {
  const tabs = getPlayerPageTabs();
  const tab = tabs[index];
  if (!tab || tab === getSelectedPlayerTab()) return;
  tab.click();
}
