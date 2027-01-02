// ---------- 長い曲：前に止めた所から続きを聴く ----------
// Songs of 10 minutes or more (medleys, live recordings): where each was left is kept on this computer, and
// the next time it starts a small 「12:30 から続ける」 stands over the lyrics for its first seconds. Not
// pressed, the song plays from its start as always.
const LONG_SONGS_KEY = 'ytmlsLongSongPlaces';
const LONG_SONGS_MAX = 50;
const LONG_SONG_SECONDS = 600;
const LONG_SONG_OFFER_SECONDS = 20;
let longSong = null; // {id, kept, pop}

// Worth going on from: not its first minute, nor its end.
const isLongSongPlace = (time, duration) => time >= 60 && time < duration - 30;

async function changeLongSongPlaces(id, time) {
  const places = (await readLongSongPlaces()) || {};
  delete places[id];
  if (time) places[id] = Math.floor(time);
  const last = Object.entries(places).slice(-LONG_SONGS_MAX);
  await chrome.storage.local.set({[LONG_SONGS_KEY]: Object.fromEntries(last)});
}
async function readLongSongPlaces() {
  return (await chrome.storage.local.get({[LONG_SONGS_KEY]: {}}))[LONG_SONGS_KEY];
}
function dropLongSongOffer() {
  if (longSong?.pop) leaveLyricsPop(longSong.pop);
  if (longSong) longSong.pop = null;
}
async function offerLongSongPlace(song) {
  const place = (await readLongSongPlaces())?.[song.id];
  const snap = getFreshPlayerSnapshot(3000);
  if (longSong !== song || snap?.videoId !== song.id || snap.currentTime > LONG_SONG_OFFER_SECONDS) return;
  // On its way back to its place by itself (skip-back.js).
  if (skippingBackTo === song.id) return;
  if (!isLongSongPlace(place, snap.duration)) return;
  const pop = document.createElement('div');
  pop.className = 'ytmls-saved-pop ytmls-resume-pop';
  pop.setAttribute('role', 'status');
  const go = document.createElement('button');
  go.type = 'button';
  // ▶ in a ring that is filled as far as the song was heard.
  const heard = Math.round((place / snap.duration) * 100);
  go.innerHTML =
    '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14"/>' +
    `<circle class="ytmls-resume-heard" cx="16" cy="16" r="14" pathLength="100" stroke-dasharray="${heard} 100"/>` +
    '<path d="M13 10.6v10.8l8.6-5.4z"/></svg>' +
    `<span><b>${fullscreenNowTime(place)}</b> から続ける</span>`;
  go.addEventListener('click', () => {
    dropLongSongOffer();
    requestPlayerSeek(song.id, place);
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ytmls-resume-close';
  close.setAttribute('aria-label', '閉じる');
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
  close.addEventListener('click', dropLongSongOffer);
  pop.append(go, close);
  song.pop = pop;
  placeLongSongOffer();
}
// Above the first line, wherever that is by now: the fullscreen view opens and closes, the page too.
function placeLongSongOffer() {
  if (longSong?.pop) showLyricsPop(longSong.pop, 6);
}
// With the song's own clock: it is heard in a hidden tab as well.
function keepLongSongPlace(event) {
  if (!runtimeAvailable()) return;
  if (!STATE.enabled) dropLongSongOffer();
  const snap = STATE.enabled && !advertisementIsOn() ? getFreshPlayerSnapshot(3000) : null;
  if (!snap?.videoId || !(snap.duration > 0)) return;
  const {videoId: id, duration, currentTime: time} = snap;
  if (longSong?.id !== id) {
    dropLongSongOffer();
    longSong = duration >= LONG_SONG_SECONDS ? {id, kept: null, pop: null} : null;
    // (After a reload it goes back to its place by itself.)
    if (longSong && !reloadNote && time <= LONG_SONG_OFFER_SECONDS) {
      offerLongSongPlace(longSong).catch(() => {});
    }
  }
  if (!longSong) return;
  if (time > LONG_SONG_OFFER_SECONDS) dropLongSongOffer();
  else placeLongSongOffer();
  const place = isLongSongPlace(time, duration) ? time : 0;
  // Its first minute leaves the last place as it is; its end forgets it.
  if (!place && time < duration - 30) return;
  const now = event.type === 'pause' || event.type === 'pagehide';
  if (place === longSong.kept || (place && longSong.kept && Math.abs(place - longSong.kept) < (now ? 1 : 10))) return;
  longSong.kept = place;
  changeLongSongPlaces(id, place).catch(() => {});
}
function startLongSongs() {
  for (const type of ['timeupdate', 'pause']) document.addEventListener(type, keepLongSongPlace, true);
  window.addEventListener('pagehide', keepLongSongPlace);
}
