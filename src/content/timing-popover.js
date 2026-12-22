  // ---------- タイミング調整の小さな画面 ----------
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
