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
          // v1.9.3までは曲末の欄を必ず作っていた。v1.9.4では最初は1欄だけにし、
          // 必要な再生位置へユーザーがポイントを足す方式なので、旧来の強制曲末点は移行しない。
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

  let trackTimingAnchor = null;

  function visibleTrackTimingAnchor() {
    for (const target of [trackTimingAnchor, trackTimingButtonEl, document.querySelector('#ytmls-more > summary')]) {
      if (!target?.isConnected) continue;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return { target, rect };
    }
    return null;
  }

  // Open and not already shrinking back into its button.
  function trackTimingPopoverOpen() {
    return Boolean(trackTimingPopoverEl && !trackTimingPopoverEl.hidden && trackTimingPopoverEl.dataset.morphing !== 'closing');
  }

  function positionTrackTimingPopover() {
    if (!trackTimingPopoverOpen()) return;
    // Opened from the その他 menu: it takes the place of the panes under 歌詞候補 / その他 (from the
    // source label's left edge to the buttons' right edge, under the row of buttons), like them.
    // Docked, it sits in the panel's own flow above the lyrics (like the 歌詞候補 pane), so the lyrics
    // move down under it instead of being covered: no coordinates of its own.
    if (trackTimingPopoverEl.dataset.docked === 'true' && trackTimingPopoverEl.parentElement?.id === 'ytmls-panel') {
      for (const prop of ['left', 'top', 'width', 'max-height']) trackTimingPopoverEl.style.removeProperty(prop);
      return;
    }
    trackTimingPopoverEl.style.removeProperty('width');
    trackTimingPopoverEl.style.removeProperty('max-height');
    const rect = visibleTrackTimingAnchor()?.rect;
    const width = trackTimingPopoverEl.offsetWidth || 330;
    const height = trackTimingPopoverEl.offsetHeight || 230;
    const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, centerX - width / 2));
    let top = (window.innerHeight - height) / 2;
    if (rect) {
      top = rect.top - height - 12;
      if (top < 12) top = Math.min(window.innerHeight - height - 12, rect.bottom + 12);
    }
    trackTimingPopoverEl.style.left = `${Math.round(left)}px`;
    trackTimingPopoverEl.style.top = `${Math.round(Math.max(12, top))}px`;
  }

  function toggleTrackTimingPopover(anchor = trackTimingButtonEl) {
    if (!trackTimingButtonEl?.isConnected || trackTimingButtonEl.disabled) return;
    ensureTrackTimingPopover();
    if (trackTimingPopoverOpen()) { closeTrackTimingPopover(); return; }
    // Opens on the correction in effect at the playing position.
    trackTimingSelectedPosition = null; trackTimingPointsSignature = '';
    // From the その他 menu: the menu closes and this opens docked in its place under the buttons,
    // growing out of その他 (the menu's row is gone by then); any other pane there closes.
    const more = anchor?.closest?.('#ytmls-more');
    trackTimingPopoverEl.dataset.docked = String(Boolean(more));
    if (more) {
      if (typeof closeMoreMenu === 'function') closeMoreMenu(more);
      if (typeof closeLyricsToolsPane === 'function' && lyricsToolsPaneEl && !lyricsToolsPaneEl.hidden) closeLyricsToolsPane();
      anchor = more.querySelector(':scope > summary') || anchor;
    }
    // Docked: into the lyrics panel, just above the lyrics; otherwise floating over the page.
    const panelEl = more ? document.getElementById('ytmls-panel') : null;
    const lyricsList = panelEl?.querySelector(':scope > #ytmls-list');
    if (panelEl && lyricsList) { if (trackTimingPopoverEl.nextElementSibling !== lyricsList) panelEl.insertBefore(trackTimingPopoverEl, lyricsList); }
    else { trackTimingPopoverEl.dataset.docked = 'false'; if (trackTimingPopoverEl.parentElement !== document.body) document.body.appendChild(trackTimingPopoverEl); }
    trackTimingAnchor = anchor;
    trackTimingPopoverEl.hidden = false;
    // Not shown until it is placed, so the first frame is not drawn at the old spot.
    trackTimingPopoverEl.style.visibility = 'hidden';
    trackTimingButtonEl.setAttribute('aria-expanded', 'true');
    updateTrackTimingControl();
    requestAnimationFrame(() => {
      trackTimingPopoverEl.style.removeProperty('visibility');
      if (trackTimingPopoverEl.hidden) return;
      positionTrackTimingPopover();
      // Grow out of the button that opened it.
      if (typeof glassMorph === 'function') glassMorph(trackTimingPopoverEl, visibleTrackTimingAnchor()?.target);
      trackTimingPopoverEl.querySelector('.ytmls-track-offset-close')?.focus();
    });
  }

  function updateTrackTimingControl(renderPoints = true) {
    if (!trackTimingButtonEl) return;
    const videoId = getTrackOffsetVideoId(false);
    const points = getTrackTimingPoints(videoId);
    const enabled = Boolean(STATE.enabled && videoId && STATE.trackTimingOffsetsLoaded);
    setPropIfChanged(trackTimingButtonEl, 'disabled', !enabled);
    if (trackTimingPopoverEl) {
      trackTimingPopoverEl.querySelectorAll('[data-nudge]').forEach(button => {
        const delta = Number(button.dataset.nudge);
        const atLimit = points.some(point => delta > 0 ? point.offsetMs >= TRACK_TIMING_OFFSET_LIMIT_MS : point.offsetMs <= -TRACK_TIMING_OFFSET_LIMIT_MS);
        setPropIfChanged(button, 'disabled', !enabled || !STATE.hasSync || videoId !== STATE.displayedVideoId || atLimit);
        setTextIfChanged(button, delta > 0 ? (atLimit ? '早く：上限です' : '全体を0.1秒早く') : (atLimit ? '遅く：上限です' : '全体を0.1秒遅く'));
        setAttrIfChanged(button, 'aria-description', atLimit ? '補正の上限（±20秒）に達しています。反対方向には調整できます。' : 'この曲全体の歌詞タイミングを調整して保存');
      });
    }
    setPropIfChanged(trackTimingButtonEl, 'hidden', !STATE.enabled);
    setAttrIfChanged(trackTimingButtonEl, 'aria-disabled', enabled ? 'false' : 'true');
    const currentMs = effectiveTimingOffsetMs();
    const customPointCount = Math.max(0, points.length - 1);
    const offsetSummary = formatOffsetMs(currentMs);
    setTextIfChanged(trackTimingButtonLabelEl, `歌詞 ${offsetSummary}`);
    // In the その他 menu the row reads "タイミング調整" with the current offset at its right end.
    const menuValue = trackTimingButtonEl?.querySelector?.('.ytmls-menu-value');
    if (menuValue) rollOffsetText(menuValue, offsetSummary);
    const health = lyricsHealthState();
    setAttrIfChanged(trackTimingButtonEl, 'aria-description', enabled
      ? `歌詞状態: ${health.label}\n現在位置の補正: ${offsetSummary}（途中の補正ポイント ${customPointCount}個）`
      : `歌詞状態: ${health.label}\n曲を検出すると歌詞タイミングを調整できます`);

    setTextIfChanged(trackTimingTitleEl, String(STATE.stablePlayerTitle || STATE.lastDisplayedTitle || '現在の曲'));
    if (trackTimingTapVideoId && trackTimingTapNoteEl && trackTimingTapVideoId !== getTrackOffsetVideoId(false)) {
      trackTimingTapVideoId = "";
      setTextIfChanged(trackTimingTapNoteEl, TAP_NOTE_DEFAULT);
    }
    if (trackTimingAddPointEl) {
      const media = getVideoElement();
      const time = getAuthoritativePlaybackTime(media);
      const duration = getAuthoritativeDuration(media);
      setPropIfChanged(trackTimingAddPointEl, 'disabled', !enabled || !Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0);
    }
    if (renderPoints && trackTimingPopoverOpen()) renderTrackTimingPoints();
    if (typeof trackTimingPopoverEl?.querySelector === 'function') {
      // Only what applies now: shifting the whole song is for when there are points along it (with
      // one, its own buttons do the same), and 削除 only when there is something to delete.
      const nudge = trackTimingPopoverEl.querySelector('.ytmls-track-nudge');
      if (nudge) setPropIfChanged(nudge, 'hidden', !customPointCount);
      const intro = trackTimingPopoverEl.querySelector('.ytmls-track-offset-intro');
      if (intro) setPropIfChanged(intro, 'hidden', Boolean(customPointCount));
      const reset = trackTimingPopoverEl.querySelector('[data-reset]');
      if (reset) setPropIfChanged(reset, 'hidden', !customPointCount && !points.some(point => point.offsetMs));
    }
    if (renderPoints) positionTrackTimingPopover();
  }

  function closeTrackTimingPopover() {
    if (trackTimingPopoverEl?.dataset.morphing === 'closing') return;
    if (trackTimingPreview?.videoId === getTrackOffsetVideoId(false)) saveCurrentTrackTimingPoints(trackTimingPreview.points, false);
    const popover = trackTimingPopoverEl, anchor = visibleTrackTimingAnchor()?.target;
    if (trackTimingButtonEl) trackTimingButtonEl.setAttribute('aria-expanded', 'false');
    trackTimingAnchor = null;
    if (!popover || popover.hidden) return;
    // Shrink back into the button, then hide (a reopen during the shrink cancels the hide).
    if (typeof glassMorph === 'function' && glassMorphAllowed(popover) && anchor) {
      popover.style.pointerEvents = 'none';
      const settle = () => popover.style.removeProperty('pointer-events');
      glassMorph(popover, anchor, {closing: true, onCancel: settle, onDone: () => { popover.hidden = true; settle(); }});
    } else {
      popover.hidden = true;
    }
  }

  function dismissTrackTimingPopover() {
    const trigger = visibleTrackTimingAnchor()?.target;
    closeTrackTimingPopover();
    trigger?.focus();
  }

  function ensurePlayerBarTimingControl() {
    const playerBar = ytmPart('ytmusic-player-bar');
    if (!playerBar) return;
    // In the Mac Music-style screen (apple-shell.js) YouTube Music's player bar is hidden, so use the menu.
    const useMenu = window.innerWidth <= 1100 || document.documentElement.classList.contains('ytmls-am');
    const compactMenu = useMenu ? document.querySelector('#ytmls-playback-menu') : null;
    const host = compactMenu || playerBar.querySelector('.middle-controls .middle-controls-buttons') ||
      playerBar.querySelector('.middle-controls-buttons');
    if (!host) return;


    if (!resyncButtonEl || !resyncButtonEl.isConnected) {
      const button = document.createElement('button');
      button.id = 'ytmls-resync-button';
      button.type = 'button';
      button.setAttribute('aria-description', '現在の曲の歌詞を再取得・再同期');
      button.setAttribute('aria-label', '歌詞を再同期');
      button.innerHTML = `
        <svg class="ytmls-resync-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z"/>
        </svg>`;
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (button.disabled) return;
        performLyricsResync('手動で歌詞を再同期中…', false);
      });
      const label = document.createElement('span'); label.className = 'ytmls-resync-label'; label.textContent = '歌詞を読み込み直す'; button.appendChild(label);
      host.appendChild(button);
      resyncButtonEl = button;
    } else if (resyncButtonEl.parentElement !== host) {
      host.appendChild(resyncButtonEl);
    }

    // Only one of each: a copy left behind when the lyrics panel was rebuilt showed twice in the menu.
    document.querySelectorAll('#ytmls-resync-button').forEach(el => { if (el !== resyncButtonEl) el.remove(); });

    if (!trackTimingButtonEl || !trackTimingButtonEl.isConnected) {
      const button = document.createElement('button');
      button.id = 'ytmls-track-offset-button';
      button.type = 'button';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = `
        <span class="ytmls-track-health" data-state="idle" aria-hidden="true"></span>
        <svg class="ytmls-track-offset-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a10 10 0 1 0 10 10A10.011 10.011 0 0 0 12 2Zm0 18a8 8 0 1 1 8-8 8.009 8.009 0 0 1-8 8Zm1-13h-2v6l5.2 3.1 1-1.7-4.2-2.5Z"/>
        </svg>
        <span class="ytmls-track-offset-label">歌詞 0.0秒</span>
        <span class="ytmls-menu-name">タイミング調整</span>
        <span class="ytmls-menu-value">0.0秒</span>`;
      host.appendChild(button);
      trackTimingButtonEl = button;
      trackTimingButtonLabelEl = button.querySelector('.ytmls-track-offset-label');
      lyricsHealthEl = button.querySelector('.ytmls-track-health');

      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleTrackTimingPopover();
      });
    } else if (trackTimingButtonEl.parentElement !== host) {
      host.appendChild(trackTimingButtonEl);
    }
    document.querySelectorAll('#ytmls-track-offset-button').forEach(el => { if (el !== trackTimingButtonEl) el.remove(); });

    ensureTrackTimingPopover();
    // tick()から300msごとに呼ばれるため、一覧DOMは変更せず現在値だけ更新する。
    updateTrackTimingControl(false);
    updatePlayerBarHealth();
  }

  function ensureTrackTimingPopover() {
    if (trackTimingPopoverEl && trackTimingPopoverEl.isConnected) return;
    // Taken out with the lyrics panel it was docked in (the panel is rebuilt when the lyrics tab goes
    // away and comes back): the same pane goes back to the page, closed, not a second one (its
    // listeners are already in place).
    if (trackTimingPopoverEl) {
      // A slider moved but not let go yet: kept, as closing the pane would.
      if (trackTimingPreview?.videoId === getTrackOffsetVideoId(false)) saveCurrentTrackTimingPoints(trackTimingPreview.points, false);
      trackTimingPopoverEl.hidden = true;
      trackTimingPopoverEl.dataset.docked = 'false';
      delete trackTimingPopoverEl.dataset.morphing;
      trackTimingPopoverEl.style.removeProperty('pointer-events');
      trackTimingButtonEl?.setAttribute('aria-expanded', 'false');
      trackTimingAnchor = null;
      document.body.appendChild(trackTimingPopoverEl);
      return;
    }
    const pop = document.createElement('div');
    pop.id = 'ytmls-track-offset-popover';
    pop.hidden = true;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '曲ごとの歌詞タイミング補正');
    pop.innerHTML = `
      <div class="ytmls-track-offset-head">
        <div>
          <div class="ytmls-track-offset-heading">タイミング調整</div>
          <div class="ytmls-track-offset-track">現在の曲</div>
        </div>
        <button type="button" class="ytmls-track-offset-close" aria-label="閉じる"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg></button>
      </div>
      <div class="ytmls-track-offset-help">この曲だけに自動で保存されます。</div>
      <button type="button" class="ytmls-track-offset-add ytmls-track-offset-tap">歌い出しで押して合わせる</button>
      <div class="ytmls-track-offset-help ytmls-track-offset-tap-note" role="status">${TAP_NOTE_DEFAULT}</div>
      <div class="ytmls-track-offset-points"></div>
      <button type="button" class="ytmls-track-offset-add">＋ 今の位置で区切る</button>
      <div class="ytmls-track-offset-help ytmls-track-offset-intro">途中からずれ方が変わるときは、その場所で押して区切ります。</div>
      <div class="ytmls-track-offset-quick ytmls-track-nudge">
        <button type="button" data-nudge="-100">全体を0.1秒遅く</button>
        <button type="button" data-nudge="100">全体を0.1秒早く</button>
      </div>
      <button type="button" class="ytmls-track-offset-reset-all" data-reset="1">すべての補正を削除</button>`;
    document.body.appendChild(pop);
    trackTimingPopoverEl = pop;
    trackTimingPointsEl = pop.querySelector('.ytmls-track-offset-points');
    trackTimingAddPointEl = pop.querySelector('.ytmls-track-offset-add:not(.ytmls-track-offset-tap)');
    const tapNote = trackTimingTapNoteEl = pop.querySelector('.ytmls-track-offset-tap-note');
    // The result, with 元に戻す (the correction as it was before this press) when something changed.
    pop.querySelector('.ytmls-track-offset-tap').addEventListener('click', () => {
      const result = tapTrackTimingToLine();
      tapNote.replaceChildren(result.message);
      trackTimingTapVideoId = getTrackOffsetVideoId(false);
      if (!result.undo) return;
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'ytmls-track-offset-tap-undo';
      undo.textContent = '元に戻す';
      undo.addEventListener('click', () => {
        tapNote.textContent = result.undo()
          ? `元に戻しました（${formatOffsetMs(result.before)}）。`
          : '曲が変わったので、元に戻せませんでした。';
      });
      tapNote.append(' ', undo);
    });
    trackTimingTitleEl = pop.querySelector('.ytmls-track-offset-track');

    pop.querySelectorAll('[data-nudge]').forEach(button => {
      button.addEventListener('click', () => nudgeCurrentTrackTiming(Number(button.dataset.nudge)));
    });
    pop.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      dismissTrackTimingPopover();
    });
    pop.addEventListener('click', (event) => event.stopPropagation());
    pop.querySelector('.ytmls-track-offset-close').addEventListener('click', dismissTrackTimingPopover);
    trackTimingAddPointEl.addEventListener('click', addCurrentTrackTimingPoint);
    const resetButton = pop.querySelector('[data-reset]');
    if (resetButton) {
      resetButton.addEventListener('click', () => {
        const confirmed = window.confirm('この曲の補正ポイントと補正値をすべて削除します。\n本当に削除しますか？');
        if (confirmed) resetCurrentTrackTimingPoints();
      });
    }
    renderTrackTimingPoints();

    document.addEventListener('click', (event) => {
      if (!trackTimingPopoverOpen()) return;
      if (trackTimingPopoverEl.contains(event.target) || (trackTimingButtonEl && trackTimingButtonEl.contains(event.target))) return;
      closeTrackTimingPopover();
    });
    window.addEventListener('resize', positionTrackTimingPopover, { passive: true });
  }

  function resetLyricsScrollPosition() {
    cancelLyricsFollowScroll();
    if (!listEl) return;

    // 旧曲で開始済みの smooth scroll を確実に打ち切る。
    // CSS の scroll-behavior:smooth が有効なまま scrollTop=0 だけを行うと、
    // 高速な曲送り時に前のスクロールアニメーションが残って新曲を下へ引っ張ることがある。
    listEl.style.scrollBehavior = "auto";
    autoScrollUntil = performance.now() + 300;
    try {
      listEl.scrollTo({ top: 0, behavior: "auto" });
    } catch (_) {
      listEl.scrollTop = 0;
    }
    listEl.scrollTop = 0;
    if (lyricsRendererEl) lyricsRendererEl.scrollTop = 0;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!listEl) return;
        listEl.style.removeProperty("scroll-behavior");
      });
    });
  }

  let lyricsMotionTrack = '';
  let lyricsStaggerTrack = '';
  // Apple's activity indicator: eight short spokes around a centre, the lit one stepping round
  // (style.css). small: the one beside the status text at the top of the panel.
  function createActivitySpinner(small = false) {
    const spinner = document.createElement("span");
    spinner.className = small ? "ytmls-spinner ytmls-spinner-small" : "ytmls-spinner";
    spinner.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 8; i++) spinner.appendChild(document.createElement("i"));
    return spinner;
  }

  const LYRIC_NO_LINE_START = /^[ー～〜、。，．・：；？！?!,.)）\]］」』】〕〉》ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶゝゞヽヾ々’”%％…‥]/;
  const LYRIC_NO_LINE_END = /[「『（(\[［【〔〈《“‘]\s*$/;

  function lyricLineTextBox(text) {
    const box = document.createElement("span");
    box.className = "ytmls-line-text";
    box.textContent = text || "♪";
    return box;
  }

  function renderLines(options = {}) {
    STATE.pendingInitialHighlight = STATE.hasSync;
    if (!listEl) return;

    const resetScroll = Boolean(options.resetScroll);
    if (resetScroll) {
      resetLyricsScrollPosition();
    }

    const motionTrack = String(STATE.lastDisplayedTrackKey || STATE.displayedVideoId || '');
    const motionAllowed = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (motionAllowed && motionTrack && lyricsMotionTrack && motionTrack !== lyricsMotionTrack && listEl.querySelector('.ytmls-line')) {
      const rect = listEl.getBoundingClientRect();
      if (rect.width && rect.height) {
        const ghost = listEl.cloneNode(true);
        ghost.removeAttribute('id'); ghost.classList.add('ytmls-crossfade-old'); ghost.setAttribute('aria-hidden','true');
        Object.assign(ghost.style, {position:'fixed',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',overflow:'hidden',pointerEvents:'none',zIndex:'95',boxSizing:'border-box'});
        document.body.appendChild(ghost); ghost.scrollTop = listEl.scrollTop;
        ghost.addEventListener('animationend',()=>ghost.remove(),{once:true}); setTimeout(()=>ghost.remove(),400);
      }
      listEl.classList.remove('ytmls-crossfade-new'); void listEl.offsetWidth; listEl.classList.add('ytmls-crossfade-new');
      const fadingList = listEl;
      const clearFade = event => { if (event.target === fadingList && event.animationName === 'ytmls-crossfade-in') { fadingList.classList.remove('ytmls-crossfade-new'); fadingList.removeEventListener('animationend', clearFade); } };
      fadingList.addEventListener('animationend', clearFade);
      setTimeout(() => { fadingList.classList.remove('ytmls-crossfade-new'); fadingList.removeEventListener('animationend', clearFade); }, 400);
    }
    if (motionTrack) lyricsMotionTrack = motionTrack;
    listEl.innerHTML = "";
    STATE.currentIndex = -1;
    STATE.currentWordIndex = -1;
    if (STATE.lyricsOutro && typeof setLyricsOutro === 'function') setLyricsOutro(false);
    // The first time this song's lines are shown (not when they are drawn again for the same song).
    if (STATE.lines.length && motionTrack && motionTrack !== lyricsStaggerTrack) {
      lyricsStaggerTrack = motionTrack;
      if (typeof staggerLyricsIn === 'function') staggerLyricsIn(listEl);
    }

    if (!STATE.lines.length) {
      if (STATE.isSearching) {
        const searching = document.createElement("div");
        searching.id = "ytmls-searching";

        const spinner = createActivitySpinner();

        const textWrap = document.createElement("div");
        textWrap.className = "ytmls-searching-text";

        const main = document.createElement("div");
        main.className = "ytmls-searching-main";
        // Like Apple Music: a short line and a small spinner, without which provider is being asked
        // (the status at the top left still says what is happening), as in fullscreen.
        main.textContent = "歌詞を探しています…";

        const sub = document.createElement("div");
        sub.className = "ytmls-searching-sub";
        sub.textContent = "";

        textWrap.appendChild(main);
        textWrap.appendChild(sub);
        searching.appendChild(spinner);
        searching.appendChild(textWrap);
        listEl.appendChild(searching);
      } else {
        const empty = document.createElement("div");
        empty.id = "ytmls-empty";
        const main = document.createElement("div");
        main.className = "ytmls-empty-main";
        main.textContent = "この曲の歌詞はありません";
        const sub = document.createElement("div");
        sub.className = "ytmls-empty-sub";
        sub.textContent = STATE.statusText || "追跡できる同期歌詞が見つかりませんでした";
        empty.appendChild(main);
        empty.appendChild(sub);
        listEl.appendChild(empty);
      }
      // Cancels a reading refresh still running for the previous song and clears its status.
      void refreshLyricsReadings();
      return;
    }

    STATE.lines.forEach((line, i) => {
      const div = document.createElement("div");
      div.className = "ytmls-line";
      div.dataset.index = String(i);
      if (line.agent) div.dataset.agent = line.agent;
      if (line.dir) div.dir = line.dir;
      // A line that is all in brackets (a chorus or an aside, e.g. "（いえーい）") is shown smaller
      // and quieter in the Mac-style screen, like Apple Music's background vocals.
      if (/^\s*[（(][^（()）]*[)）]\s*$/.test(String(line.text || ''))) div.classList.add("ytmls-aside-line");

      if (Array.isArray(line.words) && line.words.length) {
        div.classList.add("ytmls-rich-line");
        // Words are small boxes (so the sung one can glide up, style.css), and a line never breaks
        // inside a box but may between two. Japanese line-breaking rules (no ー、。っ」 at the start
        // of a line, no 「（ at its end) do not reach across boxes, so a word that must not start a
        // line is kept with the one before it (white-space: nowrap around both).
        let group = null, previousText = "";
        line.words.forEach((word, wi) => {
          const span = document.createElement("span");
          span.className = "ytmls-word";
          if (word.background) span.classList.add("ytmls-background-word");
          span.dataset.wordIndex = String(wi);
          span.textContent = word.text || "";
          const text = String(word.text || "");
          const joins = wi > 0 && (LYRIC_NO_LINE_START.test(text) || LYRIC_NO_LINE_END.test(previousText));
          if (joins) {
            const before = div.lastChild;
            if (!group) {
              group = document.createElement("span");
              group.className = "ytmls-word-keep";
              if (before) div.replaceChild(group, before), group.appendChild(before);
              else div.appendChild(group);
            }
            group.appendChild(span);
          } else {
            group = null;
            div.appendChild(span);
          }
          previousText = text;
        });
      } else {
        // Lyrics timed by the line: the text in a box of its own, which fills from left to right while
        // the line is sung (tracking.js), the furigana with it (readings.js puts them inside); the
        // translation and romaji come after it, unfilled.
        div.appendChild(lyricLineTextBox(line.text));
      }

      if (line.time != null) {
        div.tabIndex = 0;
        div.setAttribute('role', 'button');
        div.setAttribute('aria-label', (line.text || editableLineText(line) || '間奏') + '：この位置へ移動');
        div.addEventListener('keydown', event => {
          if ((event.key === 'Enter' || event.key === ' ') && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.isComposing) {
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) {
              if (event.key === 'Enter') div.click();
              else requestPlayerToggle(getAuthoritativeVideoId());
            }
          }
        });
        const renderedTrackKey = STATE.lastDisplayedTrackKey;
        const renderedVideoId = STATE.displayedVideoId;
        div.addEventListener("click", (event) => {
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
          // v1.7.2: DOMのvideoが前曲要素でも、現在のYouTubeプレイヤー本体だけをseekする。
          // bridge側でもvideoId一致を再確認するため、前曲へ誤シークできない。
          if (requestPlayerSeek(currentVideoId, target)) {
            resumeTrackingAfterLyricsSeek();
            updateHighlight(target, true);
            const visibleRow = practiceFullscreen
              ? practiceFullscreen.querySelector('.ytmls-full-list')?.children[i]
              : div;
            flashSeekLine(visibleRow);
          }
        });
      }

      listEl.appendChild(div);
    });

    const video = getVideoElement();
    if (STATE.hasSync && canTrackCurrentPlayback(video)) {
      updateHighlight(getAuthoritativePlaybackTime(video) || 0, true);
    }
    // Track plain lyrics first, before dictionary initialization can block rendering.
    void refreshLyricsReadings();
    if (typeof scheduleTrackingRealignment === "function") scheduleTrackingRealignment();
  }

  // The centre of the searching view no longer repeats which provider is being asked (the status at
  // the top left shows it), so there is nothing to refresh there; the providers still call this.
  function refreshSearchingSubtext() {}
