  // ---------- 曲ごとの歌詞タイミング補正 ----------
  const TRACK_TIMING_OFFSETS_STORAGE_KEY = "ytmlsTrackTimingOffsetsV174";
  const TRACK_TIMING_OFFSET_LIMIT_MS = 20000;

  let trackTimingPreview = null;
  let trackTimingRenderedVideoId = "";
  // 歌い出しで押して合わせる: its note, and the song its 元に戻す belongs to (the note goes back to
  // the explanation when another song plays).
  let trackTimingTapNoteEl = null, trackTimingTapVideoId = "";
  const TAP_NOTE_DEFAULT = '歌詞の行が歌い出した瞬間に押すと、ずれを自動で合わせます。';

  function clampTrackOffsetMs(value) {
    return Math.max(-TRACK_TIMING_OFFSET_LIMIT_MS, Math.min(TRACK_TIMING_OFFSET_LIMIT_MS, Math.round((Number(value) || 0) / 100) * 100));
  }

  // The lyric at a correction's start, so it is clear which part of the song it moves: the line sung
  // there, or the next line when it falls before the lyrics or in a gap.
  function trackTimingLyricAt(position, duration) {
    if (!Number.isFinite(duration) || duration <= 0 || !STATE.lines?.length) return '';
    const time = position * duration;
    let text = '';
    try { text = String(globalThis.ytmlsLyricAt?.(time + 0.05, duration) || ''); } catch (_) {}
    if (!text || text === '♪') {
      // Lyric time, as the lines are timed (the correction in effect there applied).
      let lyricTime = time;
      try { if (typeof timingOffsetSeconds === 'function') lyricTime = time + (Number(timingOffsetSeconds(time, duration)) || 0); } catch (_) {}
      const lineText = (line) => String((typeof editableLineText === 'function' ? editableLineText(line) : line.text) || '');
      const next = STATE.lines.find((line) => Number(line.time) >= lyricTime - 0.05 && lineText(line).trim());
      text = next ? lineText(next) : '';
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  // A timing value changing (+0.2秒 → +0.3秒): the new number slides in from below when it grows and
  // from above when it shrinks, instead of being swapped at once. Not with the animations setting off,
  // with reduced motion, or for an element that is not on screen.
  function rollOffsetText(el, text) {
    if (!el || el.textContent === text) return;
    const number = value => { const match = String(value).match(/[+-]?\d+(?:\.\d+)?/); return match ? Number(match[0]) : NaN; };
    const before = number(el.textContent), after = number(text);
    el.textContent = text;
    if (typeof el.animate !== 'function' || !el.isConnected || !el.getClientRects?.().length) return;
    if (document.documentElement?.classList.contains('ytmls-extra-motion-disabled')) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return;
    for (const running of el.getAnimations?.() || []) running.cancel();
    const from = after > before ? '.6em' : '-.6em';
    el.animate([{transform: `translateY(${from})`, opacity: 0}, {transform: 'none', opacity: 1}], {duration: 240, easing: 'cubic-bezier(.2, .9, .3, 1.15)'});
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
    if (!id) return [{ position: 0, offsetMs: 0 }];
    if (trackTimingPreview?.videoId === id) return trackTimingPreview.points.map(point => ({ ...point }));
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
            offsetMs: clampTrackOffsetMs(point && point.offsetMs),
          });
        }
        const points = Array.from(byPosition.values()).sort((a, b) => a.position - b.position);
        if (points.length) {
          if (points[0].position > 0) points.unshift({ position: 0, offsetMs: points[0].offsetMs });
          return points;
        }
      }
      const startMs = clampTrackOffsetMs(entry.offsetMs);
      return [{ position: 0, offsetMs: startMs }];
    }
    const legacyMs = clampTrackOffsetMs(entry);
    return [{ position: 0, offsetMs: legacyMs }];
  }

  function effectiveTimingOffsetMs(playbackTime = null, duration = null) {
    const points = getTrackTimingPoints(getTrackOffsetVideoId(true));
    const media = getVideoElement();
    const time = playbackTime != null && Number.isFinite(Number(playbackTime))
      ? Number(playbackTime)
      : getAuthoritativePlaybackTime(media);
    const total = duration != null && Number.isFinite(Number(duration)) && Number(duration) > 0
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
      chrome.storage.local.get({ [TRACK_TIMING_OFFSETS_STORAGE_KEY]: {} }, (data) => {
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

  function saveTrackTimingOffsets(videoId = getTrackOffsetVideoId(false)) {
    if (!videoId) return;
    return sendUserDataMutation({ action: "entry", key: TRACK_TIMING_OFFSETS_STORAGE_KEY,
      videoId, entry: STATE.trackTimingOffsets[videoId] || null }).catch(reportSaveError);
  }

  function saveCurrentTrackTimingPoints(points, renderPoints = true, persist = true) {
    const videoId = getTrackOffsetVideoId(false);
    if (!videoId) return;
    const normalized = Array.from(points || [])
      .map((point) => ({
        position: Math.max(0, Math.min(1, Number(point.position) || 0)),
        offsetMs: clampTrackOffsetMs(point.offsetMs),
      }))
      .sort((a, b) => a.position - b.position);
    if (!normalized.length || normalized[0].position > 0) normalized.unshift({ position: 0, offsetMs: 0 });
    if (!persist) {
      trackTimingPreview = { videoId, points: normalized };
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
        updatedAt: Date.now(),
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
      if (Math.abs(points[index].position - target) < Math.abs(points[closestIndex].position - target)) closestIndex = index;
    }
    points[closestIndex] = { ...points[closestIndex], offsetMs: clampTrackOffsetMs(value) };
    saveCurrentTrackTimingPoints(points, renderPoints, persist);
  }

  // 歌い出しで押して合わせる: pressed when a line is heard starting. The line whose start is nearest
  // to where the lyrics are now (with the timing as it is) is taken as the one heard, and the
  // correction in effect here is moved by the difference, so that line now starts with the singing.
  // A press comes a little after the sound (TAP_REACTION_SECONDS is taken off). Says what it did.
  const TAP_REACTION_SECONDS = 0.15, TAP_SEARCH_SECONDS = 8;
  function tapTrackTimingToLine() {
    const media = getVideoElement();
    const duration = getAuthoritativeDuration(media);
    const now = Number(getAuthoritativePlaybackTime(media));
    if (!STATE.lines?.length || !Number.isFinite(now)) return { message: '曲を再生しながら押してください。' };
    const heard = Math.max(0, now - TAP_REACTION_SECONDS);
    const shown = heard + timingOffsetSeconds(heard, duration);
    let best = null;
    for (const line of STATE.lines) {
      const time = Number(line?.time);
      if (!Number.isFinite(time) || !editableLineText(line).trim()) continue;
      const distance = Math.abs(time - shown);
      if (!best || distance < best.distance) best = { line, time, distance };
    }
    if (!best || best.distance > TAP_SEARCH_SECONDS) return { message: '近くに歌詞の行が見つかりませんでした。歌い出しの瞬間に押してください。' };
    const points = getTrackTimingPoints(getTrackOffsetVideoId(false));
    const ratio = Number.isFinite(duration) && duration > 0 ? heard / duration : 0;
    const point = points.reduce((found, candidate) => candidate.position <= ratio + 0.000001 ? candidate : found, points[0]);
    const deltaMs = Math.round((best.time - shown) * 1000);
    const next = clampTrackOffsetMs(point.offsetMs + deltaMs);
    trackTimingSelectedPosition = point.position;
    setCurrentTrackTimingPointOffset(point.position, next);
    const text = editableLineText(best.line).trim();
    const name = text.length > 14 ? text.slice(0, 14) + '…' : text;
    if (next === point.offsetMs) return { message: `「${name}」とはもう合っています（${formatOffsetMs(next)}）。` };
    const videoId = getTrackOffsetVideoId(false), before = point.offsetMs, position = point.position;
    // Back to what it was, for the same song only (the pane may still be open on another song).
    const undo = () => {
      if (getTrackOffsetVideoId(false) !== videoId) return false;
      trackTimingSelectedPosition = position;
      setCurrentTrackTimingPointOffset(position, before);
      return true;
    };
    return { message: `「${name}」の歌い出しに合わせました（${formatOffsetMs(next)}）。`, undo, before };
  }

  function addCurrentTrackTimingPoint() {
    const videoId = getTrackOffsetVideoId(false);
    const media = getVideoElement();
    const currentTime = getAuthoritativePlaybackTime(media);
    const duration = getAuthoritativeDuration(media);
    if (!videoId || !Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return;
    const position = Math.max(0, Math.min(0.999999, currentTime / duration));
    const points = getTrackTimingPoints(videoId);
    const duplicate = points.find((point) => Math.abs(point.position - position) <= Math.max(0.0005, 0.5 / duration));
    if (!duplicate) {
      points.push({ position, offsetMs: clampTrackOffsetMs(effectiveTimingOffsetMs(currentTime, duration)) });
      // The new one is the one to adjust next.
      trackTimingSelectedPosition = position;
      saveCurrentTrackTimingPoints(points);
    } else trackTimingSelectedPosition = duplicate.position;
  }

  function removeCurrentTrackTimingPoint(position) {
    const target = Number(position);
    if (!Number.isFinite(target) || target <= 0) return;
    const points = getTrackTimingPoints(getTrackOffsetVideoId(false)).filter((point) => Math.abs(point.position - target) > 0.000001);
    if (trackTimingSelectedPosition !== null && Math.abs(trackTimingSelectedPosition - target) <= 0.000001) trackTimingSelectedPosition = null;
    saveCurrentTrackTimingPoints(points);
  }

  async function nudgeCurrentTrackTiming(deltaMs) {
    if (!STATE.enabled || !STATE.trackTimingOffsetsLoaded) return;
    const id = getAuthoritativeVideoId();
    if (!id || id !== STATE.displayedVideoId || !STATE.hasSync) return;
    try {
      // Increment the latest persisted value in the shared service-worker queue.
      // onChanged applies the committed data, including updates from other tabs.
      await sendUserDataMutation({ action: "nudgeTiming", videoId: id, deltaMs,
        title: STATE.stablePlayerTitle || STATE.lastDisplayedTitle || "",
        artist: STATE.stablePlayerArtist || STATE.lastDisplayedArtist || "" });
    } catch (error) { reportSaveError(error); }
  }

  function resetCurrentTrackTimingPoints() {
    saveCurrentTrackTimingPoints([{ position: 0, offsetMs: 0 }]);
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
    const percent = (clampTrackOffsetMs(range.value) + TRACK_TIMING_OFFSET_LIMIT_MS) / (TRACK_TIMING_OFFSET_LIMIT_MS * 2) * 100;
    range.style.setProperty('--from', `${Math.min(50, percent)}%`);
    range.style.setProperty('--to', `${Math.max(50, percent)}%`);
  }

  function bindTrackTimingRange(range, group, point, videoId) {
    range.addEventListener('pointerdown', () => { trackTimingSelectedPosition = point.position; });
    range.addEventListener('keydown', () => { trackTimingSelectedPosition = point.position; });
    range.addEventListener('input', () => {
      paintTrackTimingRange(range);
      if (getTrackOffsetVideoId(false) !== videoId) return;
      rollOffsetText(group.querySelector('.ytmls-track-offset-value'), formatOffsetMs(range.value));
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

  function renderTrackTimingPoints() {
    if (!trackTimingPointsEl) return;
    const videoId = getTrackOffsetVideoId(false);
    if (trackTimingPreview && trackTimingPreview.videoId !== videoId) trackTimingPreview = null;
    if (trackTimingRenderedVideoId === videoId && trackTimingPointsEl.contains(document.activeElement) &&
        document.activeElement?.classList.contains('ytmls-track-offset-range')) return;
    trackTimingRenderedVideoId = videoId;
    const points = getTrackTimingPoints(getTrackOffsetVideoId(false));
    const duration = getAuthoritativeDuration(getVideoElement());
    // One correction is open for editing (its slider and buttons); the others are one-line rows that
    // open when pressed. By default, the one in effect at the playing position.
    const nowTime = getAuthoritativePlaybackTime(getVideoElement());
    const nowRatio = Number.isFinite(nowTime) && Number.isFinite(duration) && duration > 0 ? nowTime / duration : 0;
    const inEffect = points.reduce((found, point) => point.position <= nowRatio + 0.000001 ? point : found, points[0]);
    const chosen = points.find((point) => trackTimingSelectedPosition !== null && Math.abs(point.position - trackTimingSelectedPosition) < 0.000001) || inEffect;
    const selectedPosition = chosen ? chosen.position : 0;
    const signature = `${getTrackOffsetVideoId(false)}|${Math.round(Number(duration) || 0)}|${STATE.lines?.length || 0}|${selectedPosition.toFixed(6)}|${points.map((point) => `${point.position.toFixed(6)}:${point.offsetMs}`).join(',')}`;
    if (signature === trackTimingPointsSignature && trackTimingPointsEl.childElementCount === points.length) return;
    trackTimingPointsSignature = signature;
    // The values shown before the rows are built again (the ±0.1 buttons rebuild them), so a changed
    // value rolls from its old number (rollOffsetText) instead of just appearing.
    const shownBefore = new Map([...trackTimingPointsEl.querySelectorAll?.('.ytmls-track-offset-group') || []]
      .map((group) => [group.dataset.position, group.querySelector('.ytmls-track-offset-value')?.textContent || '']));
    trackTimingPointsEl.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const point of points) {
      const group = document.createElement('div');
      const selected = points.length === 1 || Math.abs(point.position - selectedPosition) < 0.000001;
      group.className = selected ? 'ytmls-track-offset-group is-selected' : 'ytmls-track-offset-group';
      group.dataset.position = String(point.position);
      group.innerHTML = `
        <div class="ytmls-track-offset-row">
          <span class="ytmls-track-offset-point-label"></span>
          <span class="ytmls-track-offset-point-actions">
            <button type="button" class="ytmls-track-offset-delete" aria-label="この補正ポイントを削除" hidden>削除</button>
            <strong class="ytmls-track-offset-value">0.0秒</strong>
          </span>
        </div>
        <div class="ytmls-track-offset-lyric"></div>
        <input class="ytmls-track-offset-range" type="range" min="-${TRACK_TIMING_OFFSET_LIMIT_MS}" max="${TRACK_TIMING_OFFSET_LIMIT_MS}" step="100" value="0" aria-label="歌詞タイミング補正" />
        <div class="ytmls-track-offset-ends"><span>遅く（−）</span><span>早く（＋）</span></div>
        <div class="ytmls-track-offset-quick">
          <button type="button" class="ytmls-track-offset-reset-point" data-reset-point="1">リセット</button>
          <span class="ytmls-stepper" role="group" aria-label="タイミングを少しずつ動かす">
            <button type="button" data-delta="-500" aria-label="0.5秒遅く">−0.5</button><button type="button" data-delta="-100" aria-label="0.1秒遅く">−0.1</button><button type="button" data-delta="100" aria-label="0.1秒早く">＋0.1</button><button type="button" data-delta="500" aria-label="0.5秒早く">＋0.5</button>
          </span>
        </div>`;
      group.querySelector('.ytmls-track-offset-point-label').textContent = formatTrackPosition(point.position, duration);
      group.querySelector('.ytmls-track-offset-value').textContent = formatOffsetMs(point.offsetMs);
      const lyric = trackTimingLyricAt(point.position, duration);
      const lyricEl = group.querySelector('.ytmls-track-offset-lyric');
      lyricEl.textContent = lyric ? `♪ ${lyric}` : '';
      lyricEl.hidden = !lyric;
      const range = group.querySelector('.ytmls-track-offset-range');
      range.value = String(point.offsetMs);
      paintTrackTimingRange(range);
      range.setAttribute('aria-label', `${formatTrackPosition(point.position, duration)}の歌詞タイミング補正`);
      bindTrackTimingRange(range, group, point, videoId);
      for (const button of group.querySelectorAll('[data-delta]')) {
        button.addEventListener('click', () => {
          // The one being edited stays open, even if playback moves on into the next correction.
          trackTimingSelectedPosition = point.position;
          const latest = getTrackTimingPoints(getTrackOffsetVideoId(false));
          const current = latest.find((candidate) => Math.abs(candidate.position - point.position) < 0.000001);
          setCurrentTrackTimingPointOffset(point.position, Number((current && current.offsetMs) || 0) + Number(button.dataset.delta || 0));
        });
      }
      group.querySelector('[data-reset-point]').addEventListener('click', () => { trackTimingSelectedPosition = point.position; setCurrentTrackTimingPointOffset(point.position, 0); });
      if (!selected) {
        // A closed row: pressing it opens it for editing.
        const row = group.querySelector('.ytmls-track-offset-row');
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.setAttribute('aria-label', `${formatTrackPosition(point.position, duration)}の補正 ${formatOffsetMs(point.offsetMs)}を調整する`);
        const open = () => { trackTimingSelectedPosition = point.position; trackTimingPointsSignature = ''; renderTrackTimingPoints(); positionTrackTimingPopover(); };
        group.addEventListener('click', open);
        row.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
      }
      const deleteButton = group.querySelector('.ytmls-track-offset-delete');
      if (selected && point.position > 0) {
        deleteButton.hidden = false;
        deleteButton.addEventListener('click', () => removeCurrentTrackTimingPoint(point.position));
      }
      fragment.appendChild(group);
    }
    trackTimingPointsEl.appendChild(fragment);
    for (const group of trackTimingPointsEl.querySelectorAll?.('.ytmls-track-offset-group') || []) {
      const value = group.querySelector('.ytmls-track-offset-value'), before = shownBefore.get(group.dataset.position);
      if (value && before && before !== value.textContent) { const now = value.textContent; value.textContent = before; rollOffsetText(value, now); }
    }
  }
