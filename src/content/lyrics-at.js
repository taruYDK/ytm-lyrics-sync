// ---------- The lyrics at a place in the song (for the progress bars) ----------
// The toolbar's progress bar (apple-shell.js, another script of the extension) and the fullscreen
// lyrics' bar show, under the pointer, the line sung at that time, and mark where each line starts.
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
// Where the lines start, as parts of the song (0–1), for marks on a bar.
function lyricsLineMarks(duration) {
 const total = Number(duration);
 if (!STATE.enabled || !STATE.hasSync || !Number.isFinite(total) || total <= 0) return [];
 if (String(STATE.displayedVideoId || '') !== String(getAuthoritativeVideoId() || '')) return [];
 const marks = [];
 for (const line of STATE.lines) {
  if (!Number.isFinite(line?.time) || !String(editableLineText(line) || '').trim()) continue;
  const ratio = playbackTimeForLyricsTime(line.time, total) / total;
  if (ratio > 0.002 && ratio < 0.998) marks.push(ratio);
 }
 return marks;
}
// Changes when the marks would: another song, other lyrics or another timing offset.
function lyricsMarksSignature() {
 if (!STATE.hasSync || !STATE.lines.length) return '';
 const offset = typeof timingOffsetSeconds === 'function' ? timingOffsetSeconds(0) : 0;
 return `${STATE.displayedVideoId}|${STATE.lines.length}|${STATE.lines[0]?.time}|${offset}|${JSON.stringify((STATE.trackTimingOffsets || {})[STATE.displayedVideoId] || null)}`;
}
// Draws the marks into a bar's track (a layer of thin ticks), only when they change.
function renderLyricsMarks(track, duration) {
 if (!track) return;
 const signature = `${lyricsMarksSignature()}|${Math.round(Number(duration) || 0)}`;
 if (track.dataset.lyricsMarks === signature) return;
 track.dataset.lyricsMarks = signature;
 track.querySelector(':scope > .ytmls-lyrics-marks')?.remove();
 const marks = lyricsLineMarks(duration);
 if (!marks.length) return;
 const layer = document.createElement('span');
 layer.className = 'ytmls-lyrics-marks'; layer.setAttribute('aria-hidden', 'true');
 for (const ratio of marks) { const tick = document.createElement('i'); tick.style.left = `${(ratio * 100).toFixed(3)}%`; layer.append(tick); }
 track.append(layer);
}
globalThis.ytmlsLyricsAt = Object.freeze({lineAt: lyricsLineAtPlayback, renderMarks: renderLyricsMarks});
