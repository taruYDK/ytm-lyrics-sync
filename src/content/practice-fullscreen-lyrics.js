// A song is loaded in the player (playing or paused), with lyrics or not.
function practiceHasSong() {
  return (
    STATE.lines.length > 0 ||
    Boolean(
      String(navigator.mediaSession?.metadata?.title || document.querySelector(YTM_BAR_TITLE)?.textContent || '').trim()
    )
  );
}
function updatePracticeFullscreenHeader(box) {
  // Runs on every refresh: YouTube Music often swaps the cover after the new lyrics are shown.
  // Without lyrics nothing was recorded for this song (or the last song's is still there): the
  // playing song's own, as the browser's media info or the player bar give it.
  let titleText = STATE.lastDisplayedTitle || '';
  let artistText = STATE.lastDisplayedArtist || '';
  if (!STATE.lines.length) {
    const media = navigator.mediaSession?.metadata;
    titleText = String(media?.title || document.querySelector(YTM_BAR_TITLE)?.textContent || '').trim();
    artistText = String(media?.artist || '').trim();
  }
  titleText = titleText || '歌詞';
  const heading = box.querySelector('.ytmls-full-head h1');
  // Another song (not the first fill): the title and artist come in from a little smaller, as the cover
  // crossfades, instead of switching in one frame.
  const titleChanged = heading.textContent !== titleText && Boolean(heading.textContent);
  if (heading.textContent !== titleText) heading.textContent = titleText;
  const artist = box.querySelector('.ytmls-full-artist');
  if (artist.textContent !== artistText) artist.textContent = artistText;
  artist.hidden = !artistText;
  if (titleChanged && playerFeedbackEnabled()) {
    for (const el of [heading, artist]) {
      if (typeof el.animate === 'function') {
        el.animate(
          [
            {opacity: 0, scale: '.96'},
            {opacity: 1, scale: '1'}
          ],
          {duration: 460, easing: 'cubic-bezier(.2,.8,.3,1)'}
        );
      }
    }
  }
  const image = document.querySelector(`${YTM_BAR_COVER},ytmusic-player #song-image img`);
  const base = image?.getAttribute('src') || image?.currentSrc || image?.src || '';
  const cover = box.querySelector('.ytmls-full-cover');
  if (cover.dataset.base !== base) {
    cover.dataset.base = base;
    // The same cover at 1200px (cover-sharpen.js; the player bar's is a small thumbnail shown large), or
    // the picture as it is when there is no larger one or it does not load.
    const large = typeof largeCoverUrl === 'function' ? largeCoverUrl(base) : '';
    const old = cover.getAttribute('src');
    if (base) {
      cover.onerror = large
        ? () => {
            cover.onerror = null;
            if (cover.dataset.base === base) cover.src = base;
          }
        : null;
      cover.src = large || base;
      const slides = globalThis.ytmlsCrossfadeImage?.(cover, old);
      // With a plain crossfade, a short grow from 96% (scale: added to the pause's transform, not replacing it).
      // Not melted into the window: it has no edges there to grow.
      if (old && !slides && !box.melt && playerFeedbackEnabled() && typeof cover.animate === 'function') {
        cover.animate([{scale: '.96'}, {scale: '1'}], {duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)'});
      }
    } else {
      cover.removeAttribute('src');
    }
  }
  if (cover.hidden !== !base) {
    cover.hidden = !base;
    if (box.meltGlow) box.meltGlow.hidden = !base;
  }
}
// A new song: the last song's lyrics drift up a little and fade (as the artwork crossfades, about
// the same time), while the new ones rise in from below (staggerLyricsIn). The old lines are moved
// into a copy of the list laid exactly over it, so the list itself is free for the new song at once.
const PRACTICE_LEAVE_MS = 420;
function markPracticeShownLine(box, list) {
  const shown = box.shownIndex;
  if (!Number.isInteger(shown) || shown < 0 || !list.children[shown]) return;
  for (let i = 0; i < list.children.length; i++) {
    const row = list.children[i];
    const distance = Math.abs(i - shown);
    row.classList.toggle('active', i === shown);
    row.classList.toggle('ytmls-active', i === shown);
    row.classList.toggle('ytmls-near', distance === 1);
    row.classList.toggle('ytmls-middle', distance === 2);
    row.classList.toggle('ytmls-upcoming', i > shown);
  }
}
function leavePracticeLyrics(box, list) {
  if (
    !list.querySelector(':scope > .ytmls-full-line') ||
    typeof list.animate !== 'function' ||
    typeof playerFeedbackEnabled !== 'function' ||
    !playerFeedbackEnabled()
  ) {
    return false;
  }
  box.querySelectorAll(':scope > .ytmls-full-list-leaving').forEach(old => old.remove());
  const boxRect = box.getBoundingClientRect();
  const rect = list.getBoundingClientRect();
  if (!rect.height) return false;
  const style = getComputedStyle(list);
  const ghost = document.createElement('div');
  // As faint as the list was (the outro dims the list itself, which the copy is not).
  const from = Number.parseFloat(style.opacity);
  const opacity = Number.isFinite(from) ? from : 1;
  ghost.className = 'ytmls-full-list-leaving';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, {
    left: rect.left - boxRect.left + 'px',
    top: rect.top - boxRect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
    padding: style.padding,
    textAlign: style.textAlign,
    maskImage: style.maskImage
  });
  const top = list.scrollTop;
  // The current line as last shown (the song change can clear it a moment before the lines leave).
  if (!list.querySelector(':scope > .active')) markPracticeShownLine(box, list);
  ghost.append(...list.childNodes);
  box.append(ghost);
  ghost.scrollTop = top;
  const leave = ghost.animate(
    [
      {transform: 'translateY(0)', opacity},
      {transform: 'translateY(-12px)', opacity: 0}
    ],
    {duration: PRACTICE_LEAVE_MS, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards'}
  );
  const done = () => ghost.remove();
  leave.finished.then(done, done);
  return true;
}
// Moving between the two layouts (lyrics on the right / no lyrics, all in the middle): the artwork,
// title and controls glide from where they were to where they go (measured before and after the
// change, then moved back and let go), instead of jumping. Not when the view has just opened (the
// first layout), nor with motion off.
function setPracticeNoLyrics(box, value, list) {
  if (box.dataset.noLyrics === value) return;
  const now = box.querySelector('.ytmls-full-now');
  const glide =
    box.dataset.noLyrics !== undefined &&
    typeof now?.animate === 'function' &&
    typeof playerFeedbackEnabled === 'function' &&
    playerFeedbackEnabled();
  // The form (全画面：操作の形) says what moves: the controls, the title in them, the artwork at the title.
  // Each glides by what it moves within the one around it.
  const parts = glide ? [now, ...now.querySelectorAll('.ytmls-full-head, .ytmls-full-cover')] : [];
  const places = () => parts.map(el => el.getBoundingClientRect());
  const before = places();
  box.dataset.noLyrics = value;
  const after = places();
  if (!before[0]?.width || !after[0].width) return;
  const easing = typeof glassMorphEasing === 'function' ? glassMorphEasing() : 'cubic-bezier(.2,.9,.25,1.02)';
  let moved = false;
  parts.forEach((el, i) => {
    if (!after[i].width) return;
    const from = side => before[i][side] - (i ? before[i - 1][side] : 0);
    const to = side => after[i][side] - (i ? after[i - 1][side] : 0);
    const dx = from('left') - to('left');
    const dy = from('top') - to('top');
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    moved = true;
    el.animate([{translate: `${dx}px ${dy}px`}, {translate: '0px 0px'}], {duration: 640, easing});
  });
  if (!moved) return;
  // The note under it (no lyrics) comes in as the move ends.
  if (value === 'true' && typeof list?.animate === 'function') {
    list.animate(
      [
        {opacity: 0, transform: 'translateY(8px)'},
        {opacity: 1, transform: 'none'}
      ],
      {duration: 420, delay: 360, easing: 'ease-out', fill: 'backwards'}
    );
  }
}
// The same lines with something new in them (ふりがな, 和訳): only the rows that changed, softly.
function updateFullscreenLines(box, list) {
  const rows = listEl?.children;
  if (
    !STATE.lines.length ||
    STATE.lines !== box.renderedLines ||
    STATE.displayedVideoId !== box.renderedVideoId ||
    practiceVideoId() !== box.renderedVideoId ||
    list.children.length !== STATE.lines.length ||
    rows?.length !== STATE.lines.length ||
    typeof easeLyricsChange !== 'function'
  ) {
    return false;
  }
  const changed = [];
  for (let i = 0; i < rows.length; i++) {
    // The text with its readings and what stands under it, in the order they come in.
    const shape = row => Array.from(row.querySelectorAll('rt, .ytmls-extra'), part => part.textContent).join('\n');
    const own = list.children[i];
    if (own.textContent !== rows[i].textContent || shape(own) !== shape(rows[i]) || hasFadedParts(own)) changed.push(i);
  }
  if (!changed.length) return true;
  const change = () => {
    for (const i of changed) {
      list.children[i].replaceChildren(...Array.from(rows[i].childNodes, node => node.cloneNode(true)));
    }
  };
  easeLyricsChange(list, change, () => {
    const row = list.children[practiceFullIndex];
    if (row && performance.now() >= (box.manualUntil || 0)) scrollFullscreenTo(box, list, row, false);
  });
  return true;
}
function refreshPracticeFullscreen() {
  const box = practiceFullscreen;
  if (!box || box.inert) return;
  if (!STATE.enabled) {
    closePracticeFullscreen(false);
    return;
  }
  paintPracticeBackground(box);
  updatePracticeFullscreenHeader(box);
  const sig = [
    STATE.displayedVideoId,
    STATE.activeCandidateId,
    practiceExtrasGeneration,
    STATE.lines.length,
    STATE.lines.length ? '' : STATE.isSearching ? 'searching' : STATE.statusText || ''
  ].join(':');
  const list = box.querySelector('.ytmls-full-list');
  if (sig !== practiceFullSignature && updateFullscreenLines(box, list)) practiceFullSignature = sig;
  if (sig !== practiceFullSignature) {
    practiceFullSignature = sig;
    practiceFullIndex = -1;
    const restoreFocus = list.contains(document.activeElement);
    // The song changed (another song, or its lyrics cleared while the next ones are looked for): the
    // old lines leave with a drift up. Not for other lyrics of the same song or a translation added.
    const songChanged =
      box.renderedLines?.length > 0 &&
      STATE.lines !== box.renderedLines &&
      (!STATE.lines.length || STATE.displayedVideoId !== box.renderedVideoId);
    const left = songChanged && !restoreFocus && leavePracticeLyrics(box, list);
    if (STATE.lines !== box.renderedLines) box.shownIndex = -1;
    box.renderedLines = STATE.lines;
    box.renderedVideoId = STATE.displayedVideoId;
    // Lyrics that come back after leaving (looked for again) rise in too.
    if (left) box.staggeredFor = null;
    list.replaceChildren();
    if (restoreFocus) box.focus({preventScroll: true});
    const renderedId = STATE.displayedVideoId;
    const renderedLines = STATE.lines;
    for (let i = 0; i < STATE.lines.length; i++) {
      const b = document.createElement('button');
      b.className = 'ytmls-full-line ytmls-line';
      b.append(...[...(listEl?.children[i]?.childNodes || [])].map(x => x.cloneNode(true)));
      if (!b.childNodes.length) b.textContent = STATE.lines[i].text;
      b.addEventListener('keydown', e => handlePracticeLineKey(e, renderedId, renderedLines, b));
      b.addEventListener('click', () => {
        if (practiceCurrent(renderedId, renderedLines)) {
          box.manualUntil = 0;
          box.pendingFollow = true;
          practiceSeek(i);
        }
      });
      list.append(b);
    }
    if (!STATE.lines.length) {
      const empty = document.createElement('div');
      empty.className = 'ytmls-full-empty';
      const main = document.createElement('p');
      main.className = 'ytmls-full-empty-main';
      const sub = document.createElement('p');
      sub.className = 'ytmls-full-empty-sub';
      if (STATE.isSearching) {
        main.textContent = '歌詞を探しています…';
        sub.textContent = '';
      } else {
        main.textContent = 'この曲の歌詞はありません';
        sub.textContent = noLyricsReason();
      }
      sub.hidden = !sub.textContent;
      empty.append(main, sub);
      list.append(empty);
      // After the old lyrics left: the note rises in from below as the new lyrics would.
      if (left && typeof empty.animate === 'function') {
        empty.animate(
          [
            {transform: 'translateY(16px)', opacity: 0},
            {transform: 'none', opacity: 1}
          ],
          {duration: 520, delay: PRACTICE_LEAVE_MS * 0.5, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards'}
        );
      }
    }
    // No lyrics found for this song (not while they are looked for): the artwork, title and controls
    // move to the middle of the screen, with a quiet note under them (apple-shell.css data-no-lyrics).
    // From one such song to the next it stays so until the next one's are known.
    updateFullscreenNoLyrics(box, !STATE.lines.length && (!STATE.isSearching || Boolean(box.noLyrics)));
    // The same lines drawn again after the next song started (their look is kept until they leave).
    if (STATE.lines.length && STATE.lines === box.renderedLines && practiceVideoId() !== box.renderedVideoId) {
      markPracticeShownLine(box, list);
    }
    // On opening and with each new song's lyrics (not when the same lines are drawn again).
    if (STATE.lines.length && box.staggeredFor !== renderedId) {
      box.staggeredFor = renderedId;
      if (typeof staggerLyricsIn === 'function') staggerLyricsIn(list);
    }
  }
  syncPracticeFullscreenTracking();
}
// A row's words, kept until the row is drawn again (its words are then new elements).
const practiceWordCache = new WeakMap();
function practiceRowWords(row) {
  let words = practiceWordCache.get(row);
  if (!words || (words.length && (!words[0].isConnected || (words[0].parentNode && !row.contains(words[0]))))) {
    words = row.querySelectorAll('.ytmls-word');
    practiceWordCache.set(row, words);
  }
  return words;
}
// Called at every frame while the view is open: the lines here follow the lyrics panel's.
function syncPracticeFullscreenTracking() {
  const box = practiceFullscreen;
  if (!box || !fullscreenShowsThisSong(box)) return;
  // Looked up once (it was searched for at every frame).
  if (!box.fullList?.isConnected) box.fullList = box.querySelector('.ytmls-full-list');
  const list = box.fullList;
  const tracking = practiceCurrent(STATE.displayedVideoId);
  const index = tracking ? STATE.currentIndex : -1;
  const before = practiceFullIndex;
  // The song was just skipped or has ended: the player is at 0:00 before the next song is known, and
  // the lines all lit up for that moment.
  if (index < 0 && before >= 0 && globalThis.ytmlsAppleControls?.betweenSongs?.()) return;
  const changed = index !== before;
  if (index >= 0) box.shownIndex = index;
  markFullscreenView(box, tracking, index);
  if (changed) {
    markFullscreenLines(list, before, index);
    practiceFullIndex = index;
    box.pendingFollow = true;
  }
  const row = list.children[index];
  const original = listEl?.children[index];
  if (row && original) {
    copyWordProgress(original, row);
    copyLineFill(original.firstElementChild, row.firstElementChild);
  }
  if (changed) clearLeftLineFills(list, row);
  if (tracking && row && box.pendingFollow && performance.now() >= (box.manualUntil || 0)) {
    scrollFullscreenTo(box, list, row, changed);
    box.pendingFollow = false;
  }
}

// False while there is nothing to follow: the view then keeps the look it had.
// - The next song has started but its lyrics have not replaced these yet: they keep the blur and the
//   current line until they leave, instead of all lighting up for a moment.
// - The next song's lyrics are here but not drawn in this view yet (the next tick): the old ones do
//   not follow the new song's lines.
// - No lyrics: the old lines, moved out to leave, take their look from the view (blur, dimming).
//   The outro dimming is the one exception: it is set on the list, which now holds the note for the
//   next song (この曲の歌詞はありません showed faint when the last song ended in its outro).
//   The next-song card still comes in (outro-next.js, the last 20 s of a song without lyrics): opened
//   during it, the view got none.
function fullscreenShowsThisSong(box) {
  if (!STATE.enabled) return true;
  if (!STATE.lines.length) {
    markFullscreen(box, 'outro', 'false');
    if (typeof nextSongDue === 'function' && nextSongDue()) placeOutroNextCards();
    return false;
  }
  if (box.renderedVideoId && box.renderedVideoId !== STATE.displayedVideoId) return false;
  return !(box.renderedLines === STATE.lines && box.renderedVideoId && practiceVideoId() !== box.renderedVideoId);
}

// Written only when it changes (an attribute written at every frame, even unchanged, is work for
// the browser's style checks).
function markFullscreen(box, name, value) {
  if (box.dataset[name] !== value) box.dataset[name] = value;
}
function markFullscreenView(box, tracking, index) {
  markFullscreen(box, 'wordTracking', tracking ? 'silky' : 'off');
  markFullscreen(box, 'wordGlow', STATE.wordGlow === false ? 'off' : 'on');
  markFullscreen(box, 'trackingMode', tracking ? 'auto' : 'off');
  markFullscreen(box, 'focusFade', tracking && index >= 0 && STATE.focusFade !== false ? 'on' : 'off');
  const outro = Boolean(tracking && STATE.lyricsOutro);
  markFullscreen(box, 'outro', String(outro));
  // Also while the last line is still being sung (checkSongEnd), without the dimming.
  if (tracking && typeof nextSongDue === 'function' && nextSongDue()) placeOutroNextCards();
}

function markFullscreenLines(list, before, index) {
  // Leaving a line (or jumping back): its word glow and the in-between lines' sung words cleared, as in the panel.
  if ((STATE.syncLevel === 'word' || STATE.syncLevel === 'syllable') && typeof clearWordStates === 'function') {
    clearWordStates(list.children, before, index);
  }
  for (let i = 0; i < list.children.length; i++) {
    const classes = list.children[i].classList;
    const distance = index >= 0 ? Math.abs(i - index) : 999;
    classes.toggle('active', i === index);
    classes.toggle('ytmls-active', i === index);
    classes.toggle('ytmls-near', distance === 1);
    classes.toggle('ytmls-middle', distance === 2);
    classes.toggle('ytmls-upcoming', index >= 0 && i > index);
  }
}

// The words of both rows, looked up once per row (it searched both rows at every frame).
function copyWordProgress(original, row) {
  const source = practiceRowWords(original);
  const target = practiceRowWords(row);
  for (let i = 0; i < source.length && i < target.length; i++) {
    const word = source[i];
    const copy = target[i];
    if (copy.className !== word.className) copy.className = word.className;
    const css = word.style.cssText;
    if (copy.style.cssText !== css) copy.style.cssText = css;
  }
}

// A line timed by the line: how far its text has filled (tracking.js updateLineFill).
function copyLineFill(fill, copy) {
  if (!fill?.classList.contains('ytmls-line-text') || !copy?.classList.contains('ytmls-line-text')) return;
  if (copy.style.cssText !== fill.style.cssText) copy.style.cssText = fill.style.cssText;
  const filling = fill.classList.contains('ytmls-filling');
  if (copy.classList.contains('ytmls-filling') !== filling) copy.classList.toggle('ytmls-filling', filling);
  // With furigana the fill is on the pieces (only the one it is passing changes).
  if (fill.dataset.readingParts !== 'true') return;
  for (let i = 0; i < fill.children.length && i < copy.children.length; i++) {
    const value = fill.children[i].ytmlsFill;
    const part = copy.children[i];
    if (!value || part.ytmlsFill === value) continue;
    part.ytmlsFill = value;
    part.style.setProperty('--ytmls-word-progress', value);
  }
}

// The lines left behind lose their fill (the copies were made while one was being sung).
function clearLeftLineFills(list, row) {
  for (const text of list.querySelectorAll('.ytmls-line-text.ytmls-filling')) {
    if (text.parentElement === row) continue;
    text.removeAttribute('style');
    text.classList.remove('ytmls-filling');
    for (const part of text.children) {
      part.ytmlsFill = '';
      part.style?.removeProperty('--ytmls-word-progress');
    }
  }
}

// Moves the list so this line stands at the chosen height (歌詞の止まる位置).
function scrollFullscreenTo(box, list, row, changed) {
  const rect = list.getBoundingClientRect();
  const lineRect = row.getBoundingClientRect();
  const waveOffset = typeof lyricsWaveOffset === 'function' ? lyricsWaveOffset(row) : 0;
  const center = list.scrollTop + lineRect.top - waveOffset - rect.top + lineRect.height / 2;
  const height = list.clientHeight;
  const focusHeight = (height * STATE.trackingPosition) / 100;
  // Room under the last line, so that it too can stand there (style.css).
  const tail = Math.round(height - focusHeight) + 'px';
  if (list.style.getPropertyValue('--ytmls-full-tail') !== tail) list.style.setProperty('--ytmls-full-tail', tail);
  const top = Math.max(0, center - focusHeight);
  const smooth = changed && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  cancelAnimationFrame(box.scrollFrame || 0);
  box.scrollFrame = 0;
  delete box.dataset.browsing;
  // Apple Music-style wave (each line on its own spring); otherwise the older whole-list move.
  if (
    smooth &&
    typeof lyricsWaveScroll === 'function' &&
    lyricsWaveScroll(list, row, Math.min(top, Math.max(0, list.scrollHeight - list.clientHeight)))
  ) {
    return;
  }
  if (smooth && typeof lyricsScrollEase === 'function') {
    animateFullscreenScroll(box, list, top);
  } else {
    if (typeof cancelLyricsWave === 'function') cancelLyricsWave(list);
    list.scrollTo({top, behavior: 'instant'});
  }
}
// Same gentle overshoot as the lyrics panel; manual scrolling stops it.
function animateFullscreenScroll(box, list, target) {
  const start = list.scrollTop;
  const startedAt = performance.now();
  const bounce = !document.documentElement.classList.contains('ytmls-extra-motion-disabled');
  const duration = bounce ? Math.min(560, Math.max(400, 360 + Math.abs(target - start) * 0.3)) : 260;
  const step = now => {
    box.scrollFrame = 0;
    if (practiceFullscreen !== box || performance.now() < (box.manualUntil || 0)) return;
    const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
    list.scrollTo({top: start + (target - start) * lyricsScrollEase(progress, bounce), behavior: 'instant'});
    if (progress < 1) box.scrollFrame = requestAnimationFrame(step);
  };
  box.scrollFrame = requestAnimationFrame(step);
}
