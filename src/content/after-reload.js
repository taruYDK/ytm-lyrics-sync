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
function shownCoverUrl() {
  const img = document.querySelector('ytmusic-player #song-image img') || document.querySelector(YTM_BAR_COVER);
  return String(img?.src || '').slice(0, 500);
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
        repeat: globalThis.ytmlsAppleControls?.repeatMode?.() || '',
        // For reload-cover.js.
        cover: shownCoverUrl()
      })
    );
  } catch (_) {}
}
globalThis.addEventListener?.('pagehide', writeReloadNote);
globalThis.addEventListener?.('ytmls-page-changed', noteWatchedList, true);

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
  const root = document.documentElement;
  if (!note) {
    globalThis.ytmlsReloadCover?.leave();
    return;
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const STEP_MS = 40;
  const until = async (ready, ms) => {
    // Counted only while the page is looked at: a hidden tab (reloaded with the extension, from its own
    // page) is drawn by YouTube Music when it is opened again.
    // By the clock: on a busy page each wait takes longer than it was asked for.
    for (let left = ms; left > 0;) {
      const value = ready();
      if (value) return value;
      const from = performance.now();
      await wait(STEP_MS);
      if (!document.hidden) left -= Math.max(STEP_MS, Math.min(500, performance.now() - from));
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
  // It was paused: YouTube Music starts the song by itself, stopped here each time. Once all is back, a
  // start in a hidden tab is the earphones' or keyboard's.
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
    // The dictionary now, not only when the lyrics are there.
    if (note.pageOpen || note.fullscreen) warmJapaneseReadings();
    // Started before this script was here to hear it.
    stopIfPaused(getVideoElement());
    // Near its end: from the start is better than its last second.
    const target = note.duration && note.time > note.duration - 3 ? 0 : note.time;
    // Not on the Now Playing page: no song comes back by itself. (The player answers once it is built.)
    const started = location.pathname !== '/watch';
    if (started) {
      await until(() => touched || STATE.playerSnapshot, 3000);
      if (touched || getFreshPlayerSnapshot(3000)?.videoId) return;
      // The song opens the Now Playing page: out of sight (style.css), and closed again.
      if (!note.pageOpen) root.classList.add('ytmls-reopening');
      sendToPlayerBridge({type: 'play-song', payload: {videoId: note.videoId, list: note.list, time: target}});
    }
    const closed =
      started && !note.pageOpen
        ? closeReopenedPage(until, () => touched).then(() => root.classList.remove('ytmls-reopening'))
        : null;
    // Something else chosen before it came: nothing is put back any more, later on either.
    await until(() => {
      // An advertisement is for looking at (広告をスキップ).
      if (advertisementIsOn()) globalThis.ytmlsReloadCover?.leave();
      return touched || noteSongIsOn(note);
    }, RELOAD_GIVE_UP_MS);
    if (touched || !noteSongIsOn(note)) return;

    stopIfPaused(getVideoElement());
    const asked = performance.now();
    const seek = async () => {
      for (let i = 0; i < 4 && !touched && target > 2; i++) {
        const snap = noteSongIsOn(note);
        if (!snap || snap.currentTime > target - 2) break;
        requestPlayerSeek(note.videoId, target + (note.paused ? 0 : (performance.now() - asked) / 1000));
        await wait(700);
      }
      if (!note.paused && !touched && noteSongIsOn(note) && getVideoElement()?.paused)
        requestPlayerToggle(note.videoId);
    };
    const repeat = async () => {
      const controls = globalThis.ytmlsAppleControls;
      const modes = ['off', 'all', 'one'];
      for (let i = 0; i < 2 && !touched && modes.includes(note.repeat) && controls?.hasRepeat?.(); i++) {
        const now = controls.repeatMode();
        if (now === note.repeat) break;
        controls.transport.repeat();
        await until(() => controls.repeatMode() !== now, 900);
      }
    };
    const view = async () => {
      if (note.pageOpen && note.tab >= 0) await until(() => touched || getPlayerPageTabs()[note.tab], 1500);
      // Pressed again when it did not take (the page still being built).
      for (let i = 0; i < 3 && note.pageOpen && !touched && playerPageIsOpen(); i++) {
        if (!restoreReloadedTab(note.tab)) break;
        await until(() => touched || getSelectedPlayerTab() === getPlayerPageTabs()[note.tab], 300);
      }
      if (!note.pageOpen && !note.fullscreen) return;
      // With its lyrics, when they come soon.
      await until(() => !document.hidden && (STATE.lines.length || touched), 1500);
      if (note.fullscreen && !practiceFullscreen && !touched) openPracticeFullscreen('once');
      // The readings make the lines taller: they moved right after they were seen.
      await wait(STEP_MS);
      await until(() => touched || !lyricsReadingsBusy, 320);
      globalThis.ytmlsReloadCover?.leave();
    };
    await Promise.all([closed, seek(), repeat(), view()]);
    restored = true;
    if (note.paused) await until(() => touched, 1500);
  } finally {
    root.classList.remove('ytmls-reopening');
    globalThis.ytmlsReloadCover?.leave();
    document.removeEventListener('pointerdown', touch, true);
    document.removeEventListener('keydown', touch, true);
    document.removeEventListener('play', holdPaused, true);
    reloadNote = null;
  }
}
// The song started from here opens the Now Playing page: closed again, back to the page that was there.
async function closeReopenedPage(until, stop) {
  if (!(await until(() => stop() || playerPageIsOpen(), 4000)) || stop()) return;
  const bar = await until(ytmBar, 1500);
  const arrow = bar?.querySelector('.toggle-player-page-button');
  (arrow?.querySelector('button') || arrow || bar)?.click();
  await until(() => !playerPageIsOpen(), 1500);
}
// The tab that was chosen (次のコンテンツ still goes on to 歌詞 by itself where that setting is on).
function restoreReloadedTab(index) {
  const tab = getPlayerPageTabs()[index];
  if (!tab || tab === getSelectedPlayerTab()) return false;
  tab.click();
  return true;
}
