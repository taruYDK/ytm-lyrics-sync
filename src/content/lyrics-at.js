// ---------- The lyrics at a place in the song (for the progress bars) ----------
// The toolbar's progress bar (apple-shell.js, another script of the extension) and the fullscreen
// lyrics' bar show, under the pointer, the line sung at that time. (Marks on the bar where each
// line starts were tried and dropped: the bar looked dotted.)
// Times here are the player's; the song's timing offset turns them into lyrics times.
function lyricsLineAtPlayback(seconds) {
 const time = Number(seconds);
 if (!STATE.enabled || !STATE.hasSync || !STATE.lines.length || !Number.isFinite(time)) return '';
 if (String(STATE.displayedVideoId || '') !== String(getAuthoritativeVideoId() || '')) return '';
 const duration = getAuthoritativeDuration(getVideoElement());
 const lyricsTime = time + timingOffsetSeconds(time, duration);
 let lo = 0, hi = STATE.lines.length - 1, found = -1;
 while (lo <= hi) {
  const mid = (lo + hi) >> 1, t = STATE.lines[mid]?.time;
  if (t == null || t > lyricsTime) hi = mid - 1; else { found = mid; lo = mid + 1; }
 }
 if (found < 0) return '';
 const line = STATE.lines[found];
 // Well past the line's end with nothing after it yet: an instrumental part.
 if (Number.isFinite(line.end) && lyricsTime > line.end + 2) return '♪';
 return String(editableLineText(line) || '').trim() || '♪';
}
globalThis.ytmlsLyricsAt = Object.freeze({lineAt: lyricsLineAtPlayback});
