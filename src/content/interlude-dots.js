// ---------- 間奏の点 ----------
// In a long break without singing, three dots light up one after another, so the last one is lit
// when the next line starts (like Apple Music). The dots are drawn by CSS (a pseudo-element of a
// lyrics row), so the readings, which rebuild a row's content, never remove them, and their room is
// kept from the start: nothing moves when they appear or go. Per frame only three numbers change, on
// the one row whose dots show.
//   gap-after: below the line sung before the break (it stays the current line during the break,
//              so the dots are bright and sharp with it)
//   gap-line:  an empty line of the lyrics ("♪"), in its place
//   gap-start: above the first line, before the singing starts
const INTERLUDE_MIN_SECONDS = 4.5;
const INTERLUDE_LINE_MIN_SECONDS = 3;
const INTERLUDE_OUT_SECONDS = 0.4; // the dots shrink away just before the next line
let interludeGapCache = {lines: null, gaps: []};

function isInterludeText(text) {
 return !String(text || '').replace(/[\s♪♫♬・･….\-~〜ー]+/gu, '');
}
// When the singing of a line ends: its last word's end when the lyrics have word timing, else a guess
// from its length (lines are rarely sung in under 3 seconds or held much over 6).
function interludeLineEnd(line) {
 const words = Array.isArray(line.words) ? line.words : [];
 const last = words[words.length - 1];
 if (last && Number.isFinite(last.end) && last.end > line.time) return last.end;
 const length = String(line.text || '').replace(/\s+/g, '').length;
 return line.time + Math.min(6, Math.max(3, length * 0.26));
}
function interludeGaps(lines = STATE.lines) {
 if (interludeGapCache.lines === lines) return interludeGapCache.gaps;
 const gaps = [];
 const timed = index => Number.isFinite(lines[index]?.time);
 const firstTimed = lines.findIndex((_, index) => timed(index));
 for (let j = 0; j < lines.length; j++) {
  if (!timed(j)) continue;
  const line = lines[j];
  if (isInterludeText(line.text) && !(line.words || []).some(word => !isInterludeText(word?.text))) {
   if (timed(j + 1) && lines[j + 1].time - line.time >= INTERLUDE_LINE_MIN_SECONDS) gaps.push({row: j, kind: 'line', start: line.time, end: lines[j + 1].time});
   continue;
  }
  // The first timed line: the break before the singing starts.
  if (j === firstTimed) {
   if (line.time >= INTERLUDE_MIN_SECONDS) gaps.push({row: j, kind: 'start', start: 0, end: line.time});
   continue;
  }
  const prev = lines[j - 1];
  if (!timed(j - 1) || isInterludeText(prev.text)) continue;
  const start = Math.min(interludeLineEnd(prev), line.time);
  if (line.time - start >= INTERLUDE_MIN_SECONDS) gaps.push({row: j - 1, kind: 'after', start, end: line.time});
 }
 interludeGapCache = {lines, gaps};
 return gaps;
}
// The rows of one lyrics view (the lyrics tab, the right panel, the fullscreen lyrics), with what was
// last written to them.
function interludeView() { return {rows: null, first: null, count: -1, lines: null, on: null, el: null, key: ''}; }
function updateInterludeDots(view, rows, time) {
 if (!rows) return;
 const lines = STATE.lines;
 const on = STATE.interludeDots !== false && STATE.hasSync && rows.length === lines.length;
 const gaps = on ? interludeGaps(lines) : [];
 // Mark the rows once per render (fresh rows have no marks; the marks keep the dots' room).
 if (view.first !== rows[0] || view.count !== rows.length || view.lines !== lines || view.on !== on) {
  view.first = rows[0]; view.count = rows.length; view.lines = lines; view.on = on; view.el = null; view.key = '';
  for (const row of rows) row.classList.remove('ytmls-gap-after', 'ytmls-gap-line', 'ytmls-gap-start', 'ytmls-gap-on');
  for (const gap of gaps) rows[gap.row]?.classList.add(`ytmls-gap-${gap.kind}`);
 }
 const gap = Number.isFinite(time) ? gaps.find(item => time >= item.start && time < item.end) : null;
 const el = gap ? rows[gap.row] : null;
 if (el !== view.el) {
  view.el?.classList.remove('ytmls-gap-on');
  el?.classList.add('ytmls-gap-on');
  view.el = el; view.key = '';
 }
 if (!gap || !el) return;
 const progress = (time - gap.start) / (gap.end - gap.start);
 const fill = k => Math.min(1, Math.max(0, progress * 3 - k)).toFixed(2);
 const out = Math.min(1, Math.max(0, (gap.end - time) / INTERLUDE_OUT_SECONDS)).toFixed(2);
 const key = `${fill(0)}|${fill(1)}|${fill(2)}|${out}`;
 if (key === view.key) return;
 view.key = key;
 el.style.setProperty('--ytmls-gap-1', fill(0));
 el.style.setProperty('--ytmls-gap-2', fill(1));
 el.style.setProperty('--ytmls-gap-3', fill(2));
 el.style.setProperty('--ytmls-gap-out', out);
}
function interludeDiagnostics() {
 const gaps = STATE.hasSync ? interludeGaps(STATE.lines) : [];
 return `on=${STATE.interludeDots !== false} gaps=${gaps.length} ${gaps.slice(0, 6).map(gap => `${gap.kind}@${gap.start.toFixed(1)}-${gap.end.toFixed(1)}`).join(' ')}`;
}
const interludeTabView = interludeView();
const interludeFullView = interludeView();
const interludeSideView = interludeView();
