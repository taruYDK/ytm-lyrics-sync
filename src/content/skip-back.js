// ---------- 間違えて次へを押したとき：元の所から続ける ----------
// 次へ pressed in the middle of a song, and 前へ within a few seconds: back to that song at once, and to where
// it was, not to its start. Told by the Mac-style screen's buttons (apple-shell controls.js).
const SKIP_BACK_MS = 10_000;
const SKIP_BACK_FROM = 5; // seconds: before this the start is as good (and YouTube Music's own 前へ goes back a song)
let skippedSong = null; // {id, title, time, at}
let skipBackTimer = 0;
let skippingBackTo = '';
function endSkipBack() {
  clearInterval(skipBackTimer);
  skippingBackTo = '';
}

function freshSkippedSong() {
  if (skippedSong && performance.now() - skippedSong.at > SKIP_BACK_MS) skippedSong = null;
  return skippedSong;
}
globalThis.ytmlsNoteSkip = () => {
  endSkipBack();
  const snap = STATE.enabled ? getFreshPlayerSnapshot(1500) : null;
  if (!snap?.videoId || advertisementIsOn()) return;
  const {videoId: id, title, currentTime: time, duration} = snap;
  if (time > SKIP_BACK_FROM && time < duration - SKIP_BACK_FROM) {
    skippedSong = {id, title, time, at: performance.now()};
  }
  // (Pressed on through songs hardly begun: the one that was listened to is kept.)
};
// For the card over 前へ: where the song before would go on from.
globalThis.ytmlsSkipBackPlace = title => {
  const song = freshSkippedSong();
  return song && song.title === title ? song.time : 0;
};
// Just before 前へ is pressed.
globalThis.ytmlsSkipBack = () => {
  endSkipBack();
  const song = freshSkippedSong();
  const snap = song && getFreshPlayerSnapshot(1500);
  if (!snap?.videoId) return;
  if (snap.videoId === song.id) {
    skippedSong = null;
    return;
  }
  // YouTube Music's 前へ goes to the song's own start once it has played for five seconds.
  if (snap.currentTime > SKIP_BACK_FROM) requestPlayerSeek(snap.videoId, 0);
  const left = snap.videoId;
  skippingBackTo = song.id;
  const from = performance.now();
  let asked = 0;
  skipBackTimer = setInterval(() => {
    const now = performance.now();
    const is = getFreshPlayerSnapshot(1500);
    const wrong = is?.videoId && is.videoId !== left && is.videoId !== song.id;
    if (now - from > 6000 || wrong || !STATE.enabled) {
      endSkipBack();
      return;
    }
    if (is?.videoId !== song.id || !(is.duration > 0) || advertisementIsOn()) return;
    skippedSong = null;
    // There: the lyrics follow at once (a time this far on is otherwise held for the last song's).
    if (asked && is.currentTime > song.time - 2) {
      resumeTrackingAfterLyricsSeek();
      endSkipBack();
      return;
    }
    // Asked too early, a song just beginning may not hear it.
    if (now - asked < 500) return;
    asked = now;
    requestPlayerSeek(song.id, song.time);
  }, 50);
};
