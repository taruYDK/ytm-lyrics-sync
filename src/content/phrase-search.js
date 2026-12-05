// ---------- 曲の中のフレーズ検索（読むモード、または その他 → 検索） ----------
// Shown in 読むモード, or in any mode once opened from the menu's quick row (検索). A slim box above the lyrics finds a phrase in this song (kana / width / case
// folded, like 歌詞から曲を探す): the lines that have it are marked, the current one is brought to
// the middle; Enter / ↓ next, Shift+Enter / ↑ previous, Esc clears. 「ここから再生」 seeks to that
// line (the row's own click, so the timing offset and the checks for the right song apply).

let phraseSearchHits = [];
let phraseSearchAt = -1;
let phraseSearchTrack = '';
let phraseSearchOpened = false; // opened from the menu (also while the song is followed)
let phraseSearchLines = null; // the lyrics the hits were found in

function phraseSearchFold(text) {
 return typeof lyricsFinderFold === 'function'
  ? lyricsFinderFold(text)
  : String(text || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}
function phraseSearchLineText(line) {
 if (typeof lyricsFinderLineText === 'function') return lyricsFinderLineText(line);
 return String(line?.text || '');
}
// The indexes of the lines that contain the phrase.
function phraseSearchFind(lines, query) {
 const q = phraseSearchFold(query);
 if (!q) return [];
 const hits = [];
 (lines || []).forEach((line, i) => { if (phraseSearchFold(phraseSearchLineText(line)).includes(q)) hits.push(i); });
 return hits;
}
function phraseSearchWanted() {
 return Boolean(STATE.enabled && (!STATE.trackingEnabled || phraseSearchOpened) && STATE.hasLyricsResult && STATE.lines.length && listEl);
}
// From the menu: open (and focus) or close the box.
function togglePhraseSearch(force) {
 const open = typeof force === 'boolean' ? force : !(phraseSearchOpened || (phraseSearchWanted() && !STATE.trackingEnabled));
 phraseSearchOpened = open;
 ensurePhraseSearch();
 const box = panelEl?.querySelector('#ytmls-phrase-search');
 if (open && box && !box.hidden) setTimeout(() => box.querySelector('input')?.focus(), 0);
 return open;
}
function clearPhraseSearchMarks() {
 listEl?.querySelectorAll('.ytmls-phrase-hit, .ytmls-phrase-current').forEach(row => row.classList.remove('ytmls-phrase-hit', 'ytmls-phrase-current'));
}
function showPhraseSearchHit(box, scroll = true) {
 clearPhraseSearchMarks();
 const count = box.querySelector('.ytmls-phrase-count');
 const play = box.querySelector('.ytmls-phrase-play');
 const query = box.querySelector('input').value.trim();
 for (const i of phraseSearchHits) listEl.children[i]?.classList.add('ytmls-phrase-hit');
 const index = phraseSearchHits[phraseSearchAt];
 const row = index == null ? null : listEl.children[index];
 row?.classList.add('ytmls-phrase-current');
 count.textContent = !query ? '' : phraseSearchHits.length ? `${phraseSearchAt + 1}/${phraseSearchHits.length}` : '見つかりません';
 for (const button of box.querySelectorAll('.ytmls-phrase-step')) button.disabled = phraseSearchHits.length < 2;
 play.disabled = !row || STATE.lines[index]?.time == null || !STATE.hasSync;
 if (row && scroll) {
  const top = row.offsetTop - listEl.offsetTop - (listEl.clientHeight - row.offsetHeight) / 2;
  listEl.scrollTo({top: Math.max(0, top), behavior: 'smooth'});
 }
}
function runPhraseSearch(box) {
 phraseSearchHits = phraseSearchFind(STATE.lines, box.querySelector('input').value);
 phraseSearchAt = phraseSearchHits.length ? 0 : -1;
 showPhraseSearchHit(box);
}
function stepPhraseSearch(box, delta) {
 if (!phraseSearchHits.length) return;
 phraseSearchAt = (phraseSearchAt + delta + phraseSearchHits.length) % phraseSearchHits.length;
 showPhraseSearchHit(box);
}
function ensurePhraseSearch() {
 if (!panelEl || !listEl) return;
 let box = panelEl.querySelector('#ytmls-phrase-search');
 if (!box) {
  box = document.createElement('div');
  box.id = 'ytmls-phrase-search';
  box.setAttribute('role', 'search');
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = 'この曲の歌詞から探す';
  input.setAttribute('aria-label', 'この曲の歌詞から探す');
  input.spellcheck = false;
  const count = document.createElement('span');
  count.className = 'ytmls-phrase-count';
  count.setAttribute('role', 'status');
  const step = (label, text, delta) => {
   const button = document.createElement('button');
   button.type = 'button'; button.className = 'ytmls-phrase-step'; button.textContent = text;
   button.setAttribute('aria-label', label); button.disabled = true;
   button.addEventListener('click', () => stepPhraseSearch(box, delta));
   return button;
  };
  const play = document.createElement('button');
  play.type = 'button'; play.className = 'ytmls-phrase-play'; play.textContent = 'ここから再生'; play.disabled = true;
  play.addEventListener('click', () => {
   const row = listEl.children[phraseSearchHits[phraseSearchAt]];
   if (row) row.click();
  });
  input.addEventListener('input', () => runPhraseSearch(box));
  input.addEventListener('keydown', event => {
   if (event.isComposing) return;
   if (event.key === 'Enter') { event.preventDefault(); stepPhraseSearch(box, event.shiftKey ? -1 : 1); }
   else if (event.key === 'ArrowDown') { event.preventDefault(); stepPhraseSearch(box, 1); }
   else if (event.key === 'ArrowUp') { event.preventDefault(); stepPhraseSearch(box, -1); }
   else if (event.key === 'Escape' && input.value) { event.preventDefault(); event.stopPropagation(); input.value = ''; runPhraseSearch(box); }
   else if (event.key === 'Escape' && phraseSearchOpened) { event.preventDefault(); event.stopPropagation(); togglePhraseSearch(false); }
  });
  // Closes a box opened from the menu (in 読むモード the box stays, so this is hidden there).
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'ytmls-phrase-close'; close.textContent = '×';
  close.setAttribute('aria-label', '検索を閉じる');
  close.addEventListener('click', () => togglePhraseSearch(false));
  box.append(input, count, step('前の一致', '↑', -1), step('次の一致', '↓', 1), play, close);
  listEl.before(box);
 }
 const hidden = !phraseSearchWanted();
 if (box.hidden !== hidden) box.hidden = hidden;
 const closeButton = box.querySelector('.ytmls-phrase-close');
 const closeHidden = !STATE.trackingEnabled;
 if (closeButton && closeButton.hidden !== closeHidden) closeButton.hidden = closeHidden;
 const track = String(STATE.lastDisplayedTrackKey || STATE.displayedVideoId || '');
 const input = box.querySelector('input');
 // Other lyrics for the same song (another candidate, pinned or saved lyrics): the hits are found
 // again in them (the old line numbers would mark the wrong lines).
 if (!hidden && track === phraseSearchTrack && STATE.lines !== phraseSearchLines && input.value) {
  phraseSearchLines = STATE.lines;
  runPhraseSearch(box);
  return;
 }
 phraseSearchLines = STATE.lines;
 if (hidden || track !== phraseSearchTrack) {
  // Another song (or back to following the song): start over.
  phraseSearchTrack = track;
  if (input.value || phraseSearchHits.length) { if (hidden) input.value = ''; phraseSearchHits = []; phraseSearchAt = -1; clearPhraseSearchMarks(); if (input.value) runPhraseSearch(box); else showPhraseSearchHit(box, false); }
 } else if (phraseSearchHits.length && !listEl.querySelector('.ytmls-phrase-current')) {
  // The rows were drawn again (readings arrived, size changed): put the marks back.
  showPhraseSearchHit(box, false);
 }
}
