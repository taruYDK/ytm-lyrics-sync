// ---------- 歌詞の行を描く ----------
// A change of songs asks for this several times in one go (the change is noticed, the old lines go, the
// new ones come, the guard ends). Each scroll makes the browser work out the whole page's styles and layout
// at once, so only the first one does it: the list stays at the top until something scrolls it.
let lyricsAtTop = null;
function resetLyricsScrollPosition() {
  cancelLyricsFollowScroll();
  if (!listEl || lyricsAtTop === listEl) return;

  // 旧曲で開始済みの smooth scroll を確実に打ち切る。
  // CSS の scroll-behavior:smooth が有効なまま scrollTop=0 だけを行うと、
  // 高速な曲送り時に前のスクロールアニメーションが残って新曲を下へ引っ張ることがある。
  listEl.style.scrollBehavior = 'auto';
  autoScrollUntil = performance.now() + 300;
  try {
    listEl.scrollTo({top: 0, behavior: 'auto'});
  } catch (_) {
    listEl.scrollTop = 0;
  }
  listEl.scrollTop = 0;
  if (lyricsRendererEl) lyricsRendererEl.scrollTop = 0;
  // Until this piece of work is over (a scroll by hand can only come after it).
  lyricsAtTop = listEl;
  Promise.resolve().then(() => {
    lyricsAtTop = null;
  });

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!listEl) return;
      listEl.style.removeProperty('scroll-behavior');
    });
  });
}

let lyricsMotionTrack = '';
let lyricsStaggerTrack = '';
let lyricsChosen = false; // the lines about to be drawn are a candidate just pressed (lyrics-candidates.js)
// Apple's activity indicator: eight short spokes around a centre, the lit one stepping round
// (style.css). small: the one beside the status text at the top of the panel.
function createActivitySpinner(small = false) {
  const spinner = document.createElement('span');
  spinner.className = small ? 'ytmls-spinner ytmls-spinner-small' : 'ytmls-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 8; i++) spinner.appendChild(document.createElement('i'));
  return spinner;
}

const LYRIC_NO_LINE_START =
  /^[ー～〜、。，．・：；？！?!,.)）\]］」』】〕〉》ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶゝゞヽヾ々’”%％…‥]/;
const LYRIC_NO_LINE_END = /[「『（(\[［【〔〈《“‘]\s*$/;

function lyricLineTextBox(text) {
  const box = document.createElement('span');
  box.className = 'ytmls-line-text';
  box.textContent = text || '♪';
  return box;
}

function renderLines(options = {}) {
  STATE.pendingInitialHighlight = STATE.hasSync;
  if (!listEl) return;
  if (options.resetScroll) resetLyricsScrollPosition();
  if (typeof refreshLyricsFind === 'function') refreshLyricsFind();

  const motionTrack = String(STATE.lastDisplayedTrackKey || STATE.displayedVideoId || '');
  crossfadeLyrics(motionTrack);
  listEl.innerHTML = '';
  STATE.currentIndex = -1;
  STATE.currentWordIndex = -1;
  if (typeof endNextSong === 'function') endNextSong();
  // The first time this song's lines are shown (not when they are drawn again for the same song).
  if (STATE.lines.length && motionTrack && motionTrack !== lyricsStaggerTrack) {
    lyricsStaggerTrack = motionTrack;
    if (typeof staggerLyricsIn === 'function') staggerLyricsIn(listEl);
  }

  if (!STATE.lines.length) {
    listEl.appendChild(STATE.isSearching ? searchingNote() : noLyricsNote());
    // Cancels a reading refresh still running for the previous song and clears its status.
    void refreshLyricsReadings();
    return;
  }
  STATE.lines.forEach((line, i) => listEl.appendChild(createLyricLine(line, i)));

  const video = getVideoElement();
  if (STATE.hasSync && canTrackCurrentPlayback(video)) {
    updateHighlight(getAuthoritativePlaybackTime(video) || 0, true);
  }
  // Track plain lyrics first, before dictionary initialization can block rendering.
  void refreshLyricsReadings();
  if (typeof scheduleTrackingRealignment === 'function') scheduleTrackingRealignment();
}

// The song changed, or other lyrics were chosen for it (歌詞候補): the old lines fade out in a copy laid over
// the list, the new ones fade in.
function crossfadeLyrics(motionTrack) {
  const before = lyricsMotionTrack;
  const chosen = lyricsChosen;
  lyricsChosen = false;
  if (motionTrack) lyricsMotionTrack = motionTrack;
  if (!motionTrack || !before || (motionTrack === before && !chosen)) return;
  if (!listEl.querySelector('.ytmls-line') || !playerFeedbackEnabled()) return;
  const rect = listEl.getBoundingClientRect();
  const scrolled = listEl.scrollTop;
  if (rect.width && rect.height) {
    // Beside the list and by its name, so it looks the same to the last pixel: on the page's body, away from
    // the panel's styles, the old lines shrank to another size at the moment they started to go.
    // (After the list: whoever looks for the list finds the list.)
    const ghost = listEl.cloneNode(true);
    ghost.classList.remove('ytmls-crossfade-new', 'ytmls-arriving');
    ghost.classList.add('ytmls-crossfade-old');
    const frame = (listEl.offsetParent || document.body).getBoundingClientRect();
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'absolute',
      left: rect.left - frame.left + 'px',
      top: rect.top - frame.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      margin: '0',
      // (Some of it is a share of what it stands in, another box now: the lines broke elsewhere.)
      padding: getComputedStyle(listEl).padding,
      overflow: 'hidden',
      scrollBehavior: 'auto',
      pointerEvents: 'none',
      zIndex: '1',
      boxSizing: 'border-box'
    });
    listEl.after(ghost);
    // At the top already, like a new element: setting it would lay out the page once more.
    if (scrolled) ghost.scrollTop = scrolled;
    ghost.addEventListener('animationend', () => ghost.remove(), {once: true});
    setTimeout(() => ghost.remove(), 400);
  }
  // Still fading in from the song before: start over (reading the width makes the browser notice).
  if (listEl.classList.contains('ytmls-crossfade-new')) {
    listEl.classList.remove('ytmls-crossfade-new');
    void listEl.offsetWidth;
  }
  listEl.classList.add('ytmls-crossfade-new');
  const fadingList = listEl;
  const clearFade = event => {
    if (event.target === fadingList && event.animationName === 'ytmls-crossfade-in') {
      fadingList.classList.remove('ytmls-crossfade-new');
      fadingList.removeEventListener('animationend', clearFade);
    }
  };
  fadingList.addEventListener('animationend', clearFade);
  setTimeout(() => {
    fadingList.classList.remove('ytmls-crossfade-new');
    fadingList.removeEventListener('animationend', clearFade);
  }, 400);
}

// In place of lyrics: a line of text and a smaller one under it.
function listNote(name, main, sub) {
  const note = document.createElement('div');
  for (const [part, text] of [
    ['main', main],
    ['sub', sub]
  ]) {
    const row = document.createElement('div');
    row.className = `ytmls-${name}-${part}`;
    row.textContent = text;
    row.hidden = !text;
    note.appendChild(row);
  }
  return note;
}
// The smaller line only when it says something else (a reload is needed, a save failed), not "not found" again.
function noLyricsReason() {
  const text = STATE.statusText || '';
  return /見つかりませんでした$/.test(text) ? '' : text;
}
function noLyricsNote() {
  const empty = listNote('empty', 'この曲の歌詞はありません', noLyricsReason());
  empty.id = 'ytmls-empty';
  return empty;
}
// Like Apple Music: a short line and a small spinner, without which provider is being asked
// (the status at the top left still says what is happening), as in fullscreen.
function searchingNote() {
  const searching = document.createElement('div');
  searching.id = 'ytmls-searching';
  const text = listNote('searching', '歌詞を探しています…', '');
  text.className = 'ytmls-searching-text';
  searching.append(createActivitySpinner(), text);
  return searching;
}

function createLyricLine(line, i) {
  const div = document.createElement('div');
  div.className = 'ytmls-line';
  div.dataset.index = String(i);
  if (line.dir) div.dir = line.dir;
  // A line that is all in brackets (a chorus or an aside, e.g. "（いえーい）") is shown smaller
  // and quieter in the Mac-style screen, like Apple Music's background vocals.
  if (/^\s*[（(][^（()）]*[)）]\s*$/.test(String(line.text || ''))) div.classList.add('ytmls-aside-line');
  if (Array.isArray(line.words) && line.words.length) fillLyricWords(div, line);
  // Lyrics timed by the line: the text in a box of its own, which fills from left to right while
  // the line is sung (tracking.js), the furigana with it (readings.js puts them inside); the
  // translation and romaji come after it, unfilled.
  else div.appendChild(lyricLineTextBox(line.text));
  if (line.time != null) makeLineSeekable(div, line, i);
  return div;
}

function fillLyricWords(div, line) {
  div.classList.add('ytmls-rich-line');
  // Words are small boxes (so the sung one can glide up, style.css), and a line never breaks
  // inside a box but may between two. Japanese line-breaking rules (no ー、。っ」 at the start
  // of a line, no 「（ at its end) do not reach across boxes, so a word that must not start a
  // line is kept with the one before it (white-space: nowrap around both).
  let group = null;
  let previousText = '';
  line.words.forEach((word, wi) => {
    const span = document.createElement('span');
    span.className = 'ytmls-word';
    if (word.background) span.classList.add('ytmls-background-word');
    span.textContent = word.text || '';
    const text = String(word.text || '');
    const joins = wi > 0 && (LYRIC_NO_LINE_START.test(text) || LYRIC_NO_LINE_END.test(previousText));
    if (joins) {
      const before = div.lastChild;
      if (!group) {
        group = document.createElement('span');
        group.className = 'ytmls-word-keep';
        if (before) {
          div.replaceChild(group, before);
          group.appendChild(before);
        } else div.appendChild(group);
      }
      group.appendChild(span);
    } else {
      group = null;
      div.appendChild(span);
    }
    previousText = text;
  });
}

// Pressing a line plays from it (Enter too; Space pauses and plays).
function makeLineSeekable(div, line, i) {
  div.tabIndex = 0;
  div.setAttribute('role', 'button');
  div.setAttribute('aria-label', (line.text || editableLineText(line) || '間奏') + '：この位置へ移動');
  div.addEventListener('keydown', event => {
    if (
      (event.key === 'Enter' || event.key === ' ') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      !event.isComposing
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (event.key === 'Enter') div.click();
        else requestPlayerToggle(getAuthoritativeVideoId());
      }
    }
  });
  const renderedTrackKey = STATE.lastDisplayedTrackKey;
  const renderedVideoId = STATE.displayedVideoId;
  div.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    // 古い曲の歌詞DOMが一瞬残っていても、前曲へ誤シークしない。
    const currentVideoId = getAuthoritativeVideoId();
    if (!STATE.enabled || renderedTrackKey !== STATE.lastDisplayedTrackKey) return;
    if (!renderedVideoId || !currentVideoId || renderedVideoId !== currentVideoId) {
      detectImmediateTrackTransition();
      tick();
      return;
    }

    const video = getVideoElement();
    // 曲切り替え中は旧media要素のcurrentTimeを直接触らない。
    if (!Number.isFinite(line.time) || !canTrackCurrentPlayback(video)) return;
    // 表示側は currentTime + offset で追跡するため、クリック時は逆算して実再生位置へシーク。
    const duration = getAuthoritativeDuration(video);
    let target = playbackTimeForLyricsTime(line.time, duration);
    if (Number.isFinite(duration) && duration > 0) {
      target = Math.min(target, Math.max(0, duration - 0.05));
    }
    // DOMのvideoが前曲要素でも、現在のYouTubeプレイヤー本体だけをseekする。
    // bridge側でもvideoId一致を再確認するため、前曲へ誤シークできない。
    if (requestPlayerSeek(currentVideoId, target)) {
      resumeTrackingAfterLyricsSeek();
      updateHighlight(target, true);
      const visibleRow = practiceFullscreen ? practiceFullscreen.querySelector('.ytmls-full-list')?.children[i] : div;
      if (!lyricsFindPressed || !lightFoundWord(visibleRow, lyricsFindPressed)) flashSeekLine(visibleRow);
    }
  });
}
