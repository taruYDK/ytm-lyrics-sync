function lyricCandidateIdentity(result) {
  if (result && result._candidateId) return String(result._candidateId);
  const preview = lyricsTextForLanguage(result).slice(0, 180);
  return `${(result && result._providerKey) || ''}::${(result && result._source) || ''}::${(result && result.syncLevel) || ''}::${preview}`;
}

function syncLevelShortLabel(syncLevel) {
  if (syncLevel === 'syllable') return '音節';
  if (syncLevel === 'word') return '単語';
  if (syncLevel === 'line') return '行';
  return '同期なし';
}

function candidateRecommendationScore(result, info = null, expectedLanguage = '') {
  if (!result || !Array.isArray(result.lines) || !result.lines.length) return 0;

  const syncScore =
    result.syncLevel === 'syllable' ? 40 : result.syncLevel === 'word' ? 32 : result.syncLevel === 'line' ? 22 : 0;

  const expected = expectedLanguage || inferTrackLanguage(info || STATE.activeSearchInfo || STATE.activeBaseInfo);
  const fit = lyricsLanguageFit(result, info || STATE.activeSearchInfo, expected);
  const languageScore = fit >= 10 ? 25 : fit >= 0 ? 15 : 0;

  const priorityIndex = providerPriority(result._providerKey);
  const providerScore = Math.max(4, 20 - priorityIndex * 4);

  const lineCount = result.lines.length;
  const completenessScore = lineCount >= 40 ? 15 : lineCount >= 20 ? 12 : lineCount >= 8 ? 8 : 4;
  const sanitizedPenalty = Math.min(8, Number(result._translationRowsRemoved) || 0);

  return Math.max(0, Math.min(100, syncScore + languageScore + providerScore + completenessScore - sanitizedPenalty));
}

function upsertLyricsCandidate(result) {
  if (!result || !Array.isArray(result.lines) || !result.lines.length) return;
  if (!Number.isFinite(Number(result._recommendationScore))) {
    result._recommendationScore = candidateRecommendationScore(result);
  }
  const id = lyricCandidateIdentity(result);
  const entry = {id, result};
  const existingIndex = STATE.lyricCandidates.findIndex(item => item.id === id);
  if (existingIndex >= 0) STATE.lyricCandidates[existingIndex] = entry;
  else STATE.lyricCandidates.push(entry);
  STATE.lyricCandidates.sort(
    (a, b) =>
      Number(b.result._recommendationScore || 0) - Number(a.result._recommendationScore || 0) ||
      providerPriority(a.result._providerKey) - providerPriority(b.result._providerKey) ||
      resultQuality(b.result) - resultQuality(a.result)
  );
  updateLyricsToolsUi();
}

// Writes a property only when it changes (writing the same value still made the browser recheck styles).
function setIfChanged(el, prop, value) {
  if (el && el[prop] !== value) el[prop] = value;
}
function updateLyricsToolsUi() {
  if (typeof ensureReadingEditButton === 'function') ensureReadingEditButton();
  if (candidateButtonEl) {
    const count = STATE.lyricCandidates.length;
    // The count is a small badge; rebuilt only when it changes.
    if (typeof candidateButtonEl.replaceChildren !== 'function') {
      candidateButtonEl.textContent = `歌詞候補 ${count}`;
    } else if (candidateButtonEl.dataset.count !== String(count)) {
      candidateButtonEl.dataset.count = String(count);
      const badge = document.createElement('span');
      badge.className = 'ytmls-count';
      badge.textContent = String(count);
      candidateButtonEl.replaceChildren('歌詞候補 ', badge);
      candidateButtonEl.setAttribute('aria-label', `歌詞候補 ${count}件`);
    }
    setIfChanged(candidateButtonEl, 'disabled', count === 0);
    // No candidate once the search has ended: the badge takes a soft red tint (liquid-glass.css), so
    // "no lyrics" shows at a glance. While searching it stays grey.
    const none = count === 0 && !STATE.isSearching && !STATE.hasLyricsResult && !!STATE.lastTrackKey;
    setAttrIfChanged(candidateButtonEl, 'data-state', none ? 'none' : count === 0 ? 'searching' : 'found');
    setAttrIfChanged(
      candidateButtonEl,
      'aria-description',
      count ? '取得した同期歌詞から選択' : none ? '歌詞が見つかりませんでした' : '候補を検索中です'
    );
  }
  if (editLyricsButtonEl) {
    setIfChanged(
      editLyricsButtonEl,
      'disabled',
      !STATE.hasLyricsResult || !Array.isArray(STATE.lines) || !STATE.lines.length
    );
    setAttrIfChanged(
      editLyricsButtonEl,
      'aria-description',
      editLyricsButtonEl.disabled ? '同期歌詞を表示すると編集できます' : '歌詞の文章をタイミングを変えずに編集'
    );
  }
  if (typeof lyricsFindButtonEl !== 'undefined') setIfChanged(lyricsFindButtonEl, 'disabled', !STATE.lines?.length);
  if (localLyricsButtonEl) {
    const info = STATE.activeBaseInfo || STATE.activeSearchInfo;
    const videoId = String((info && info.videoId) || getAuthoritativeVideoId() || '');
    const ready = Boolean(videoId && STATE.lastTrackKey);
    setIfChanged(localLyricsButtonEl, 'disabled', !ready);
    setAttrIfChanged(
      localLyricsButtonEl,
      'aria-description',
      ready ? 'LRCの追加・読み込み' : '曲の読み込みが完了すると使用できます'
    );
  }
  if (lyricsToolsEl) setIfChanged(lyricsToolsEl, 'hidden', !STATE.enabled);
  updateDiagnosticsSummary();
  if (typeof updateHelpfulUi === 'function') updateHelpfulUi();
}

// ---------- 「…」から開く画面の共通部分 ----------
// Each pane's button shows as pressed while its pane is open.
function markOpenPane(mode) {
  if (mode !== 'candidates' && typeof hideCandidatePeek === 'function') hideCandidatePeek();
  const buttons = {
    candidates: candidateButtonEl,
    manual: manualSearchButtonEl,
    edit: editLyricsButtonEl,
    local: localLyricsButtonEl,
    find: lyricsFindButtonEl
  };
  for (const [name, button] of Object.entries(buttons)) button?.setAttribute('aria-pressed', String(name === mode));
}

function closeLyricsToolsPane() {
  if (!lyricsToolsPaneEl) return;
  lyricsToolsPaneEl.hidden = true;
  lyricsToolsPaneEl.replaceChildren();
  lyricsToolsPaneMode = '';
  lyricsToolsPaneUnsaved = null;
  markOpenPane('');
}

// The button of an open pane closes it. true: closed, so there is nothing to draw.
function closeIfPaneOpen(mode) {
  if (lyricsToolsPaneEl.hidden || lyricsToolsPaneMode !== mode) return false;
  closeLyricsToolsPane();
  return true;
}

// Empties the pane and puts its heading in: titled as its item in the "…" menu (without the "…"), with a
// short note beside the title. Gives back the note (its words can change while the pane is open).
function openToolsPane(mode, title, note = '') {
  lyricsToolsPaneMode = mode;
  lyricsToolsPaneUnsaved = null;
  markOpenPane(mode);
  const heading = panelPart('div', {className: 'ytmls-tools-heading', textContent: title});
  const noteEl = panelPart('span', {className: 'ytmls-tools-note', textContent: note});
  noteEl.setAttribute('role', 'status');
  heading.append(noteEl);
  lyricsToolsPaneEl.dataset.mode = mode;
  lyricsToolsPaneEl.replaceChildren(heading);
  lyricsToolsPaneEl.hidden = false;
  return noteEl;
}

function paneButton(textContent, className, onClick) {
  const button = panelPart('button', {type: 'button', className, textContent});
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

// 閉じる: hidden where the pane has its round × (liquid-glass.css finds it by data-pane-close).
function paneCloseButton(className = 'ytmls-tools-close') {
  const button = paneButton('閉じる', className, closeLyricsToolsPane);
  button.dataset.paneClose = 'true';
  return button;
}

// A line under the form that says what happened; error: in the warning color.
function paneMessage(className) {
  const element = panelPart('div', {className});
  element.setAttribute('role', 'status');
  const say = (text, error = false) => {
    element.textContent = text;
    if (error) element.dataset.error = 'true';
    else delete element.dataset.error;
  };
  return {element, say};
}

// How well a candidate fits (the おすすめ mark goes to the highest).
function candidateFitScore(candidate) {
  return Number(candidate?.result?._recommendationScore || candidateRecommendationScore(candidate?.result));
}

// keepOpen: the list stays open and is drawn again (pinning and unpinning show the change in place).
let justChosenCandidateId = '';
function selectLyricsCandidate(candidateId, keepOpen = false) {
  const candidate = STATE.lyricCandidates.find(item => item.id === candidateId);
  const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
  if (!candidate || !info || !STATE.lastTrackKey) return;
  STATE.manualSelectedCandidateId = candidateId;
  if (STATE.activeCandidateId !== candidateId) {
    justChosenCandidateId = candidateId;
    lyricsChosen = true;
  }
  STATE.activeCandidateId = candidateId;
  if (applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration)) {
    // ローカル歌詞は専用ストレージが正本。通常キャッシュへ複製すると、
    // 削除後にキャッシュから復活するため保存しない。
    if (candidate.result._providerKey !== 'local') {
      const baseCacheKey = lyricsCacheKey(STATE.activeBaseInfo || info);
      const searchCacheKey = lyricsCacheKey(info);
      if (baseCacheKey) rememberLyricsInCache(baseCacheKey, candidate.result);
      if (searchCacheKey && searchCacheKey !== baseCacheKey) rememberLyricsInCache(searchCacheKey, candidate.result);
    }
  }
  lyricsChosen = false; // (not shown after all: the next drawing is not of this press)
  if (!keepOpen) closeLyricsToolsPane();
}

function bestLyricsCandidate() {
  return STATE.lyricCandidates.reduce(
    (best, candidate) => (!best || candidateFitScore(candidate) > candidateFitScore(best) ? candidate : best),
    null
  );
}

function renderCandidatePane() {
  if (candidateSaveBusy || !lyricsToolsPaneEl || closeIfPaneOpen('candidates')) return;
  openToolsPane(
    'candidates',
    '歌詞候補',
    STATE.isCollectingCandidates ? 'ほかの候補を探しています…' : 'ピンで、この曲の歌詞を固定できます。'
  );
  const message = paneMessage('ytmls-local-message');
  lyricsToolsPaneEl.append(message.element);

  const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
  const videoId = String(info?.videoId || getAuthoritativeVideoId() || '');
  const pinnedId = getPinnedLyricsEntry(videoId)?.candidateId;
  // Only the best candidate is marked, with the word おすすめ (no score: Apple's lists do not show an
  // internal number).
  const bestId = bestLyricsCandidate()?.id;
  for (const candidate of STATE.lyricCandidates) {
    const pinned = pinnedId === candidate.id;
    const row = panelPart(
      'div',
      {className: 'ytmls-candidate-row'},
      candidateButton(candidate, candidate.id === bestId)
    );
    row.dataset.candidateId = candidate.id;
    if (pinned) row.dataset.pinned = 'true';
    // The song's own lyrics (ローカル歌詞) have no pin: they are used without one, and a pinned copy
    // brought them back after they were deleted.
    if (candidate.result._providerKey !== 'local') {
      row.append(candidatePinButton({candidate, info, videoId, pinned, message}));
    }
    lyricsToolsPaneEl.append(row);
  }
  lyricsToolsPaneEl.append(paneCloseButton());
  if (typeof collectMoreCandidates === 'function') void collectMoreCandidates();
}

function candidateButton(candidate, best) {
  const {result} = candidate;
  const lineCount = Array.isArray(result.lines) ? result.lines.length : 0;
  const timed = ['syllable', 'word', 'line'].includes(result.syncLevel);
  const sub = panelPart(
    'span',
    {className: 'ytmls-candidate-sub'},
    panelPart('span', {
      className: 'ytmls-candidate-meta',
      textContent: `${timed ? `${syncLevelShortLabel(result.syncLevel)}同期` : '同期なし'} • ${lineCount}行`
    })
  );
  if (best) {
    // Small text at the right of the line, before the sync detail (not a pill).
    sub.prepend(panelPart('span', {className: 'ytmls-recommendation-badge', textContent: 'おすすめ'}));
  }
  const label = panelPart('span', {className: 'ytmls-candidate-label', textContent: result._source || '歌詞'});
  // The list stays open: the ✓ (in use) moves to the one pressed, and the lyrics change behind it.
  const button = paneButton('', 'ytmls-candidate-item ytmls-candidate-select', () => {
    if (candidateSaveBusy) return;
    selectLyricsCandidate(candidate.id, true);
    refreshCandidatePane();
  });
  button.append(panelPart('span', {className: 'ytmls-candidate-text'}, label, sub));
  if (candidate.id === STATE.activeCandidateId) button.dataset.active = 'true';
  // Just switched to this one by hand: its check springs in once (liquid-glass.css), not on every redraw.
  if (candidate.id === justChosenCandidateId) {
    button.classList.add('ytmls-just-chosen');
    justChosenCandidateId = '';
  }
  return button;
}

// A round pin drawn by the CSS, filled while this candidate is pinned: its words are for
// screen readers only.
function candidatePinButton({candidate, info, videoId, pinned, message}) {
  const source = candidate.result._source || 'この歌詞';
  const button = paneButton('', 'ytmls-candidate-pin', async () => {
    if (!videoId || candidateSaveBusy) return;
    candidateSaveBusy = true;
    const controls = Array.from(lyricsToolsPaneEl.querySelectorAll('button'), control => [control, control.disabled]);
    for (const [control] of controls) control.disabled = true;
    let redraw = false;
    try {
      redraw = await (pinned ? unpinCandidate(videoId, message) : pinCandidate(candidate, info, videoId, message));
    } finally {
      candidateSaveBusy = false;
      for (const [control, wasDisabled] of controls) control.disabled = wasDisabled;
    }
    if (redraw) refreshCandidatePane();
  });
  button.setAttribute('aria-pressed', String(pinned));
  button.dataset.pinned = String(pinned);
  button.setAttribute('aria-label', pinned ? `${source}の固定を解除` : `${source}をこの曲で固定`);
  return button;
}

// Both give back whether to draw the list again, so the pin, the ✓ (in use) and the lyrics change where they are.
async function pinCandidate(candidate, info, videoId, message) {
  const saved = await savePinnedLyricsCandidate(videoId, candidate, info);
  if (!saved.ok) {
    message.say(saved.message, true);
    return false;
  }
  const sameSong = String(getAuthoritativeVideoId() || '') === videoId;
  if (sameSong) selectLyricsCandidate(candidate.id, true);
  if (typeof showSavedPop === 'function') showSavedPop('この歌詞に固定しました');
  return sameSong;
}

async function unpinCandidate(videoId, message) {
  const removed = await deletePinnedLyricsEntry(videoId);
  if (!removed.ok) {
    message.say(removed.message, true);
    return false;
  }
  deleteLyricsCacheForVideoId(videoId);
  if (String(getAuthoritativeVideoId() || '') !== videoId) return false;
  // Back to the best fitting of the candidates already found, at once: searching again
  // emptied the lyrics for a moment, and usually brought back the same ones.
  const best = bestLyricsCandidate();
  if (!best) {
    closeLyricsToolsPane();
    restartLyricsSearch('固定を解除し、歌詞候補を検索中…');
    return false;
  }
  selectLyricsCandidate(best.id, true);
  // Chosen for you again (not by hand): a better one found later may still take its place.
  STATE.manualSelectedCandidateId = '';
  return true;
}

// Re-render the open candidate list in place (renderCandidatePane toggles when called directly).
function refreshCandidatePane() {
  updateLyricsToolsUi();
  candidateRefreshPending = false;
  if (!lyricsToolsPaneEl || lyricsToolsPaneEl.hidden || lyricsToolsPaneMode !== 'candidates' || candidateSaveBusy) {
    return;
  }
  if (lyricsToolsPaneEl.dataset.morphing === 'closing') return;
  if (candidatePointerDown) {
    candidateRefreshPending = true;
    return;
  }
  // Keep keyboard focus on the same control of the same candidate across the rebuild.
  const focused = document.activeElement;
  const focusedRow = focused && lyricsToolsPaneEl.contains(focused) ? focused.closest('.ytmls-candidate-row') : null;
  const focusedClass =
    focused && lyricsToolsPaneEl.contains(focused)
      ? ['ytmls-candidate-select', 'ytmls-candidate-pin', 'ytmls-tools-close'].find(name =>
          focused.classList.contains(name)
        )
      : '';
  const focusedId = focusedRow ? focusedRow.dataset.candidateId : '';
  const scrollTop = lyricsToolsPaneEl.scrollTop;
  lyricsToolsPaneMode = '';
  renderCandidatePane();
  lyricsToolsPaneEl.scrollTop = scrollTop;
  if (focusedClass) {
    const rows = Array.from(lyricsToolsPaneEl.querySelectorAll('.ytmls-candidate-row'));
    const scope = focusedId ? rows.find(row => row.dataset.candidateId === focusedId) : lyricsToolsPaneEl;
    const target = scope && scope.querySelector(`.${focusedClass}`);
    if (target) target.focus({preventScroll: true});
  }
}
