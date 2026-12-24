function resumeTrackingAfterLyricsSeek() {
  // An explicit seek is not a stale previous-track timestamp or manual browsing.
  clearTrackStartGuard();
  manualScrollUntil = 0;
  pendingReturnToCurrent = true;
  STATE.currentIndex = -1;
  STATE.currentWordIndex = -1;
  scheduleTrackingRealignment();
}

// ---------- 手動スクロール制御 ----------
function pauseAutoScrollFromUser() {
  cancelLyricsFollowScroll(true);
  manualScrollUntil = performance.now() + STATE.manualScrollReturnMs;
  pendingReturnToCurrent = true;
  if (typeof updateHelpfulUi === 'function') updateHelpfulUi();
  if (typeof restartReturnCountdown === 'function' && typeof panelEl !== 'undefined') {
    restartReturnCountdown(panelEl?.querySelector('#ytmls-helpful .ytmls-return-ring'), STATE.manualScrollReturnMs);
  }
}

function isManualScrollPaused() {
  return performance.now() < manualScrollUntil;
}

// easeOutBack with a gentle overshoot (about 6%) when bouncing; easeOutCubic otherwise.
function lyricsScrollEase(progress, bounce) {
  if (!bounce) return 1 - Math.pow(1 - progress, 3);
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(progress - 1, 3) + c1 * Math.pow(progress - 1, 2);
}

let lyricScrollFrame = 0;
function cancelLyricsFollowScroll(keepVisual = false) {
  if (lyricScrollFrame) cancelAnimationFrame(lyricScrollFrame);
  lyricScrollFrame = 0;
  if (listEl) cancelLyricsWave(listEl, keepVisual);
}

// ---------- Apple Music のような追従：行ごとのばね、下の行ほど少し遅れて動く ----------
// The list jumps to its new scroll position at once, then every line near the view starts where
// it was on screen and rides its own spring home, each a little after the line above (a wave).
const LYRICS_WAVE_MS = 760;
const LYRICS_WAVE_STEP_MS = 34;
const LYRICS_WAVE_MAX_STEPS = 9;
let lyricsSpringCurve = '';
// A damped spring (stiffness 140, damping 17: about 4% overshoot), sampled into CSS linear().
function lyricsWaveEasing() {
  if (lyricsSpringCurve) return lyricsSpringCurve;
  const k = 140;
  const c = 17;
  const dt = 1 / 2000;
  const points = [];
  const samples = 48;
  let x = 1;
  let v = 0;
  let t = 0;
  for (let i = 0; i <= samples; i++) {
    const until = ((LYRICS_WAVE_MS / 1000) * i) / samples;
    while (t < until) {
      v += (-k * x - c * v) * dt;
      x += v * dt;
      t += dt;
    }
    points.push(i === samples ? 1 : Math.round((1 - x) * 10000) / 10000);
  }
  return (lyricsSpringCurve = 'linear(' + points.join(', ') + ')');
}

function lyricsWaveAllowed(scroller) {
  const root = document.documentElement.classList;
  return (
    typeof scroller?.children?.[0]?.animate === 'function' &&
    !root.contains('ytmls-extra-motion-disabled') &&
    !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
}

// Stops the wave. keepVisual (the person scrolled by hand mid-move): the lines stay where they are
// on screen instead of jumping to where the wave was taking them.
function cancelLyricsWave(scroller, keepVisual = false) {
  const moves = scroller?.ytmlsWave;
  if (!moves || !moves.length) return;
  scroller.ytmlsWave = null;
  const anchor = keepVisual ? (moves.find(move => move.anchor) || moves[0]).line : null;
  const before = anchor?.isConnected ? anchor.getBoundingClientRect().top : null;
  for (const move of moves) move.animation.cancel();
  if (before !== null) {
    const shift = anchor.getBoundingClientRect().top - before;
    if (Math.abs(shift) >= 0.5) scroller.scrollTop += shift;
  }
}

// Puts the list there at once, and remembers where: its scroll event can come late (a busy computer),
// and was then taken for someone scrolling, so the lyrics stopped following for some seconds.
function placeLyrics(scroller, top) {
  scroller.scrollTo({left: 0, top, behavior: 'instant'});
  scroller.ytmlsPlaced = scroller.scrollTop;
}

// Moves scroller to target with the wave. Returns false when it cannot (the caller scrolls plainly).
function lyricsWaveScroll(scroller, anchorLine, target) {
  if (!lyricsWaveAllowed(scroller)) return false;
  const lines = scroller.children;
  const count = lines.length;
  const anchorIndex = Array.prototype.indexOf.call(lines, anchorLine);
  if (anchorIndex < 0) return false;
  const box = scroller.getBoundingClientRect();
  const delta = target - scroller.scrollTop;
  const margin = scroller.clientHeight * 0.25;
  const low = box.top - margin;
  const high = box.bottom + margin;
  // Lines on screen before or after the move (where they are now, with any wave still running).
  const near = r => (r.top < high && r.bottom > low) || (r.top - delta < high && r.bottom - delta > low);
  const picked = [];
  for (let i = anchorIndex; i >= 0; i--) {
    const r = lines[i].getBoundingClientRect();
    if (!near(r)) break;
    picked.push([i, r.top]);
  }
  for (let i = anchorIndex + 1; i < count; i++) {
    const r = lines[i].getBoundingClientRect();
    if (!near(r)) break;
    picked.push([i, r.top]);
  }
  cancelLyricsWave(scroller);
  placeLyrics(scroller, target);
  const easing = lyricsWaveEasing();
  const moves = [];
  for (const [i, top] of picked) {
    const line = lines[i];
    const dy = top - line.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) continue;
    // The line that was singing and the new one go first; the rest follow one after another.
    const step = Math.min(LYRICS_WAVE_MAX_STEPS, Math.max(0, i - anchorIndex + 1));
    const animation = line.animate([{translate: `0 ${dy}px`}, {translate: '0 0'}], {
      duration: LYRICS_WAVE_MS,
      delay: step * LYRICS_WAVE_STEP_MS,
      easing,
      fill: 'backwards'
    });
    const move = {line, animation, anchor: i === anchorIndex};
    animation.onfinish = () => {
      if (scroller.ytmlsWave) scroller.ytmlsWave = scroller.ytmlsWave.filter(other => other !== move);
    };
    moves.push(move);
  }
  scroller.ytmlsWave = moves.length ? moves : null;
  return true;
}

// How far a line is shifted by a wave still running (its translate), to find where it rests.
function lyricsWaveOffset(line) {
  const value = typeof getComputedStyle === 'function' ? getComputedStyle(line).translate : '';
  const parts = String(value || '').split(/\s+/);
  const y = parseFloat(parts[1]);
  return Number.isFinite(y) ? y : 0;
}

// A line of more rows than fit between the list's fades (large letters, a small window, an open pane):
// the row being sung stands at the chosen height, instead of the middle of the line. Its rows are
// measured once, when the list moves to it.
const LYRICS_FADE = {top: 56, bottom: 44}; // where they end (style.css #ytmls-list)
let tallLine = null;
let lineSung = {index: -1, reached: 0}; // up to which word, or share of the text

// Each row of a line: where it is in it, and up to which word (or share of the text) it goes.
function lyricLineRows(lineEl, lineTop) {
  const rows = [];
  const add = (rect, upTo) => {
    const last = rows[rows.length - 1];
    if (last && rect.top - lineTop < (last.top + last.bottom) / 2) {
      last.top = Math.min(last.top, rect.top - lineTop);
      last.bottom = Math.max(last.bottom, rect.bottom - lineTop);
      last.upTo = upTo;
    } else rows.push({top: rect.top - lineTop, bottom: rect.bottom - lineTop, upTo});
  };
  const words = lineEl.querySelectorAll('.ytmls-word');
  if (words.length) words.forEach((word, i) => add(word.getBoundingClientRect(), i));
  else {
    const parts = Array.from(lineEl.querySelector('.ytmls-line-text')?.getClientRects() || []);
    const whole = parts.reduce((sum, part) => sum + part.width, 0) || 1;
    let sum = 0;
    for (const part of parts) add(part, (sum += part.width) / whole);
  }
  return rows;
}
function lyricRowAt(rows, reached) {
  const at = rows.findIndex(row => reached <= row.upTo + 0.0001);
  return at < 0 ? rows.length - 1 : at;
}

// How far below the line's top the chosen height falls.
function lyricLineFocus(lineEl, lineRect, height, focusHeight) {
  const middle = lineRect.height / 2;
  const room = 12; // a line's own space above and below its text
  // A long word rises a little, and its furigana with it (lyrics-motion.css).
  const rise = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(lineEl).fontSize) * 0.22 || 0 : 0;
  const start = LYRICS_FADE.top - room + rise;
  const end = height - LYRICS_FADE.bottom + room;
  tallLine = null;
  if (focusHeight - middle >= start && focusHeight + middle <= end) return middle;
  const rows = lyricLineRows(lineEl, lineRect.top);
  if (rows.length < 2) return middle;
  const at = lyricRowAt(rows, lineSung.index === STATE.currentIndex ? lineSung.reached : 0);
  tallLine = {lineEl, rows, at};
  // No further than needed to see its first and its last row.
  const top = focusHeight - (rows[at].top + rows[at].bottom) / 2;
  return focusHeight - Math.min(start, Math.max(top, Math.min(start, end - lineRect.height)));
}
function followTallLine(index, lineEl, reached) {
  lineSung = {index, reached};
  if (!tallLine || tallLine.lineEl !== lineEl || lyricRowAt(tallLine.rows, reached) === tallLine.at) return;
  if (!isManualScrollPaused()) scrollCurrentLineIntoView(lineEl);
}

function scrollCurrentLineIntoView(lineEl, behavior = 'smooth') {
  if (!lineEl || !listEl) return false;
  // Behind the fullscreen lyrics (the page is not drawn then, practice.js): measuring the panel's
  // lines would make the browser lay out the hidden page at once, at every line. It is put back in
  // place when the view closes.
  if (document.documentElement.classList.contains('ytmls-fullscreen-still')) {
    pendingReturnToCurrent = true;
    return false;
  }
  // A wave still running is left in place here: lyricsWaveScroll measures where its lines are on
  // screen before replacing it, so a new line arriving mid-wave carries on smoothly. Every other
  // way of moving cancels it first.
  if (lyricScrollFrame) cancelAnimationFrame(lyricScrollFrame);
  lyricScrollFrame = 0;
  lyricsAtTop = null; // it moves from here (lyrics-lines.js)
  const scroller = listEl;
  const height = scroller.clientHeight;
  if (!height) {
    pendingReturnToCurrent = true;
    return false;
  }
  // The same place in every form of the Now Playing page: as if the list were as long as in the
  // others where it ends higher (apple-shell.js, playerLookPlaces: shorter).
  const shorter = Number(document.documentElement.dataset?.ytmlsShorter) || 0;
  const focusHeight = ((height + shorter) * STATE.trackingPosition) / 100;
  const listRect = scroller.getBoundingClientRect();
  const lineRect = lineEl.getBoundingClientRect();
  const start = scroller.scrollTop;
  const desired = Math.max(
    0,
    start +
      (lineRect.top - lyricsWaveOffset(lineEl) - listRect.top) +
      lyricLineFocus(lineEl, lineRect, height, focusHeight) -
      focusHeight
  );
  const tail = Math.max(0, height - focusHeight - 180) + 'px';
  if (scroller.style.getPropertyValue('--ytmls-trailing-space') !== tail) {
    scroller.style.setProperty('--ytmls-trailing-space', tail);
  }
  const target = Math.min(desired, Math.max(0, scroller.scrollHeight - height));
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A bounded animation follows promptly, independent of the browser's variable
  // native smooth-scroll duration. 'instant' bypasses CSS scroll-behavior:smooth.
  if (behavior === 'auto' || reducedMotion || Math.abs(target - start) < 1) {
    autoScrollUntil = performance.now() + 150;
    cancelLyricsWave(scroller);
    placeLyrics(scroller, target);
    return true;
  }
  // Apple Music-style: each line on its own spring, the lower ones a little later.
  autoScrollUntil = performance.now() + 150;
  if (lyricsWaveScroll(scroller, lineEl, target)) return true;
  cancelLyricsWave(scroller);
  // Without the Web Animations API: the whole list overshoots slightly and settles.
  const bounce = !document.documentElement.classList.contains('ytmls-extra-motion-disabled');
  const distance = Math.abs(target - start);
  const duration = bounce
    ? Math.min(520, Math.max(380, 340 + distance * 0.4))
    : Math.min(190, Math.max(110, 95 + distance * 0.1));
  const startedAt = performance.now();
  autoScrollUntil = startedAt + duration + 150;
  function step(now) {
    lyricScrollFrame = 0;
    if (
      listEl !== scroller ||
      !scroller.isConnected ||
      !lineEl.isConnected ||
      !STATE.enabled ||
      !STATE.hasSync ||
      isManualScrollPaused()
    ) {
      return;
    }
    const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
    const eased = lyricsScrollEase(progress, bounce);
    placeLyrics(scroller, start + (target - start) * eased);
    autoScrollUntil = now + 150;
    if (progress < 1) lyricScrollFrame = requestAnimationFrame(step);
  }
  lyricScrollFrame = requestAnimationFrame(step);
  return true;
}

let trackingLayoutFrame = 0;
let trackingResizeObserver = null;
let trackingBoundList = null;
function scheduleTrackingRealignment() {
  if (trackingLayoutFrame) return;
  trackingLayoutFrame = requestAnimationFrame(() => {
    trackingLayoutFrame = 0;
    if (!STATE.enabled || !STATE.hasSync || STATE.contextInvalidated || !listEl || !listEl.clientHeight) return;
    if (isManualScrollPaused()) {
      pendingReturnToCurrent = true;
      return;
    }
    if (!canTrackCurrentPlayback(getVideoElement())) return;
    const line = listEl.children[STATE.currentIndex];
    if (line && scrollCurrentLineIntoView(line, 'auto')) pendingReturnToCurrent = false;
  });
}

function bindScrollInteraction() {
  if (!listEl || trackingBoundList === listEl) return;
  trackingBoundList = listEl;
  if (trackingResizeObserver) trackingResizeObserver.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    trackingResizeObserver = new ResizeObserver(scheduleTrackingRealignment);
    trackingResizeObserver.observe(listEl);
  }
  window.addEventListener('resize', scheduleTrackingRealignment, {passive: true});

  // ホイール・タッチ・キー操作は確実にユーザー操作として扱う。
  listEl.addEventListener('wheel', pauseAutoScrollFromUser, {passive: true});
  listEl.addEventListener('touchstart', pauseAutoScrollFromUser, {passive: true});
  listEl.addEventListener('touchmove', pauseAutoScrollFromUser, {passive: true});
  listEl.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
      pauseAutoScrollFromUser();
    }
  });

  // スクロールバーをドラッグした場合も拾う。自動scrollIntoView中のscrollは除外。
  const list = listEl;
  const sizeNow = () => `${list.clientWidth}|${list.clientHeight}|${list.scrollHeight}`;
  let size = sizeNow();
  listEl.addEventListener(
    'scroll',
    () => {
      // Behind the fullscreen lyrics the page is not drawn (practice.js) and the list can scroll by
      // itself: that is not someone scrolling.
      if (document.documentElement.classList.contains('ytmls-fullscreen-still')) return;
      if (performance.now() <= autoScrollUntil || Math.abs(list.scrollTop - list.ytmlsPlaced) < 1) return;
      // The list or its lines changed size (the window, the page's form): the browser moved it to fit.
      const now = sizeNow();
      if (now !== size) {
        size = now;
        return;
      }
      pauseAutoScrollFromUser();
    },
    {passive: true}
  );
}

// ---------- 同期ハイライト ----------
function findCurrentLineIndex(currentTime) {
  if (!STATE.lines.length) return -1;
  let lo = 0;
  let hi = STATE.lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = STATE.lines[mid].time;
    if (t == null || t > currentTime) {
      hi = mid - 1;
    } else {
      ans = mid;
      lo = mid + 1;
    }
  }
  return ans;
}

// The fill runs a little ahead; the next word is taken at that same moment, so a word does not wait
// full for 65ms and the next one then start a third filled (a stop and a jump at each word: with
// lyrics timed by the character, the line went forward in steps).
const WORD_LOOK_AHEAD = 0.065;
function sungWordIndex(line, currentTime) {
  let at = -1;
  for (let wi = 0; wi < line.words.length; wi++) {
    const start = Number(line.words[wi] && line.words[wi].time);
    if (!Number.isFinite(start)) continue;
    if (start > currentTime + WORD_LOOK_AHEAD) break;
    at = wi;
  }
  return at;
}

const trackingWordElements = new WeakMap();
function updateWordHighlight(lineIndex, currentTime) {
  if (!listEl || lineIndex < 0) return;
  const line = STATE.lines[lineIndex];
  if (!line || !Array.isArray(line.words) || !line.words.length) return;

  const lineEl = listEl.children[lineIndex];
  if (!lineEl) return;
  let wordsRebuilt = false;
  let wordEls = trackingWordElements.get(lineEl);
  if (!wordEls || !wordEls.length || !wordEls[0].isConnected || !wordEls[wordEls.length - 1].isConnected) {
    wordEls = lineEl.querySelectorAll('.ytmls-word');
    trackingWordElements.set(lineEl, wordEls);
    wordsRebuilt = true;
  }

  const lookAhead = WORD_LOOK_AHEAD;
  const currentWord = sungWordIndex(line, currentTime);

  const wordChanged = wordsRebuilt || STATE.currentWordIndex !== currentWord;

  // 単語が変わった瞬間だけ、前後の単語の確定状態を更新。
  // 毎フレーム全単語を書き換えないので、DOM負荷を大幅に下げて滑らかにする。
  if (wordChanged) {
    wordEls.forEach((el, wi) => {
      const sung = wi < currentWord;
      const current = wi === currentWord;
      el.classList.toggle('ytmls-word-sung', Boolean(sung));
      el.classList.toggle('ytmls-word-current', Boolean(current));
      if (wi < currentWord) el.style.setProperty('--ytmls-word-progress', '100%');
      else if (wi > currentWord) el.style.setProperty('--ytmls-word-progress', '0%');
    });
    STATE.currentWordIndex = currentWord;
    followTallLine(lineIndex, lineEl, Math.max(0, currentWord));
  }

  if (currentWord < 0 || !wordEls[currentWord]) return;

  const word = line.words[currentWord] || {};
  const start = Number(word.time);
  const nextStart = currentWord + 1 < line.words.length ? Number(line.words[currentWord + 1].time) : NaN;
  let end = Number(word.end);
  if (!Number.isFinite(end) || !Number.isFinite(start) || end <= start) {
    if (Number.isFinite(nextStart) && nextStart > start) end = nextStart;
    else if (Number.isFinite(line.end) && line.end > start) end = Number(line.end);
    else end = start + 0.65;
  }
  if (wordChanged) markLongWord(wordEls[currentWord], end - start);

  // 少しだけ先読み + 端を丸めて、ぬるぬる見せる（単語の光り方はこれだけ）。
  // Only the ends that stand alone are eased: where a word runs straight into the next one (lyrics
  // timed by the character), the fill keeps going at the same pace across them instead of slowing
  // down and starting up again at every character.
  const raw = Math.max(0, Math.min(1, (currentTime + lookAhead - start) / Math.max(0.08, end - start)));
  const previous = currentWord > 0 ? line.words[currentWord - 1] : null;
  const previousEnd = previous
    ? Number.isFinite(Number(previous.end)) && Number(previous.end) > Number(previous.time)
      ? Number(previous.end)
      : start
    : NaN;
  const joinedIn = Number.isFinite(previousEnd) && start - previousEnd < 0.05;
  const joinedOut = Number.isFinite(nextStart) && nextStart - end < 0.05;
  const progress =
    joinedIn && joinedOut
      ? raw
      : joinedIn
        ? 1 - (1 - raw) * (1 - raw)
        : joinedOut
          ? raw * raw
          : raw * raw * (3 - 2 * raw);
  const currentEl = wordEls[currentWord];
  const progressValue = (progress * 100).toFixed(3) + '%';
  if (currentEl.style.getPropertyValue('--ytmls-word-progress') !== progressValue) {
    currentEl.style.setProperty('--ytmls-word-progress', progressValue);
  }
  const sung = progress >= 0.999;
  if (currentEl.classList.contains('ytmls-word-sung') !== sung) currentEl.classList.toggle('ytmls-word-sung', sung);
}

// Lyrics timed by the line: the line being sung fills from left to right, from its start to the next
// line's (style.css .ytmls-line-text), so they move along like lyrics timed by the word. Only the
// line's own text box; a line that has words of its own is filled by the words.
const LINE_FILL_MAX_SECONDS = 12;
// Off with the setting 行ごとの歌詞を左から塗る (sync lineFill): the line being sung lights up whole,
// as before. lineFillLeft: a fill was written since, to take off once when the setting goes off.
let lineFillLeft = false;
// How much of a line has been sung, from 0 to 1.
function lineSungProgress(lineIndex, currentTime) {
  const line = STATE.lines[lineIndex];
  const start = Number(line?.time);
  if (!Number.isFinite(start)) return 0;
  let end = NaN;
  for (let i = lineIndex + 1; i < STATE.lines.length; i++) {
    const next = Number(STATE.lines[i]?.time);
    if (Number.isFinite(next) && next > start) {
      end = next;
      break;
    }
  }
  if (Number.isFinite(Number(line.end)) && Number(line.end) > start) {
    end = Number.isFinite(end) ? Math.min(end, Number(line.end)) : Number(line.end);
  }
  // A long gap after the line (an instrumental part): it fills over its singing, not over the gap.
  if (!Number.isFinite(end) || end - start > LINE_FILL_MAX_SECONDS) {
    end = start + Math.min(LINE_FILL_MAX_SECONDS, Math.max(2, String(line.text || '').length * 0.28));
  }
  return Math.max(0, Math.min(1, (currentTime - start) / (end - start)));
}
function updateLineFill(lineIndex, currentTime, fill = true) {
  const row = listEl?.children[lineIndex];
  const box = row?.firstElementChild;
  if (!box?.classList.contains('ytmls-line-text') || !Number.isFinite(Number(STATE.lines[lineIndex]?.time))) return;
  const progress = lineSungProgress(lineIndex, currentTime);
  followTallLine(lineIndex, row, progress);
  if (!fill) return;
  const value = (progress * 100).toFixed(2) + '%';
  // With furigana, each piece fills its own share of the line. The progress is written on the pieces,
  // held within each one's share, so only the piece the fill is passing changes: written on the line
  // it is inherited, and every piece (text and furigana) was styled again at every frame.
  if (box.dataset.readingParts === 'true') {
    if (box.style.getPropertyValue('--ytmls-word-progress')) {
      box.style.removeProperty('--ytmls-word-progress');
      if (!box.style.length) box.removeAttribute('style');
    }
    for (const part of box.children) {
      const share = part.ytmlsShare;
      const own = share ? (Math.max(share[0], Math.min(share[1], progress)) * 100).toFixed(2) + '%' : value;
      if (part.ytmlsFill !== own) {
        part.ytmlsFill = own;
        part.style.setProperty('--ytmls-word-progress', own);
      }
    }
    if (!box.classList.contains('ytmls-filling')) box.classList.add('ytmls-filling');
    lineFillLeft = true;
    return;
  }
  if (box.style.getPropertyValue('--ytmls-word-progress') !== value) {
    box.style.setProperty('--ytmls-word-progress', value);
    // The rules look for this class, not for the style attribute: a [style*=…] rule is matched again
    // for every piece of the line each time the value is written (at every frame).
    if (!box.classList.contains('ytmls-filling')) box.classList.add('ytmls-filling');
  }
  lineFillLeft = true;
}
// Other lines show no fill (a line left or jumped past).
function clearLineFill(children, idx) {
  if (typeof listEl?.querySelectorAll !== 'function') return;
  for (const box of listEl.querySelectorAll('.ytmls-line-text.ytmls-filling')) {
    if (box.parentElement === children[idx]) continue;
    box.style.removeProperty('--ytmls-word-progress');
    box.classList?.remove('ytmls-filling');
    if (box.dataset?.readingParts === 'true') {
      for (const part of box.children) {
        part.ytmlsFill = '';
        part.style.removeProperty('--ytmls-word-progress');
      }
    }
    // The empty style attribute goes too: lines filled once are not looked through again.
    if (!box.style.length) box.removeAttribute('style');
  }
}

// A word held for a long time (a sustained note) rises higher and glows brighter while it is
// sung, slowly over the time it is held, like Apple Music; it settles with the others when sung.
// Only when the word's own end is known or the next word is far enough away.
const LONG_WORD_SECONDS = 0.9;
// It grows by 4.5%, but by no more than a twentieth of a letter at each side: a long one ("あなたの声を")
// covered the letters beside it, and at the start of a row it was cut off at the list's edge.
const LONG_WORD_GROW = 0.09;
function longWordGrow(text) {
  let letters = 0; // its width, in full-width letters
  for (const letter of String(text || '').trim()) letters += letter > '\u2e7f' ? 1 : 0.55;
  return letters > 2 ? (1 + LONG_WORD_GROW / letters).toFixed(4) : '';
}
function markLongWord(el, seconds) {
  const long = Number.isFinite(seconds) && seconds >= LONG_WORD_SECONDS;
  if (el.classList.contains('ytmls-word-long') !== long) el.classList.toggle('ytmls-word-long', long);
  setOwnProperty(el, '--ytmls-word-hold', long ? Math.min(4, seconds).toFixed(2) + 's' : '');
  setOwnProperty(el, '--ytmls-word-grow', long ? longWordGrow(el.textContent) : '');
}
function setOwnProperty(el, name, value) {
  if (el.style.getPropertyValue(name) === value) return;
  if (value) el.style.setProperty(name, value);
  else el.style.removeProperty(name);
}

// After the last sung line has ended (the outro), the lyrics dim slowly; back at once on a seek
// into the lyrics or with the next song. An empty last line (an end marker) does not count.
function lyricsOutroReached(idx, time) {
  const lines = STATE.lines;
  let last = lines.length - 1;
  while (last >= 0 && !String(lines[last]?.text || '').trim()) last--;
  if (last < 0 || idx < last) return false;
  if (idx > last) return true;
  const line = lines[last];
  let end = Number(line.end);
  if (!Number.isFinite(end) || end <= line.time) {
    const words = Array.isArray(line.words) ? line.words : [];
    const tail = words[words.length - 1];
    end = Number(tail?.end);
    if (!Number.isFinite(end) || end <= line.time) end = Number(line.time) + 5;
  }
  return time >= end + 0.4;
}
function setLyricsOutro(outro) {
  STATE.lyricsOutro = outro;
  const value = outro ? 'true' : 'false';
  const panel = typeof panelEl !== 'undefined' ? panelEl : null;
  if (panel && panel.dataset.outro !== value) panel.dataset.outro = value;
  if (typeof showOutroNext === 'function') void showOutroNext(outro);
}

// Leaving a line: its last word no longer counts as the one being sung (it kept the current word's
// glow and colour, from rules that are not limited to the active line). Jumping back: the lines
// between are not sung yet, so their words lose the sung state as well (they showed as sung when
// they came round again, until their first word started).
function clearWordStates(children, previous, idx) {
  if (!Number.isInteger(previous) || previous < 0) return;
  const reset = (lineEl, unsing) => {
    if (!lineEl) return;
    for (const word of lineEl.querySelectorAll(
      '.ytmls-word-current, .ytmls-word-long' + (unsing ? ', .ytmls-word-sung' : '')
    )) {
      word.classList.remove('ytmls-word-current', 'ytmls-word-long');
      word.style.removeProperty('--ytmls-word-hold');
      word.style.removeProperty('--ytmls-word-grow');
      if (unsing) {
        word.classList.remove('ytmls-word-sung');
        word.style.setProperty('--ytmls-word-progress', '0%');
      }
    }
  };
  reset(children[previous], previous > idx);
  for (let i = Math.max(0, idx + 1); i < previous && i < children.length; i++) reset(children[i], true);
}

function updateHighlight(currentTime, force = false, seekedMedia = null) {
  if (!STATE.hasSync || !STATE.lines.length || !listEl) return false;

  // 曲切り替え直後のvideo要素は旧曲のcurrentTimeを一瞬保持する。
  // canTrackの解除直後にも古いtimeupdateが1回飛ぶことがあるため、
  // 呼び出し元から渡された時刻ではなく「今この瞬間のmedia.currentTime」を再読込し、
  // さらに次曲開始ガードで不自然な前方ジャンプを拒否する。
  const media = getVideoElement();
  if (!canTrackCurrentPlayback(media)) return false;
  // A completed seek on the current media can precede the next bridge sample.
  // Use the media's new time for this event only, after the track identity check.
  // During the track-start guard a seeked event may still carry the previous track's time.
  const seekTime =
    seekedMedia && seekedMedia === media && !media.seeking && !STATE.trackStartGuardActive ? media.currentTime : null;
  const safeCurrentTime = Number.isFinite(seekTime) && seekTime >= 0 ? seekTime : getGuardedPlaybackTime(media);
  if (safeCurrentTime == null) return false;

  STATE.pendingInitialHighlight = false;
  STATE.lastTrackingPulseAt = performance.now();

  const adjustedTime = Math.max(
    0,
    safeCurrentTime + timingOffsetSeconds(safeCurrentTime, getAuthoritativeDuration(media))
  );
  const idx = findCurrentLineIndex(adjustedTime);
  const firstHighlight = STATE.currentIndex < 0;
  const changedLine = idx !== STATE.currentIndex;
  const children = listEl.children;

  if (changedLine || force) {
    const previous = STATE.currentIndex;
    STATE.currentIndex = idx;
    const words = STATE.lines[idx]?.words?.length;
    const reached = words
      ? Math.max(0, sungWordIndex(STATE.lines[idx], adjustedTime))
      : lineSungProgress(idx, adjustedTime);
    lineSung = {index: idx, reached}; // before the list moves there (lyricLineFocus)
    STATE.currentWordIndex = -1;
    if (changedLine && (STATE.syncLevel === 'word' || STATE.syncLevel === 'syllable')) {
      clearWordStates(children, previous, idx);
    }

    for (let i = 0; i < children.length; i++) {
      const isActive = i === idx;
      const distance = idx >= 0 ? Math.abs(i - idx) : 999;
      children[i].classList.toggle('ytmls-active', isActive);
      children[i].classList.toggle('ytmls-near', !isActive && distance <= 1);
      children[i].classList.toggle('ytmls-middle', !isActive && distance === 2);
      children[i].classList.toggle('ytmls-upcoming', idx >= 0 && i > idx);
    }

    if (idx >= 0 && children[idx]) {
      if (isManualScrollPaused()) {
        // ハイライト追跡は続けるが、ユーザーが読んでいる位置は奪わない。
        pendingReturnToCurrent = true;
      } else {
        pendingReturnToCurrent = !scrollCurrentLineIntoView(children[idx], firstHighlight ? 'auto' : 'smooth');
      }
    }
  }

  // 手動スクロールが止まって設定時間が経ったら現在位置へ戻す。
  if (pendingReturnToCurrent && !isManualScrollPaused() && idx >= 0 && children[idx]) {
    pendingReturnToCurrent = !scrollCurrentLineIntoView(children[idx], 'auto');
  }

  if (idx >= 0 && (STATE.syncLevel === 'word' || STATE.syncLevel === 'syllable')) {
    updateWordHighlight(idx, adjustedTime);
  }
  const lineFillOn = STATE.lineFill !== false;
  if (changedLine || force) clearLineFill(children, idx);
  if (!lineFillOn && lineFillLeft) {
    clearLineFill(children, -1);
    lineFillLeft = false;
  }
  if (idx >= 0) updateLineFill(idx, adjustedTime, lineFillOn);
  const outro = lyricsOutroReached(idx, adjustedTime);
  if (STATE.lyricsOutro !== outro) setLyricsOutro(outro);
}
function trackingDisplayVisible() {
  // Fullscreen lyrics mirror the normal rows, even if the lyrics tab is hidden.
  return (
    typeof lyricsWasVisible === 'undefined' ||
    lyricsWasVisible ||
    (typeof practiceFullscreen !== 'undefined' && Boolean(practiceFullscreen))
  );
}

function startTrackingLoop() {
  if (trackingRaf) return;

  const frame = () => {
    const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
    try {
      trackingFrame();
    } finally {
      if (started) globalThis.ytmlsPerfAdd?.('lyrics tracking frames', performance.now() - started);
    }
  };
  // With nothing to follow (off, no timed lyrics, not shown, paused) the loop stops instead of
  // waking at every frame: the tick (every 300ms) starts it again, and so do play and seeked.
  const trackingFrame = () => {
    trackingRaf = 0;
    if (STATE.contextInvalidated) return;
    if (!STATE.enabled || !STATE.hasSync) return;
    if (!trackingDisplayVisible()) return;
    const video = videoEl && videoEl.isConnected ? videoEl : getVideoElement();
    // A paused seek is updated by seeked. A pending manual-scroll return
    // still needs one update when its timeout has elapsed (the tick looks again).
    if (video?.paused === true && !(pendingReturnToCurrent && !isManualScrollPaused())) return;
    trackingRaf = requestAnimationFrame(frame);
    // updateHighlight performs the playback guard once for this frame.
    if (updateHighlight(getAuthoritativePlaybackTime(video) || 0) === false) return;
    if (typeof syncPracticeFullscreenTracking === 'function') syncPracticeFullscreenTracking();
  };

  trackingRaf = requestAnimationFrame(frame);
}

function restartLyricsSearch(message = '歌詞を再検索中…') {
  if (!STATE.enabled) return;
  STATE.searchGeneration += 1;
  STATE.lastTrackKey = null;
  STATE.trackCandidateKey = '';
  STATE.trackCandidateSince = 0;
  manualScrollUntil = 0;
  pendingReturnToCurrent = false;
  clearLyricsForNewTrack(message);
  setTimeout(tick, 20);
  setTimeout(tick, 180);
}

function resetTrackingForPlaybackChange(message = '歌詞を探し中…') {
  markPlaybackTransition(getVideoId());
  STATE.searchGeneration += 1;
  STATE.lastTrackKey = null;
  STATE.trackCandidateKey = '';
  STATE.trackCandidateSince = 0;
  manualScrollUntil = 0;
  pendingReturnToCurrent = false;
  clearLyricsForNewTrack(message);
  setTimeout(tick, 60);
  setTimeout(tick, 260);
}

function ensureVideoListener() {
  const video = getVideoElement();
  if (!video) {
    startTrackingLoop();
    return;
  }

  if (video !== videoEl) {
    if (videoEl && videoTimeUpdateHandler) {
      videoEl.removeEventListener('timeupdate', videoTimeUpdateHandler);
      if (videoForceUpdateHandler) {
        videoEl.removeEventListener('seeked', videoForceUpdateHandler);
        videoEl.removeEventListener('play', videoForceUpdateHandler);
      }
      videoEl.removeEventListener('ended', videoEndedHandler);
      videoEl.removeEventListener('loadedmetadata', videoMetadataHandler);
    }

    videoEl = video;
    videoTimeUpdateHandler = () => {
      if (
        !STATE.enabled ||
        !videoEl ||
        videoEl.ended ||
        !trackingDisplayVisible() ||
        videoEl.paused === true ||
        !canTrackCurrentPlayback(videoEl)
      ) {
        return;
      }
      // timeupdate は再生中に何度も来るため force=true にしない。
      // 同じ行への smooth scroll を連続発行すると、曲切替後まで旧スクロールが残る原因になる。
      updateHighlight(getAuthoritativePlaybackTime(videoEl) || 0, false);
    };
    videoForceUpdateHandler = event => {
      if (!STATE.enabled || !video.isConnected || video !== getVideoElement() || video.ended) return;
      startTrackingLoop();
      const seekedMedia = event?.type === 'seeked' ? video : null;
      if (updateHighlight(getAuthoritativePlaybackTime(video) || 0, true, seekedMedia) === false) return;
      if (typeof syncPracticeFullscreenTracking === 'function') syncPracticeFullscreenTracking();
    };
    videoEndedHandler = () => {
      if (!STATE.enabled) return;
      beginEndedPlaybackTransition();
      STATE.searchGeneration += 1;
      STATE.lastTrackKey = null;
      STATE.trackCandidateKey = '';
      STATE.trackCandidateSince = 0;
      manualScrollUntil = 0;
      pendingReturnToCurrent = false;
      clearLyricsForNewTrack('次の曲の歌詞を待っています…');
      openLyricsTabForTrack();
      setTimeout(tick, 60);
      setTimeout(tick, 260);
    };
    videoMetadataHandler = () => {
      if (!STATE.enabled) return;
      const currentVideoId = getAuthoritativeVideoId();
      if (STATE.displayedVideoId && currentVideoId && STATE.displayedVideoId !== currentVideoId) {
        resetTrackingForPlaybackChange('歌詞を探し中…');
        return;
      }
      STATE.currentIndex = -1;
      STATE.currentWordIndex = -1;
      resetLyricsScrollPosition();
      canTrackCurrentPlayback(videoEl);
      setTimeout(tick, 80);
    };
    videoEl.addEventListener('timeupdate', videoTimeUpdateHandler);
    videoEl.addEventListener('seeked', videoForceUpdateHandler);
    videoEl.addEventListener('play', videoForceUpdateHandler);
    videoEl.addEventListener('ended', videoEndedHandler);
    videoEl.addEventListener('loadedmetadata', videoMetadataHandler);
  }

  // timeupdateだけでなくrequestAnimationFrameでも追跡し、単語/音節の細かいタイミングも追う。
  startTrackingLoop();
}
