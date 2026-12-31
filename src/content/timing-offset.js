// ---------- 曲ごとの歌詞タイミング補正 ----------
const TRACK_TIMING_OFFSETS_STORAGE_KEY = 'ytmlsTrackTimingOffsetsV174';
const TRACK_TIMING_OFFSET_LIMIT_MS = 20000;

let trackTimingPreview = null;
let trackTimingRenderedVideoId = '';
// 歌い出しで押して合わせる: its note, and the song its 元に戻す belongs to (the note goes back to
// the explanation when another song plays).
let trackTimingTapNoteEl = null;
let trackTimingTapVideoId = '';
const TAP_NOTE_DEFAULT = 'どの行の歌い出しでも、何回でも押せます。';

function clampTrackOffsetMs(value) {
  return Math.max(
    -TRACK_TIMING_OFFSET_LIMIT_MS,
    Math.min(TRACK_TIMING_OFFSET_LIMIT_MS, Math.round((Number(value) || 0) / 100) * 100)
  );
}

// The lyric at a correction's start, so it is clear which part of the song it moves: the line sung
// there, or the next line when it falls before the lyrics or in a gap.
function trackTimingLyricAt(position, duration) {
  if (!Number.isFinite(duration) || duration <= 0 || !STATE.lines?.length) return '';
  const time = position * duration;
  let text = '';
  try {
    text = String(globalThis.ytmlsLyricAt?.(time + 0.05, duration) || '');
  } catch (_) {}
  if (!text || text === '♪') {
    // Lyric time, as the lines are timed (the correction in effect there applied).
    let lyricTime = time;
    try {
      if (typeof timingOffsetSeconds === 'function') {
        lyricTime = time + (Number(timingOffsetSeconds(time, duration)) || 0);
      }
    } catch (_) {}
    const lineText = line =>
      String((typeof editableLineText === 'function' ? editableLineText(line) : line.text) || '');
    const next = STATE.lines.find(line => Number(line.time) >= lyricTime - 0.05 && lineText(line).trim());
    text = next ? lineText(next) : '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

// A timing value changing (+0.2秒 → +0.3秒): the new number slides in from below when it grows and
// from above when it shrinks, instead of being swapped at once. Not with the animations setting off,
// with reduced motion, or for an element that is not on screen.
function rollOffsetText(el, text) {
  if (!el || el.textContent === text) return;
  const number = value => {
    const match = String(value).match(/[+-]?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : NaN;
  };
  const before = number(el.textContent);
  const after = number(text);
  el.textContent = text;
  if (typeof el.animate !== 'function' || !el.isConnected || !el.getClientRects?.().length) return;
  if (document.documentElement?.classList.contains('ytmls-extra-motion-disabled')) return;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return;
  for (const running of el.getAnimations?.() || []) running.cancel();
  const from = after > before ? '.6em' : '-.6em';
  el.animate(
    [
      {transform: `translateY(${from})`, opacity: 0},
      {transform: 'none', opacity: 1}
    ],
    {duration: 240, easing: 'cubic-bezier(.2, .9, .3, 1.15)'}
  );
}

function formatOffsetMs(value, withSign = true) {
  const ms = Number(value) || 0;
  const sec = ms / 1000;
  if (Math.abs(sec) < 0.0001) return '0.0秒';
  const sign = withSign && sec > 0 ? '+' : '';
  return `${sign}${sec.toFixed(1)}秒`;
}

function getTrackOffsetVideoId(forLyrics = false) {
  if (forLyrics && STATE.displayedVideoId) return String(STATE.displayedVideoId);
  return String(getAuthoritativeVideoId() || STATE.displayedVideoId || STATE.lastKnownVideoId || '');
}

function getTrackTimingPoints(videoId = getTrackOffsetVideoId(true)) {
  const id = String(videoId || '');
  if (!id) return [{position: 0, offsetMs: 0}];
  if (trackTimingPreview?.videoId === id) return trackTimingPreview.points.map(point => ({...point}));
  const entry = STATE.trackTimingOffsets && STATE.trackTimingOffsets[id];
  if (entry && typeof entry === 'object') {
    if (Array.isArray(entry.points) && entry.points.length) {
      const byPosition = new Map();
      for (const point of entry.points) {
        const rawPosition = Number(point && (point.position ?? point.progress ?? point.ratio));
        if (!Number.isFinite(rawPosition)) continue;
        const position = Math.max(0, Math.min(1, rawPosition));
        // 昔の保存データには曲末の欄が必ずある。今は必要な位置に自分で足す方式なので、引き継がない。
        if (position >= 1) continue;
        byPosition.set(Math.round(position * 1000000), {
          position,
          offsetMs: clampTrackOffsetMs(point && point.offsetMs)
        });
      }
      const points = Array.from(byPosition.values()).sort((a, b) => a.position - b.position);
      if (points.length) {
        if (points[0].position > 0) points.unshift({position: 0, offsetMs: points[0].offsetMs});
        return points;
      }
    }
    const startMs = clampTrackOffsetMs(entry.offsetMs);
    return [{position: 0, offsetMs: startMs}];
  }
  const legacyMs = clampTrackOffsetMs(entry);
  return [{position: 0, offsetMs: legacyMs}];
}

function effectiveTimingOffsetMs(playbackTime = null, duration = null) {
  const points = getTrackTimingPoints(getTrackOffsetVideoId(true));
  const media = getVideoElement();
  const time =
    playbackTime != null && Number.isFinite(Number(playbackTime))
      ? Number(playbackTime)
      : getAuthoritativePlaybackTime(media);
  const total =
    duration != null && Number.isFinite(Number(duration)) && Number(duration) > 0
      ? Number(duration)
      : getAuthoritativeDuration(media);
  return interpolateTimingOffsetMs(points, time, total);
}

function timingOffsetSeconds(playbackTime = null, duration = null) {
  return effectiveTimingOffsetMs(playbackTime, duration) / 1000;
}

function playbackTimeForLyricsTime(lyricsTime, duration = null) {
  const lyricsSeconds = Number(lyricsTime);
  if (!Number.isFinite(lyricsSeconds)) return 0;
  // 表示時刻 = 再生時刻 + 位置別補正。補正量も再生位置で変わるため、
  // 歌詞クリック時は数回の逆算で正しい実再生位置を求める。
  let target = Math.max(0, lyricsSeconds - timingOffsetSeconds(lyricsSeconds, duration));
  for (let i = 0; i < 3; i++) {
    target = Math.max(0, lyricsSeconds - timingOffsetSeconds(target, duration));
  }
  return target;
}

function loadTrackTimingOffsets() {
  try {
    chrome.storage.local.get({[TRACK_TIMING_OFFSETS_STORAGE_KEY]: {}}, data => {
      const stored = data && data[TRACK_TIMING_OFFSETS_STORAGE_KEY];
      STATE.trackTimingOffsets = stored && typeof stored === 'object' ? stored : {};
      STATE.trackTimingOffsetsLoaded = true;
      updateTrackTimingControl();
      const media = getVideoElement();
      if (media && STATE.hasSync && canTrackCurrentPlayback(media)) {
        STATE.currentIndex = -1;
        STATE.currentWordIndex = -1;
        updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
      }
    });
  } catch (_) {
    STATE.trackTimingOffsetsLoaded = true;
  }
}

// A press is shown at once and saved after it. The word that an earlier press was saved comes back late
// (a slow computer, quick presses): taken as it is, it put the value back, and the next press counted
// from there (one press was lost). So a song being saved here keeps the value it has here, until a
// second after its last save has ended.
const trackTimingSaves = new Map(); // video id → {left: saves not ended yet, until}
function saveTrackTimingOffsets(videoId = getTrackOffsetVideoId(false)) {
  if (!videoId) return;
  const saves = trackTimingSaves.get(videoId) || {left: 0, until: 0};
  trackTimingSaves.set(videoId, saves);
  saves.left += 1;
  return sendUserDataMutation({
    action: 'entry',
    key: TRACK_TIMING_OFFSETS_STORAGE_KEY,
    videoId,
    entry: STATE.trackTimingOffsets[videoId] || null
  })
    .catch(reportSaveError)
    .finally(() => {
      saves.left -= 1;
      saves.until = performance.now() + 1000;
    });
}
// The timings saved (here, in another tab, or on the backup page).
function takeSavedTrackTiming(value) {
  const saved = {...(value && typeof value === 'object' ? value : {})};
  for (const [videoId, saves] of trackTimingSaves) {
    if (!saves.left && performance.now() > saves.until) {
      trackTimingSaves.delete(videoId);
      continue;
    }
    const here = STATE.trackTimingOffsets?.[videoId];
    if (here) saved[videoId] = here;
    else delete saved[videoId];
  }
  STATE.trackTimingOffsets = saved;
}

function saveCurrentTrackTimingPoints(points, renderPoints = true, persist = true) {
  const videoId = getTrackOffsetVideoId(false);
  if (!videoId) return;
  const normalized = Array.from(points || [])
    .map(point => ({
      position: Math.max(0, Math.min(1, Number(point.position) || 0)),
      offsetMs: clampTrackOffsetMs(point.offsetMs)
    }))
    .sort((a, b) => a.position - b.position);
  if (!normalized.length || normalized[0].position > 0) normalized.unshift({position: 0, offsetMs: 0});
  if (!persist) {
    trackTimingPreview = {videoId, points: normalized};
  } else {
    trackTimingPreview = null;
    if (!STATE.trackTimingOffsets || typeof STATE.trackTimingOffsets !== 'object') STATE.trackTimingOffsets = {};
    const isDefault = normalized.length === 1 && normalized[0].offsetMs === 0;
    if (isDefault) {
      delete STATE.trackTimingOffsets[videoId];
    } else {
      STATE.trackTimingOffsets[videoId] = {
        points: normalized,
        // 古いバージョンへ戻した場合にも曲頭・曲末の値を読めるよう残す。
        offsetMs: normalized[0].offsetMs,
        endOffsetMs: normalized[normalized.length - 1].offsetMs,
        title: String(STATE.stablePlayerTitle || STATE.lastDisplayedTitle || ''),
        artist: String(STATE.stablePlayerArtist || STATE.lastDisplayedArtist || ''),
        updatedAt: Date.now()
      };
    }
    saveTrackTimingOffsets(videoId);
  }
  STATE.currentIndex = -1;
  STATE.currentWordIndex = -1;
  updateTrackTimingControl(renderPoints);
  const media = getVideoElement();
  if (media && STATE.hasSync && canTrackCurrentPlayback(media)) {
    updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
  }
}

function setCurrentTrackTimingPointOffset(position, value, renderPoints = true, persist = true) {
  const points = getTrackTimingPoints(getTrackOffsetVideoId(false));
  const target = Math.max(0, Math.min(1, Number(position) || 0));
  let closestIndex = 0;
  for (let index = 1; index < points.length; index++) {
    if (Math.abs(points[index].position - target) < Math.abs(points[closestIndex].position - target)) {
      closestIndex = index;
    }
  }
  points[closestIndex] = {...points[closestIndex], offsetMs: clampTrackOffsetMs(value)};
  saveCurrentTrackTimingPoints(points, renderPoints, persist);
}

// 歌い出しで押して合わせる: pressed when a line is heard starting. The line whose start is nearest
// to where the lyrics are now (with the timing as it is) is taken as the one heard, and the
// correction in effect here is moved by the difference, so that line now starts with the singing.
// A press comes a little after the sound (TAP_REACTION_SECONDS is taken off). Says what it did.
const TAP_REACTION_SECONDS = 0.15;
const TAP_SEARCH_SECONDS = 8;
function tapTrackTimingToLine() {
  const media = getVideoElement();
  const duration = getAuthoritativeDuration(media);
  const now = Number(getAuthoritativePlaybackTime(media));
  if (!STATE.lines?.length || !Number.isFinite(now)) return {message: '曲を再生しながら押してください。'};
  const heard = Math.max(0, now - TAP_REACTION_SECONDS);
  const shown = heard + timingOffsetSeconds(heard, duration);
  let best = null;
  for (const line of STATE.lines) {
    const time = Number(line?.time);
    if (!Number.isFinite(time) || !editableLineText(line).trim()) continue;
    const distance = Math.abs(time - shown);
    if (!best || distance < best.distance) best = {line, time, distance};
  }
  if (!best || best.distance > TAP_SEARCH_SECONDS) {
    return {message: '歌い出しの瞬間に押してください。'};
  }
  const points = getTrackTimingPoints(getTrackOffsetVideoId(false));
  const ratio = Number.isFinite(duration) && duration > 0 ? heard / duration : 0;
  const point = points.reduce(
    (found, candidate) => (candidate.position <= ratio + 0.000001 ? candidate : found),
    points[0]
  );
  const deltaMs = Math.round((best.time - shown) * 1000);
  const next = clampTrackOffsetMs(point.offsetMs + deltaMs);
  trackTimingSelectedPosition = point.position;
  setCurrentTrackTimingPointOffset(point.position, next);
  rippleTimedLine(listEl?.children[STATE.lines.indexOf(best.line)]);
  const text = editableLineText(best.line).trim();
  // Short: the result fits on the one line under the button (the new value shows on the slider's row).
  const name = text.length > 9 ? text.slice(0, 8) + '…' : text;
  if (next === point.offsetMs) return {message: `「${name}」ともう合っています。`};
  const videoId = getTrackOffsetVideoId(false);
  const before = point.offsetMs;
  const position = point.position;
  // Back to what it was, for the same song only (the pane may still be open on another song).
  const undo = () => {
    if (getTrackOffsetVideoId(false) !== videoId) return false;
    trackTimingSelectedPosition = position;
    setCurrentTrackTimingPointOffset(position, before);
    return true;
  };
  return {message: `「${name}」に合わせました。`, undo, before};
}

function addCurrentTrackTimingPoint() {
  const videoId = getTrackOffsetVideoId(false);
  const media = getVideoElement();
  const currentTime = getAuthoritativePlaybackTime(media);
  const duration = getAuthoritativeDuration(media);
  if (!videoId || !Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return;
  const position = Math.max(0, Math.min(0.999999, currentTime / duration));
  const points = getTrackTimingPoints(videoId);
  const duplicate = points.find(point => Math.abs(point.position - position) <= Math.max(0.0005, 0.5 / duration));
  if (!duplicate) {
    points.push({position, offsetMs: clampTrackOffsetMs(effectiveTimingOffsetMs(currentTime, duration))});
    // The new one is the one to adjust next.
    trackTimingSelectedPosition = position;
    saveCurrentTrackTimingPoints(points);
  } else {
    // One is here already: that one opens (nothing happened on the press before).
    trackTimingSelectedPosition = duplicate.position;
    updateTrackTimingControl();
  }
}

function removeCurrentTrackTimingPoint(position) {
  const target = Number(position);
  if (!Number.isFinite(target) || target <= 0) return;
  const points = getTrackTimingPoints(getTrackOffsetVideoId(false)).filter(
    point => Math.abs(point.position - target) > 0.000001
  );
  if (trackTimingSelectedPosition !== null && Math.abs(trackTimingSelectedPosition - target) <= 0.000001) {
    trackTimingSelectedPosition = null;
  }
  saveCurrentTrackTimingPoints(points);
}

function resetCurrentTrackTimingPoints() {
  saveCurrentTrackTimingPoints([{position: 0, offsetMs: 0}]);
}

function formatTrackPosition(position, duration) {
  if (position <= 0) return '曲の最初';
  const seconds = Number.isFinite(duration) && duration > 0 ? Math.max(0, position * duration) : 0;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, '0')} から`;
}

// The track is filled from 0 (the middle) toward the current offset.
function paintTrackTimingRange(range) {
  const percent =
    ((clampTrackOffsetMs(range.value) + TRACK_TIMING_OFFSET_LIMIT_MS) / (TRACK_TIMING_OFFSET_LIMIT_MS * 2)) * 100;
  range.style.setProperty('--from', `${Math.min(50, percent)}%`);
  range.style.setProperty('--to', `${Math.max(50, percent)}%`);
}

function bindTrackTimingRange(range, group, point, videoId) {
  range.addEventListener('pointerdown', () => {
    trackTimingSelectedPosition = point.position;
  });
  range.addEventListener('keydown', () => {
    trackTimingSelectedPosition = point.position;
  });
  range.addEventListener('input', () => {
    paintTrackTimingRange(range);
    if (getTrackOffsetVideoId(false) !== videoId) return;
    rollOffsetText(group.querySelector('.ytmls-track-offset-value'), formatOffsetMs(range.value));
    group.querySelector('.ytmls-track-offset-reset-point').hidden = !Number(range.value);
    setCurrentTrackTimingPointOffset(point.position, range.value, false, false);
  });
  range.addEventListener('change', () => {
    if (getTrackOffsetVideoId(false) !== videoId) return;
    setCurrentTrackTimingPointOffset(point.position, range.value, false, true);
  });
  range.addEventListener('blur', () => {
    // Also commits an input preview if a browser omits change on focus loss.
    if (trackTimingPreview?.videoId === videoId && getTrackOffsetVideoId(false) === videoId) {
      saveCurrentTrackTimingPoints(trackTimingPreview.points, false);
    }
    requestAnimationFrame(renderTrackTimingPoints);
  });
}

const sameTimingPosition = (a, b) => Math.abs(a - b) < 0.000001;

// One correction is open for editing (its slider and buttons); the others are one-line rows that
// open when pressed. By default, the one in effect at the playing position.
function openTrackTimingPoint(points, duration) {
  const time = getAuthoritativePlaybackTime(getVideoElement());
  const ratio = Number.isFinite(time) && Number.isFinite(duration) && duration > 0 ? time / duration : 0;
  const inEffect = points.reduce((found, point) => (point.position <= ratio + 0.000001 ? point : found), points[0]);
  if (trackTimingSelectedPosition === null) return inEffect;
  return points.find(point => sameTimingPosition(point.position, trackTimingSelectedPosition)) || inEffect;
}

function renderTrackTimingPoints() {
  if (!trackTimingPointsEl) return;
  const videoId = getTrackOffsetVideoId(false);
  if (trackTimingPreview && trackTimingPreview.videoId !== videoId) trackTimingPreview = null;
  const focused = document.activeElement;
  const sliding = trackTimingPointsEl.contains(focused) && focused?.classList.contains('ytmls-track-offset-range');
  if (trackTimingRenderedVideoId === videoId && sliding) return;
  trackTimingRenderedVideoId = videoId;

  const points = getTrackTimingPoints(videoId);
  const duration = getAuthoritativeDuration(getVideoElement());
  const openPosition = openTrackTimingPoint(points, duration)?.position ?? 0;
  const signature = [
    videoId,
    Math.round(Number(duration) || 0),
    STATE.lines?.length || 0,
    openPosition.toFixed(6),
    points.map(point => `${point.position.toFixed(6)}:${point.offsetMs}`).join(',')
  ].join('|');
  if (signature === trackTimingPointsSignature && trackTimingPointsEl.childElementCount === points.length) return;
  trackTimingPointsSignature = signature;

  // The values shown before the rows are built again (the ±0.1 buttons rebuild them), so a changed
  // value rolls from its old number (rollOffsetText) instead of just appearing.
  const values = () =>
    Array.from(trackTimingPointsEl.querySelectorAll?.('.ytmls-track-offset-group') || [], group => ({
      position: group.dataset.position,
      element: group.querySelector('.ytmls-track-offset-value')
    }));
  const shownBefore = new Map(values().map(({position, element}) => [position, element?.textContent || '']));
  // The buttons are built again too: the one just pressed keeps the focus (or the pane has it, when that
  // button is gone), so pressing it again with the keyboard and Escape go on working.
  const inside = trackTimingPointsEl.contains(focused);
  const pressed = inside && focused.dataset?.delta;
  trackTimingPointsEl.replaceChildren(
    ...points.map(point =>
      trackTimingRow(point, {
        videoId,
        duration,
        selected: points.length === 1 || sameTimingPosition(point.position, openPosition)
      })
    )
  );
  if (inside) {
    const again = pressed && trackTimingPointsEl.querySelector(`.is-selected [data-delta="${pressed}"]`);
    (again || trackTimingPopoverEl)?.focus?.({preventScroll: true});
  }
  for (const {position, element} of values()) {
    const before = shownBefore.get(position);
    const now = element?.textContent;
    if (!element || !before || before === now) continue;
    element.textContent = before;
    rollOffsetText(element, now);
  }
}

// Open: the value large in the middle over where it starts, 区切りを削除 and リセット beside it, the steps
// at both sides (遅く left, 早く right), the slider under them. Closed: one line (start, lyric, value).
const TRACK_TIMING_ROW_HTML = `
        <div class="ytmls-track-offset-row">
          <span class="ytmls-track-offset-point-label"></span>
          <span class="ytmls-track-offset-lyric"></span>
          <span class="ytmls-track-offset-point-actions">
            <button type="button" class="ytmls-track-offset-delete" hidden>区切りを削除</button>
            <strong class="ytmls-track-offset-value">0.0秒</strong>
            <button type="button" class="ytmls-track-offset-reset-point" hidden>リセット</button>
          </span>
        </div>
        <span class="ytmls-stepper" role="group" aria-label="タイミングを少しずつ動かす">
          <button type="button" data-delta="-500" aria-label="0.5秒遅く">−0.5</button><button type="button" data-delta="-100" aria-label="0.1秒遅く">−0.1</button><button type="button" data-delta="100" aria-label="0.1秒早く">+0.1</button><button type="button" data-delta="500" aria-label="0.5秒早く">+0.5</button>
        </span>
        <div class="ytmls-track-offset-slide"><span>遅く</span><input class="ytmls-track-offset-range" type="range" min="-${TRACK_TIMING_OFFSET_LIMIT_MS}" max="${TRACK_TIMING_OFFSET_LIMIT_MS}" step="100" value="0" aria-label="歌詞タイミング補正" /><span>早く</span></div>`;

function trackTimingRow(point, {videoId, duration, selected}) {
  const place = formatTrackPosition(point.position, duration);
  const group = document.createElement('div');
  const part = name => group.querySelector(`.ytmls-track-offset-${name}`);
  group.className = selected ? 'ytmls-track-offset-group is-selected' : 'ytmls-track-offset-group';
  group.dataset.position = String(point.position);
  group.innerHTML = TRACK_TIMING_ROW_HTML;
  part('point-label').textContent = place;
  part('value').textContent = formatOffsetMs(point.offsetMs);
  const lyric = trackTimingLyricAt(point.position, duration);
  part('lyric').textContent = lyric ? `♪ ${lyric}` : '';
  part('lyric').hidden = !lyric;

  const range = part('range');
  range.value = String(point.offsetMs);
  paintTrackTimingRange(range);
  range.setAttribute('aria-label', `${place}の歌詞タイミング補正`);
  bindTrackTimingRange(range, group, point, videoId);
  for (const button of group.querySelectorAll('[data-delta]')) {
    button.addEventListener('click', () => {
      // The one being edited stays open, even if playback moves on into the next correction.
      trackTimingSelectedPosition = point.position;
      const latest = getTrackTimingPoints(getTrackOffsetVideoId(false));
      const now = latest.find(other => sameTimingPosition(other.position, point.position));
      setCurrentTrackTimingPointOffset(point.position, Number(now?.offsetMs || 0) + Number(button.dataset.delta || 0));
    });
  }
  // Only once moved: there is nothing to take back at 0.
  part('reset-point').hidden = !selected || !point.offsetMs;
  part('reset-point').addEventListener('click', () => {
    trackTimingSelectedPosition = point.position;
    setCurrentTrackTimingPointOffset(point.position, 0);
  });
  if (!selected) {
    const label = `${place}の補正 ${formatOffsetMs(point.offsetMs)}を調整する`;
    makeTrackTimingRowOpenable(group, part('row'), label, point.position);
  } else if (point.position > 0) {
    part('delete').hidden = false;
    part('delete').addEventListener('click', () => removeCurrentTrackTimingPoint(point.position));
  }
  return group;
}

// A closed row: pressing it opens it for editing.
function makeTrackTimingRowOpenable(group, row, label, position) {
  const open = () => {
    trackTimingSelectedPosition = position;
    trackTimingPointsSignature = '';
    renderTrackTimingPoints();
    positionTrackTimingPopover();
  };
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  row.setAttribute('aria-label', label);
  group.addEventListener('click', open);
  row.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    open();
  });
}
