// ---------- Line repeat (その他 → 再生・同期 → 今の行をくり返す) ----------
// Plays the current lyrics line again and again, for practice or catching a word. 「次の行まで
// 広げる」 adds the following lines one at a time (an A-B repeat over whole lines). Seeking
// somewhere else, a new song or new lyrics end it. Times are the lyrics' own (the song's timing
// offset is taken into account when seeking, as a click on a line does).
let lineLoop = null; // {videoId, lines, from, to, seekAt}
let lineLoopTimer = 0;

function lineLoopBounds(loop = lineLoop) {
 if (!loop) return null;
 const media = getVideoElement(), duration = getAuthoritativeDuration(media);
 const startLyrics = loop.lines[loop.from]?.time;
 if (!Number.isFinite(startLyrics)) return null;
 // The end: where the next line after the range begins, else the song's end.
 let endLyrics = null;
 for (let i = loop.to + 1; i < loop.lines.length; i++) if (Number.isFinite(loop.lines[i]?.time) && loop.lines[i].time > startLyrics) { endLyrics = loop.lines[i].time; break; }
 const start = playbackTimeForLyricsTime(startLyrics, duration);
 let end = endLyrics == null ? (Number.isFinite(duration) ? duration - 0.25 : NaN) : playbackTimeForLyricsTime(endLyrics, duration);
 if (!Number.isFinite(end) || end <= start + 0.3) end = start + 0.3;
 return {start, end};
}
function lineLoopValid() {
 return Boolean(lineLoop && lineLoop.lines === STATE.lines && lineLoop.videoId === String(getAuthoritativeVideoId() || '') && STATE.enabled);
}
// index: a line to repeat (a line's quick action), else the line being sung. With an index the
// caller seeks there first; seekAt keeps checkLineLoop from ending it before that seek lands.
function startLineLoop(index = STATE.currentIndex) {
 const fromAction = arguments.length > 0;
 const id = String(getAuthoritativeVideoId() || '');
 // The lines on screen must be this song's (just after a song change they can still be the last one's).
 if (STATE.displayedVideoId && String(STATE.displayedVideoId) !== id) return false;
 if (!id || !STATE.hasSync || index < 0 || !Number.isFinite(STATE.lines[index]?.time)) return false;
 // seekAt: when the last seek was asked for (the checks wait 450ms after it). Started from a line
 // action, that seek is the caller's, made now.
 lineLoop = {videoId: id, lines: STATE.lines, from: index, to: index, seekAt: fromAction ? performance.now() : 0};
 clearInterval(lineLoopTimer);
 lineLoopTimer = setInterval(checkLineLoop, 100);
 updateLineLoopUi();
 return true;
}
function extendLineLoop() {
 if (!lineLoopValid()) return;
 let next = lineLoop.to + 1;
 while (next < lineLoop.lines.length && !Number.isFinite(lineLoop.lines[next]?.time)) next++;
 if (next >= lineLoop.lines.length) return;
 lineLoop.to = next;
 updateLineLoopUi();
}
function stopLineLoop() {
 lineLoop = null;
 clearInterval(lineLoopTimer); lineLoopTimer = 0;
 updateLineLoopUi();
}
function checkLineLoop() {
 if (!lineLoopValid()) { stopLineLoop(); return; }
 const media = getVideoElement();
 if (!media || media.paused) return;
 // Just after our own seek the clock can still read the old place.
 if (performance.now() - lineLoop.seekAt < 450) return;
 const bounds = lineLoopBounds(), time = getAuthoritativePlaybackTime(media);
 if (!bounds || !Number.isFinite(time)) return;
 // Moved away by hand (a seek before the range or well past it): the repeat ends.
 if (time < bounds.start - 1.5 || time > bounds.end + 2) { stopLineLoop(); return; }
 if (time >= bounds.end - 0.06) {
  lineLoop.seekAt = performance.now();
  requestPlayerSeek(lineLoop.videoId, bounds.start);
 }
}
function updateLineLoopUi() {
 const active = lineLoopValid();
 // The repeated lines: marked in the lyrics panel and in the fullscreen lyrics.
 const lists = [listEl, typeof practiceFullscreen !== 'undefined' ? practiceFullscreen?.querySelector('.ytmls-full-list') : null].filter(Boolean);
 for (const list of lists) {
  const rows = list.children;
  for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('ytmls-loop-line', active && i >= lineLoop.from && i <= lineLoop.to);
 }
 const group = lyricsToolsEl?.querySelector('#ytmls-playback-menu');
 const toggle = group?.querySelector('#ytmls-line-loop'), extend = group?.querySelector('#ytmls-line-loop-extend');
 if (toggle) {
  const lines = active ? lineLoop.to - lineLoop.from + 1 : 0;
  setTextIfChanged(toggle, active ? `くり返しを止める（${lines}行）` : '今の行をくり返す');
  setAttrIfChanged(toggle, 'aria-pressed', String(active));
  setPropIfChanged(toggle, 'disabled', !active && !(STATE.hasSync && STATE.trackingEnabled && STATE.currentIndex >= 0));
 }
 if (extend) {
  extend.hidden = !active; // (liquid-glass.css makes [hidden] win over the menu rows' display)
  setPropIfChanged(extend, 'disabled', !active || lineLoop.to >= lineLoop.lines.length - 1);
 }
}
function ensureLineLoopControl() {
 const group = lyricsToolsEl?.querySelector('#ytmls-playback-menu');
 if (!group) return;
 if (!group.querySelector('#ytmls-line-loop')) {
  const toggle = practiceButton(group, '今の行をくり返す', () => { if (lineLoopValid()) stopLineLoop(); else startLineLoop(); });
  toggle.id = 'ytmls-line-loop'; toggle.dataset.icon = 'repeat';
  toggle.setAttribute('aria-description', '歌っている行を何度も再生します。ほかの場所へ移動すると止まります');
  const extend = practiceButton(group, '次の行まで広げる', extendLineLoop);
  extend.id = 'ytmls-line-loop-extend'; extend.dataset.icon = 'plus'; extend.hidden = true;
 }
 if (lineLoop && !lineLoopValid()) stopLineLoop();
 else updateLineLoopUi();
}
