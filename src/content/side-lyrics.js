// ---------- 再生バーの歌詞ヒント ----------
// The lyric line at a time in the song, for the toolbar's progress bar tip (apple-shell.js reads it
// through ytmlsLyricAt below). (The lyrics panel on the right and the mini player were removed:
// they were little used, and the lyrics panel was heavy.)

// The lyric line sung at a time in the song (seconds), for the toolbar's progress bar tip
// (apple-shell.js): with this song's timing correction, only while these lyrics are the playing
// song's and timed. '' before the first line or when there is nothing to show; '♪' for an empty line.
globalThis.ytmlsLyricAt = (seconds, duration) => {
  if (!STATE.enabled || !STATE.hasSync || !STATE.lines.length || !Number.isFinite(seconds)) return '';
  const id = getAuthoritativeVideoId();
  if (STATE.displayedVideoId && id && String(STATE.displayedVideoId) !== String(id)) return '';
  const total = Number.isFinite(duration) && duration > 0 ? duration : getAuthoritativeDuration(getVideoElement());
  const time = Math.max(0, seconds + timingOffsetSeconds(seconds, total));
  const index = findCurrentLineIndex(time);
  if (index < 0) return '';
  const line = STATE.lines[index];
  const last = index === STATE.lines.length - 1;
  // Past the line's end: an instrumental gap (♪) before the next line, nothing after the last one.
  // Without an end time, the last line counts as over 15 s after it starts.
  const over =
    Number.isFinite(line.end) && line.end > line.time ? time > line.end + 0.5 : last && time > line.time + 15;
  if (over) return last ? '' : '♪';
  return editableLineText(line).replace(/\s+/g, ' ').trim() || '♪';
};
