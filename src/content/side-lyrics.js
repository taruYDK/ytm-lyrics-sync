// ---------- Mac 風：右側の歌詞パネルとミニプレーヤー ----------
// Both read the lyrics already loaded (STATE.lines) and work out the current line themselves, so
// they keep going whether or not YouTube Music's Now Playing page (and its lyrics tab) is open.
// apple-shell.js opens them (toolbar buttons and shortcuts) through globalThis.ytmlsSideLyrics /
// globalThis.ytmlsMiniPlayer.

// The playback time on the lyrics' clock (with the timing offset), or NaN when it cannot be used.
function liveLyricsTime() {
 if (!STATE.enabled || !STATE.hasSync || !STATE.lines.length) return NaN;
 const id = getAuthoritativeVideoId();
 if (STATE.displayedVideoId && id && STATE.displayedVideoId !== id) return NaN;
 const media = getVideoElement();
 const time = getAuthoritativePlaybackTime(media);
 if (!Number.isFinite(time)) return NaN;
 return Math.max(0, time + timingOffsetSeconds(time, getAuthoritativeDuration(media)));
}
function liveLyricsIndex() {
 const time = liveLyricsTime();
 return Number.isFinite(time) ? findCurrentLineIndex(time) : -1;
}
// Word-by-word light in the current line, like the lyrics panel: words already sung are lit, the
// word being sung fills from left to right (--ytmls-word-progress). Only the current line's words
// are touched, and only when something changed.
function sideLyricsWordProgress(row, line, time) {
 const words = Array.isArray(line?.words) ? line.words : null;
 const spans = row?.querySelectorAll('.ytmls-word');
 if (!words?.length || !spans?.length || spans.length !== words.length || !Number.isFinite(time)) return false;
 let current = -1;
 for (let i = 0; i < words.length; i++) {
  const start = Number(words[i]?.time);
  if (Number.isFinite(start) && start <= time) current = i;
  else if (Number.isFinite(start) && start > time) break;
 }
 let progress = 0;
 if (current >= 0) {
  const start = Number(words[current].time), next = Number(words[current + 1]?.time);
  let end = Number(words[current].end);
  if (!Number.isFinite(end) || end <= start) end = Number.isFinite(next) && next > start ? next : (Number.isFinite(line.end) && line.end > start ? Number(line.end) : start + .65);
  progress = Math.max(0, Math.min(1, (time - start) / Math.max(.08, end - start)));
 }
 spans.forEach((span, i) => {
  const sung = i < current || (i === current && progress >= .999), now = i === current && !sung;
  if (span.classList.contains('is-sung') !== sung) span.classList.toggle('is-sung', sung);
  if (span.classList.contains('is-now') !== now) span.classList.toggle('is-now', now);
  if (now) {
   // The same property as the lyrics panel: the reading pieces inside the word (rb / rt / plain
   // text) work out their own share of it (--ytmls-part-progress, set when the readings were made).
   const value = `${(progress * 100).toFixed(1)}%`;
   if (span.style.getPropertyValue('--ytmls-word-progress') !== value) span.style.setProperty('--ytmls-word-progress', value);
  }
 });
 return true;
}
function clearSideLyricsWords(row) {
 row?.querySelectorAll('.ytmls-word.is-sung, .ytmls-word.is-now').forEach(span => span.classList.remove('is-sung', 'is-now'));
 if (row?.classList.contains('has-words')) row.classList.remove('has-words');
}
function liveLyricsCurrent() {
 const id = getAuthoritativeVideoId();
 return Boolean(STATE.lines.length && (!STATE.displayedVideoId || !id || STATE.displayedVideoId === id));
}
function seekLyricsLine(index) {
 if (!liveLyricsCurrent()) return;
 // Straight to the player (not through the lyrics panel's row, whose own checks could drop the
 // click while its page is closed): the line's time on the playback clock, with the timing offset.
 const line = STATE.lines[index];
 const id = getAuthoritativeVideoId();
 if (!line || !Number.isFinite(Number(line.time)) || !id || !STATE.enabled) return;
 const duration = getAuthoritativeDuration(getVideoElement());
 let target = typeof playbackTimeForLyricsTime === 'function'
  ? playbackTimeForLyricsTime(line.time, duration)
  : Math.max(0, line.time - timingOffsetSeconds(line.time, duration));
 if (Number.isFinite(duration) && duration > 0) target = Math.min(target, Math.max(0, duration - .05));
 if (requestPlayerSeek(id, target) && typeof resumeTrackingAfterLyricsSeek === 'function') resumeTrackingAfterLyricsSeek();
}
// The lyrics panel's own word marks (sung / current, their progress) are a snapshot of that panel
// at copy time: left on the copy they kept an old glow (a filter), which made Chrome sometimes draw
// the word being sung as nothing. This panel lights its words itself.
function cleanSideLyricsCopy(node) {
 if (node.nodeType !== 1) return node;
 for (const el of [node, ...node.querySelectorAll('.ytmls-word')]) {
  if (!el.classList?.contains('ytmls-word')) continue;
  el.classList.remove('ytmls-word-sung', 'ytmls-word-current');
  el.style.removeProperty('--ytmls-word-progress');
  el.style.removeProperty('--ytmls-part-progress');
 }
 return node;
}
function lyricsLineText(index) {
 return String(STATE.lines[index]?.text || '').replace(/\s+/g, ' ').trim();
}
function sideLyricsMessage() {
 if (!STATE.enabled) return '歌詞シンクロはオフです';
 // Lyrics already shown: a slower provider still searching does not hide them.
 if (STATE.lines.length) return '';
 if (STATE.isSearching) return '歌詞を探しています…';
 return '歌詞はありません';
}

// ---- right-hand lyrics panel ----
let sideLyricsEl = null;
let sideLyricsSignature = '';
let sideLyricsIndex = -2;
let sideLyricsFrame = 0;
let sideLyricsManualUntil = 0;

function sideLyricsOpen() {
 return Boolean(sideLyricsEl && !sideLyricsEl.hidden);
}
function buildSideLyrics() {
 if (sideLyricsEl) return sideLyricsEl;
 const pane = document.createElement('aside');
 pane.id = 'ytmls-side-lyrics';
 pane.setAttribute('aria-label', '歌詞');
 pane.hidden = true;
 const head = document.createElement('div');
 head.className = 'ytmls-side-head';
 const title = document.createElement('span');
 title.className = 'ytmls-side-title';
 title.textContent = '歌詞';
 const close = document.createElement('button');
 close.type = 'button';
 close.className = 'ytmls-side-close';
 close.setAttribute('aria-label', '歌詞を閉じる');
 close.setAttribute('aria-label', '歌詞を閉じる');
 close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m7 7 10 10M17 7 7 17"/></svg>';
 close.addEventListener('click', () => toggleSideLyrics(false));
 head.append(title, close);
 const list = document.createElement('div');
 list.className = 'ytmls-side-list';
 const pause = () => { sideLyricsManualUntil = performance.now() + (STATE.manualScrollReturnMs || 3500); };
 list.addEventListener('wheel', pause, {passive: true});
 list.addEventListener('touchmove', pause, {passive: true});
 const message = document.createElement('p');
 message.className = 'ytmls-side-message';
 pane.append(head, message, list);
 pane.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); toggleSideLyrics(false); } });
 document.body.append(pane);
 sideLyricsEl = pane;
 return pane;
}
function renderSideLyrics() {
 const pane = sideLyricsEl;
 if (!pane) return;
 const list = pane.querySelector('.ytmls-side-list');
 const message = sideLyricsMessage();
 const messageEl = pane.querySelector('.ytmls-side-message');
 if (messageEl.textContent !== message) messageEl.textContent = message;
 if (messageEl.hidden !== !message) messageEl.hidden = !message;
 const title = pane.querySelector('.ytmls-side-title');
 const titleText = STATE.lastDisplayedTitle || '歌詞';
 if (title.textContent !== titleText) title.textContent = titleText;
 // The message is part of it: rows are built only without one, so they are built again when it goes.
 const signature = [STATE.displayedVideoId, STATE.activeCandidateId, STATE.lines.length, listEl?.children.length || 0,
  typeof practiceExtrasGeneration === 'undefined' ? 0 : practiceExtrasGeneration,
  // Readings put into the rows in place (furigana arriving) count too.
  typeof lyricsReadingGeneration === 'undefined' ? 0 : lyricsReadingGeneration, message].join(':');
 if (signature !== sideLyricsSignature) {
  sideLyricsSignature = signature;
  sideLyricsIndex = -2;
  list.replaceChildren();
  if (!message) {
   for (let i = 0; i < STATE.lines.length; i++) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ytmls-side-line';
    // Same content as the lyrics panel (readings included) when it is there, else the plain text.
    const source = listEl?.children[i];
    if (source && listEl.children.length === STATE.lines.length) row.append(...[...source.childNodes].filter(node => !node.classList?.contains?.('ytmls-extra')).map(node => cleanSideLyricsCopy(node.cloneNode(true))));
    if (!row.childNodes.length) row.textContent = STATE.lines[i].text || '♪';
    row.addEventListener('click', () => { sideLyricsManualUntil = 0; sideLyricsIndex = -2; seekLyricsLine(i); });
    list.append(row);
   }
  }
  pane.dataset.synced = STATE.hasSync ? 'true' : 'false';
 }
}
// For the diagnostics: what the panel last saw, and the last error a frame hit.
const sideLyricsDebug = {frames: 0, index: -2, own: -2, error: '', atOpen: ''};
function followSideLyrics(...args) {
 const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
 sideLyricsFrame = 0;
 try { return followSideLyricsMeasured(...args); }
 catch (error) { sideLyricsDebug.error = String(error?.message || error).slice(0, 160); }
 finally {
  if (started) globalThis.ytmlsPerfAdd?.('right lyrics panel frames', performance.now() - started);
  // One frame that throws (a song changing under it, say) must not stop the panel following for good.
  if (sideLyricsOpen() && !sideLyricsFrame) sideLyricsFrame = requestAnimationFrame(followSideLyrics);
 }
}
// The current line: worked out from the playback time, or else the line the lyrics panel is showing
// as current (its tracking checks the song more strictly, so its line is safe to follow).
function sideLyricsCurrentIndex() {
 const own = liveLyricsIndex();
 sideLyricsDebug.own = own;
 if (own >= 0) return own;
 const shown = STATE.hasSync && liveLyricsCurrent() && STATE.trackingEnabled !== false ? STATE.currentIndex : -1;
 return Number.isInteger(shown) && shown >= 0 && shown < STATE.lines.length ? shown : -1;
}
function followSideLyricsMeasured() {
 if (!sideLyricsOpen()) return;
 if (!document.documentElement.classList.contains('ytmls-am')) { toggleSideLyrics(false); return; }
 sideLyricsDebug.frames += 1;
 renderSideLyrics();
 const list = sideLyricsEl.querySelector('.ytmls-side-list');
 const index = sideLyricsCurrentIndex();
 sideLyricsDebug.index = index;
 const changed = index !== sideLyricsIndex;
 if (changed) {
  const first = sideLyricsIndex === -2;
  sideLyricsIndex = index;
  [...list.children].forEach((row, i) => {
   const distance = index >= 0 ? Math.abs(i - index) : 999;
   row.classList.toggle('is-current', i === index);
   row.classList.toggle('is-near', distance === 1);
   row.classList.toggle('is-past', index >= 0 && i < index);
   if (i !== index) clearSideLyricsWords(row);
  });
  const row = list.children[index];
  if (row && performance.now() >= sideLyricsManualUntil) {
   const top = row.offsetTop - list.clientHeight * 0.32;
   const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('ytmls-lyrics-motion-lightweight');
   list.scrollTo({top: Math.max(0, top), behavior: first || reduce ? 'instant' : 'smooth'});
  }
 }
 // The word light needs the time itself; when the line came from the lyrics panel instead, the line
 // is lit as a whole.
 const currentRow = list.children[index];
 if (currentRow) currentRow.classList.toggle('has-words', sideLyricsWordProgress(currentRow, STATE.lines[index], sideLyricsDebug.own >= 0 ? liveLyricsTime() : NaN));
 if (!changed && index >= 0 && sideLyricsManualUntil && performance.now() >= sideLyricsManualUntil) {
  sideLyricsManualUntil = 0;
  sideLyricsIndex = -3; // scroll back to the current line on the next frame
 }
}
function sideLyricsDiagnostics() {
 const pane = sideLyricsEl;
 if (!pane) return 'never opened';
 const id = getAuthoritativeVideoId();
 const media = getVideoElement();
 const time = getAuthoritativePlaybackTime(media);
 const first = STATE.lines.find(line => line.time != null);
 const list = pane.querySelector('.ytmls-side-list');
 return [`open=${!pane.hidden}`, `synced=${pane.dataset.synced || '-'}`, `rows=${pane.querySelectorAll('.ytmls-side-line').length}/${STATE.lines.length}`,
  `index=${sideLyricsDebug.index}`, `own=${sideLyricsDebug.own}`, `panel=${STATE.currentIndex}`, `frames=${sideLyricsDebug.frames}`, `looping=${Boolean(sideLyricsFrame)}`,
  `enabled=${STATE.enabled}`, `hasSync=${STATE.hasSync}`, `sync=${STATE.syncLevel}`, `idMatch=${!STATE.displayedVideoId || !id || STATE.displayedVideoId === id}`,
  `time=${Number.isFinite(time) ? time.toFixed(1) : time}`, `firstLine=${first ? Number(first.time).toFixed(1) : '-'}`,
  `error=${sideLyricsDebug.error || '-'}`, `scroll=${Math.round(list?.scrollTop || 0)}/${list?.clientHeight || 0}`,
  `currentRow=${list ? [...list.children].findIndex(row => row.classList.contains('is-current')) : '-'}`,
  `ids=${STATE.displayedVideoId || '-'}/${id || '-'}`, `tabSeen=${typeof lyricsWasVisible === 'undefined' ? '-' : lyricsWasVisible}`,
  `pageOpen=${document.querySelector('ytmusic-app-layout')?.hasAttribute('player-page-open') ?? '-'}`].join(' ') +
  (sideLyricsDebug.atOpen ? ` | 2s after the last open: ${sideLyricsDebug.atOpen}` : '');
}
let sideLyricsAtOpenTimer = 0;
function toggleSideLyrics(force) {
 const pane = buildSideLyrics();
 const open = typeof force === 'boolean' ? force : pane.hidden;
 pane.hidden = !open;
 document.documentElement.classList.toggle('ytmls-side-lyrics-open', open);
 if (open) {
  sideLyricsSignature = '';
  sideLyricsManualUntil = 0;
  if (!sideLyricsFrame) sideLyricsFrame = requestAnimationFrame(followSideLyrics);
  // What the panel saw just after opening, kept for the diagnostics (they are copied from the lyrics
  // tab, and going there can change what it sees).
  clearTimeout(sideLyricsAtOpenTimer);
  sideLyricsAtOpenTimer = setTimeout(() => { if (sideLyricsOpen()) sideLyricsDebug.atOpen = sideLyricsDiagnostics().replace(/ \| 2s after.*$/, ''); }, 2000);
 } else {
  cancelAnimationFrame(sideLyricsFrame);
  sideLyricsFrame = 0;
 }
 return open;
}

// ---- mini player (a small always-on-top window: Document Picture-in-Picture) ----
let miniPlayerWindow = null;
const MINI_PLAYER_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; overflow: hidden; background: #1c1c1f; color: #fff;
 font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased; user-select: none; }
/* Moving artwork background, like the big screens: three soft shapes of the cover drifting slowly
   (a small window, so the live blur is cheap). */
.bg { position: fixed; inset: -30px; overflow: hidden; filter: blur(26px) saturate(170%) brightness(.6); background: #1c1c1f; }
.bg i { position: absolute; width: 90%; aspect-ratio: 1; border-radius: 50%; background: var(--art) center / cover no-repeat; animation: drift 40s steps(400) infinite alternate; }
.bg i:nth-child(1) { left: -20%; top: -40%; }
.bg i:nth-child(2) { right: -25%; top: -10%; background-position: 80% 20%; animation-duration: 52s; animation-direction: alternate-reverse; }
.bg i:nth-child(3) { left: 20%; bottom: -60%; background-position: 20% 80%; animation-duration: 46s; }
@keyframes drift { from { transform: translate(0, 0) rotate(0deg) scale(1); } to { transform: translate(18%, 14%) rotate(150deg) scale(1.2); } }
@media (prefers-reduced-motion: reduce) { .bg i { animation: none; } }
.bg::after { content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / .18); }
.app { position: relative; height: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; gap: 10px 14px; padding: 14px; }
.art { grid-row: 1 / 3; height: 100%; max-height: calc(100vh - 28px); aspect-ratio: 1; border-radius: 10px; object-fit: cover; background: #ffffff14; box-shadow: 0 10px 26px #0007, inset 0 0 0 1px #ffffff22; }
.info { min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 6px; }
.meta { min-width: 0; }
.title, .artist, .line, .next { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title { font-size: 13px; font-weight: 650; }
.artist { font-size: 12px; color: #ffffffa0; }
.line { font-size: clamp(14px, 4.6vw, 21px); font-weight: 800; line-height: 1.25; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; transition: opacity .25s; }
.next { font-size: clamp(12px, 3.6vw, 16px); font-weight: 700; color: #ffffff70; }
.line:empty, .next:empty { display: none; }
/* Buttons on one line (lyrics at the right end), the progress with its times on the next. */
.bottom { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; min-width: 0; }
.controls-end { margin-left: auto; }
.seek { flex: 1 0 100%; display: flex; align-items: center; gap: 8px; min-width: 0; }
.controls { display: flex; align-items: center; gap: 2px; }
button { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: #fffe; cursor: pointer; }
button:hover { background: #ffffff1c; }
button:active { transform: scale(.9); }
button svg { width: 20px; height: 20px; display: block; }
button.play svg { width: 26px; height: 26px; }
.progress { flex: 1; height: 4px; border-radius: 999px; background: #ffffff2e; overflow: hidden; cursor: pointer; transition: height .15s; }
.progress:hover { height: 6px; }
.time { font-size: 10.5px; font-variant-numeric: tabular-nums; color: #ffffff90; min-width: 32px; text-align: center; }
.seek .elapsed { text-align: left; } .seek .remaining { text-align: right; }
.controls-end { display: flex; align-items: center; gap: 2px; }
button.lyrics[aria-pressed="true"] { color: #fff; background: #ffffff26; }
button.lyrics svg { width: 18px; height: 18px; }
/* Lyrics off: the title and artist take the space, larger. */
body:not(.show-lyrics) .line, body:not(.show-lyrics) .next { display: none; }
body:not(.show-lyrics) .title { font-size: clamp(14px, 5vw, 20px); font-weight: 750; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
body:not(.show-lyrics) .artist { font-size: clamp(12px, 3.6vw, 15px); margin-top: 3px; }
.fill { height: 100%; background: #ffffffd0; transform-origin: left; transform: scaleX(var(--p, 0)); }
@media (max-height: 195px) { .next { display: none; } }
@media (max-height: 130px) { .time { display: none; } }
@media (max-width: 300px) { .art { display: none; } .app { grid-template-columns: minmax(0, 1fr); } }
/* The size switch at the top right (shown under the pointer): 2行 (the line and the next one only,
   for a corner of the screen while working) ⇔ the usual view. */
button.size { position: fixed; top: 6px; right: 6px; z-index: 2; width: 26px; height: 26px; background: #0000004d; opacity: 0; transition: opacity .2s; }
button.size svg { width: 15px; height: 15px; }
body:hover button.size, button.size:focus-visible { opacity: 1; }
body.compact .art, body.compact .meta, body.compact .bottom { display: none; }
body.compact .app { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); padding: 8px 14px; }
body.compact .info { gap: 2px; }
body.compact .line { font-size: clamp(15px, 5.4vw, 24px); -webkit-line-clamp: 2; }
body.compact .next { display: block; font-size: clamp(12px, 3.8vw, 16px); }
body.compact:not(.show-lyrics) .meta { display: block; }
body.compact:not(.show-lyrics) .line, body.compact:not(.show-lyrics) .next { display: none; }
/* In 2行 the play button floats in at the bottom right under the pointer. */
body.compact .bottom.peek { display: flex; position: fixed; right: 4px; bottom: 2px; opacity: 0; transition: opacity .2s; }
body.compact .bottom.peek .seek, body.compact .bottom.peek .controls-end { display: none; }
body.compact:hover .bottom.peek { opacity: 1; }
`;
const MINI_PLAYER_SIZES = {usual: [420, 210], compact: [380, 104]};
let miniPlayerCompact = false;
const MINI_SIZE_ICONS = {
 compact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
 usual: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
};
function miniPlayerSupported() {
 return typeof window.documentPictureInPicture?.requestWindow === 'function';
}
function miniPlayerIcon(name) {
 const icons = globalThis.ytmlsAppleControls?.icons;
 if (icons?.[name]) return icons[name];
 return typeof fullscreenNowIcon === 'function' ? fullscreenNowIcon(name) : '';
}
// While a window is being asked for: a second press (toolbar and menu, a double click) waits for
// the same one instead of opening another that nothing would manage.
let miniPlayerOpening = null;
let miniPlayerWantOpen = false;
async function toggleMiniPlayer(force) {
 // While a window is being asked for, the last request wins: a close (or a second toggle) closes it
 // as soon as it arrives.
 if (miniPlayerOpening) { miniPlayerWantOpen = typeof force === 'boolean' ? force : !miniPlayerWantOpen; return miniPlayerOpening.then(() => Boolean(miniPlayerWindow)); }
 miniPlayerWantOpen = true;
 const open = typeof force === 'boolean' ? force : !miniPlayerWindow;
 if (!open) { miniPlayerWindow?.close(); miniPlayerWindow = null; return false; }
 if (miniPlayerWindow) { miniPlayerWindow.focus(); return true; }
 if (!miniPlayerSupported()) return false;
 let win;
 const [width, height] = MINI_PLAYER_SIZES[miniPlayerCompact ? 'compact' : 'usual'];
 miniPlayerOpening = window.documentPictureInPicture.requestWindow({width, height}).then(w => w, () => null);
 try { win = await miniPlayerOpening; } finally { miniPlayerOpening = null; }
 if (!win) return false;
 if (!miniPlayerWantOpen) { try { win.close(); } catch (_) {} return false; }
 miniPlayerWindow = win;
 const doc = win.document;
 doc.title = 'ミニプレーヤー';
 const style = doc.createElement('style');
 style.textContent = MINI_PLAYER_CSS;
 doc.head.append(style);
 doc.body.innerHTML = '<div class="bg"><i></i><i></i><i></i></div><div class="app"><img class="art" alt=""><div class="info"><div class="meta"><div class="title"></div><div class="artist"></div></div><div class="line"></div><div class="next"></div></div><div class="bottom"><div class="controls"></div><div class="controls-end"></div><div class="seek"><span class="time elapsed"></span><div class="progress"><div class="fill"></div></div><span class="time remaining"></span></div></div></div>';
 doc.body.classList.add('show-lyrics');
 const controls = doc.querySelector('.controls');
 const add = (name, label, fn) => {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = name;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-label', label);
  button.innerHTML = miniPlayerIcon(name);
  button.addEventListener('click', fn);
  (name === 'lyrics' ? doc.querySelector('.controls-end') : controls).append(button);
  return button;
 };
 const transport = name => () => {
  const apple = globalThis.ytmlsAppleControls;
  if (apple) apple.transport[name]();
  else if (name === 'play') { const media = getVideoElement(); if (media) media.paused ? media.play() : media.pause(); }
 };
 add('prev', '前へ', transport('prev'));
 const play = add('play', '再生', transport('play'));
 add('next', '次へ', transport('next'));
 // Lyrics on / off, like the Mac mini player's lyrics button.
 const lyricsButton = add('lyrics', '歌詞を隠す', () => {
  const on = !doc.body.classList.contains('show-lyrics');
  doc.body.classList.toggle('show-lyrics', on);
  lyricsButton.setAttribute('aria-pressed', String(on));
  lyricsButton.setAttribute('aria-label', on ? '歌詞を隠す' : '歌詞を表示');
 });
 lyricsButton.setAttribute('aria-pressed', 'true');
 // 2行 ⇔ the usual view: the window takes the matching size (the browser may keep the user's own).
 const sizeButton = doc.createElement('button');
 sizeButton.type = 'button';
 sizeButton.className = 'size';
 const showSize = () => {
  doc.body.classList.toggle('compact', miniPlayerCompact);
  doc.querySelector('.bottom').classList.toggle('peek', miniPlayerCompact);
  sizeButton.innerHTML = MINI_SIZE_ICONS[miniPlayerCompact ? 'usual' : 'compact'];
  sizeButton.setAttribute('aria-label', miniPlayerCompact ? 'いつもの表示' : '2行だけの小さな表示');
  sizeButton.title = sizeButton.getAttribute('aria-label');
 };
 sizeButton.addEventListener('click', () => {
  miniPlayerCompact = !miniPlayerCompact;
  showSize();
  const [w, h] = MINI_PLAYER_SIZES[miniPlayerCompact ? 'compact' : 'usual'];
  try { win.resizeTo(w, h); } catch (_) {}
 });
 doc.body.append(sizeButton);
 showSize();
 doc.querySelector('.progress').addEventListener('click', event => {
  const rect = event.currentTarget.getBoundingClientRect();
  const media = getVideoElement(), duration = getAuthoritativeDuration(media), id = getAuthoritativeVideoId();
  if (id && Number.isFinite(duration) && duration > 0) requestPlayerSeek(id, Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * duration);
 });
 win.addEventListener('keydown', event => {
  if (event.code === 'Space') { event.preventDefault(); transport('play')(); }
 });
 win.addEventListener('pagehide', () => { if (miniPlayerWindow === win) miniPlayerWindow = null; if (typeof updateMiniPlayerControl === 'function') updateMiniPlayerControl(); });
 let shown = {};
 const set = (selector, value, prop = 'textContent') => {
  if (shown[selector] === value) return;
  shown[selector] = value;
  const el = doc.querySelector(selector);
  if (prop === 'src') { if (value) el.src = value; else el.removeAttribute('src'); }
  else if (prop === 'bg') el.style.setProperty('--art', value ? `url("${value.replace(/"/g, '%22')}")` : 'none');
  else el.textContent = value;
 };
 const frame = () => {
  if (miniPlayerWindow !== win || win.closed) return;
  const image = document.querySelector('ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-player #song-image img');
  const art = image?.currentSrc || image?.src || '';
  set('.art', art, 'src');
  set('.bg', art, 'bg');
  set('.title', STATE.lastDisplayedTitle || document.querySelector('ytmusic-player-bar .title')?.textContent.trim() || '');
  set('.artist', STATE.lastDisplayedArtist || '');
  const index = liveLyricsIndex();
  const current = liveLyricsCurrent();
  set('.line', current ? (index >= 0 ? lyricsLineText(index) || '♪' : (STATE.hasSync ? '♪' : '')) : '');
  set('.next', current && index + 1 < STATE.lines.length ? lyricsLineText(index + 1) : '');
  const media = getVideoElement();
  const duration = getAuthoritativeDuration(media), time = getAuthoritativePlaybackTime(media);
  doc.querySelector('.fill').style.setProperty('--p', String(Number.isFinite(duration) && duration > 0 && Number.isFinite(time) ? Math.min(1, time / duration) : 0));
  const clock = seconds => { const t = Math.max(0, Math.floor(seconds)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const known = Number.isFinite(duration) && duration > 0 && Number.isFinite(time);
  set('.elapsed', known ? clock(time) : '');
  set('.remaining', known ? `-${clock(duration - time)}` : '');
  const playing = Boolean(media && !media.paused);
  if (shown.playing !== playing) {
   shown.playing = playing;
   play.innerHTML = miniPlayerIcon(playing ? 'pause' : 'play');
   play.setAttribute('aria-label', playing ? '一時停止' : '再生');
  }
  win.requestAnimationFrame(frame);
 };
 win.requestAnimationFrame(frame);
 return true;
}

globalThis.ytmlsSideLyrics = Object.freeze({toggle: toggleSideLyrics, isOpen: sideLyricsOpen});
globalThis.ytmlsMiniPlayer = Object.freeze({toggle: toggleMiniPlayer, isOpen: () => Boolean(miniPlayerWindow), supported: miniPlayerSupported});

// The mini player from the usual screen too (the Mac-like look has its own toolbar button): ツール →
// 「小窓で歌詞を表示」. It floats above other windows, so the synced lyrics can be followed while
// YouTube Music's tab is behind other work. Hidden where the browser has no Document
// Picture-in-Picture (before Chrome 116).
function ensureMiniPlayerControl() {
 const group = lyricsToolsEl?.querySelector('#ytmls-storage-menu');
 if (!group) return;
 let button = group.querySelector('#ytmls-mini-player');
 if (!button) {
  button = practiceButton(group, '小窓で歌詞を表示', () => {
   const more = lyricsToolsEl.querySelector('#ytmls-more'); if (more) closeMoreMenu(more);
   void toggleMiniPlayer().then(updateMiniPlayerControl);
  });
  button.id = 'ytmls-mini-player'; button.dataset.icon = 'pip';
  button.setAttribute('aria-description', 'ほかのウィンドウの手前に、同期歌詞の小さなウィンドウを出します');
  const sleep = group.querySelector('#ytmls-sleep-timer');
  if (sleep) sleep.after(button); else group.prepend(button);
 }
 updateMiniPlayerControl();
}
function updateMiniPlayerControl() {
 const button = lyricsToolsEl?.querySelector('#ytmls-mini-player');
 if (!button) return;
 const hidden = !miniPlayerSupported();
 if (button.hidden !== hidden) button.hidden = hidden;
 const label = miniPlayerWindow ? '小窓を閉じる' : '小窓で歌詞を表示';
 if (button.textContent !== label) button.textContent = label;
}
