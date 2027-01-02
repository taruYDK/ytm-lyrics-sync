// ---------- 設定 ----------
// 文字の太さ・行の間隔: marks on the page (style.css), written only when they change; the lyrics
// then line up again on the current line (the lines' height changed).
function applyLyricsTypeSettings() {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (!root?.dataset) return;
  const weight = STATE.lyricsWeight;
  const spacing = STATE.lyricsSpacing;
  let changed = false;
  if (root.dataset.ytmlsLyricsWeight !== weight) {
    root.dataset.ytmlsLyricsWeight = weight;
    changed = true;
  }
  if (root.dataset.ytmlsLyricsSpacing !== spacing) {
    root.dataset.ytmlsLyricsSpacing = spacing;
    changed = true;
  }
  if (changed && typeof scheduleTrackingRealignment === 'function') scheduleTrackingRealignment();
}

// 背景の明るさ: a mark on the page, for the ones that paint the cover's background (apple-shell's ambient.js,
// music-glass.js), who paint it anew when it changes.
function applyBackdropLight() {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (!root?.dataset || (root.dataset.ytmlsBackdrop || 'normal') === STATE.backdropLight) return;
  root.dataset.ytmlsBackdrop = STATE.backdropLight;
  document.dispatchEvent(new Event('ytmls-backdrop-light'));
}

// Saved by versions before this one and used by nothing now: cleared when found (trackingEnabled:
// the 読むモード switch; lyrics always follow playback).
const OLD_SETTINGS = ['trackingMode', 'scrollReturnDelay', 'sourcePreference', 'timingOffsetMs'];
function clearOldSettings(data) {
  const found = OLD_SETTINGS.filter(key => data[key] !== null && data[key] !== undefined);
  if (data.trackingEnabled === false) found.push('trackingEnabled');
  if (!found.length) return;
  try {
    chrome.storage.sync.remove(found, () => {
      void chrome.runtime?.lastError;
    });
  } catch (_) {}
}

function loadSettings() {
  try {
    chrome.storage.sync.get(
      {
        ...YTMLSSettings.defaults('fontSize', 'uiVersion', ...PAGE_SETTINGS),
        trackingEnabled: true,
        ...Object.fromEntries(OLD_SETTINGS.map(key => [key, null]))
      },
      applyLoadedSettings
    );
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (!areaName || areaName === 'local') applyLocalDataChanges(changes);
      if (!areaName || areaName === 'sync') applySettingChanges(changes);
    });
  } catch (_) {
    // 拡張機能再読み込み直後などは無視
  }
}

function applyLoadedSettings(data) {
  for (const key of PAGE_SETTINGS) STATE[key] = YTMLSSettings.read(key, data[key]);
  STATE.settingsLoaded = true;
  applyLyricsTypeSettings();
  applyBackdropLight();
  clearOldSettings(data);
  if ((data.uiVersion || 0) < 6) {
    STATE.fontSize = 32;
    chrome.storage.sync.set({fontSize: 32, uiVersion: 6});
  } else {
    STATE.fontSize = Number(data.fontSize) || 32;
  }

  if (typeof applyPracticePrefs === 'function') applyPracticePrefs();
  applySettings();
  if (STATE.enabled) {
    STATE.lastTrackKey = null;
    tick();
  }
}

// The line being sung shown again where it is now (its timing or look changed).
function refreshCurrentLine() {
  const media = getVideoElement();
  if (media && STATE.hasSync && canTrackCurrentPlayback(media)) {
    updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
  }
}

// Song data (edits, timing, pinned and own lyrics) saved here or in another tab.
function applyLocalDataChanges(changes) {
  // Edits saved in another tab for the song shown here are applied right away.
  const editsChange = changes[LYRICS_EDITS_STORAGE_KEY];
  const shownId = String(STATE.displayedVideoId || '');
  const editsForShownChanged = Boolean(
    editsChange &&
    shownId &&
    JSON.stringify((STATE.lyricsEdits || {})[shownId] || null) !==
      JSON.stringify((editsChange.newValue || {})[shownId] || null)
  );
  for (const [key, field] of [
    [LYRICS_EDITS_STORAGE_KEY, 'lyricsEdits'],
    [MANUAL_SEARCH_STORAGE_KEY, 'manualSearchOverrides']
  ]) {
    if (changes[key]) STATE[field] = changes[key].newValue || {};
  }
  for (const [key, field, loaded] of [
    [PINNED_LYRICS_STORAGE_KEY, 'pinnedLyrics', 'pinnedLyricsLoaded'],
    [LOCAL_LYRICS_STORAGE_KEY, 'localLyrics', 'localLyricsLoaded']
  ]) {
    if (!changes[key]) continue;
    const value = changes[key].newValue;
    STATE[field] = value && typeof value === 'object' ? value : {};
    STATE[loaded] = true;
  }
  if (followSavedData(changes)) return finishLocalDataChanges(changes);
  if (editsForShownChanged && lyricsToolsPaneMode !== 'edit' && typeof activeOriginalLyricsCandidate === 'function') {
    const candidate = activeOriginalLyricsCandidate();
    const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
    if (candidate && info && STATE.lastTrackKey) {
      applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
    }
  }
  finishLocalDataChanges(changes);
}
function finishLocalDataChanges(changes) {
  if (typeof LYRICS_CACHE_STORAGE_KEY !== 'undefined' && changes[LYRICS_CACHE_STORAGE_KEY]) {
    mergeLyricsCacheChange(changes[LYRICS_CACHE_STORAGE_KEY]);
  }
  if (changes[TRACK_TIMING_OFFSETS_STORAGE_KEY]) {
    takeSavedTrackTiming(changes[TRACK_TIMING_OFFSETS_STORAGE_KEY].newValue);
    updateTrackTimingControl();
    if (STATE.enabled) refreshCurrentLine();
  }
  if (changes[PINNED_LYRICS_STORAGE_KEY] || changes[LOCAL_LYRICS_STORAGE_KEY]) updateLyricsToolsUi();
}

// Settings changed in the settings screen (or another tab): the new values first, then what has to
// happen at once. The rest (lineFill …) is read each time it is used.
function applySettingChanges(changes) {
  for (const key of PAGE_SETTINGS) if (changes[key]) STATE[key] = YTMLSSettings.read(key, changes[key].newValue);
  if (changes.fontSize) STATE.fontSize = Number(changes.fontSize.newValue) || 32;

  if (changes.readingJapanese || changes.readingEnglish) void refreshLyricsReadings(true);
  if (changes.trackingPosition) scheduleTrackingRealignment();
  if (changes.manualScrollReturnMs && isManualScrollPaused()) pauseAutoScrollFromUser();
  if (changes.enabled) {
    if (STATE.enabled) STATE.lastTrackKey = null;
    // Turned off in an outro: the next-song card and its colour in the background go too (the
    // tick that would take them away stops with the extension).
    else if (typeof endNextSong === 'function') endNextSong();
    applySettings();
    tick();
  }
  if (changes.fontSize) {
    applySettings();
    scheduleTrackingRealignment();
  }
  if (changes.wordGlow || changes.showAvToggle || changes.playerLook || changes.fullscreenVideoPlace) applySettings();
  if (changes.shuffleOpens) applySettings();
  if (changes.lyricsWeight || changes.lyricsSpacing) applyLyricsTypeSettings();
  if (changes.backdropLight) applyBackdropLight();
  // Turned on in the outro: the card comes now; turned off: it goes.
  if (changes.outroNextSong && typeof showOutroNext === 'function') {
    void showOutroNext(STATE.outroNextSong && nextSongDue());
  }
  if (changes.focusFade) {
    applySettings();
    refreshCurrentLine();
  }
  if (changes.autoLyricsOnIdle) {
    if (STATE.autoLyricsOnIdle) armLyricsAutoOpenIfNeeded(getAuthoritativeVideoId());
    else cancelLyricsAutoOpen();
  }
  if (changes.providerOrder || changes.providerEnabled) {
    deleteLyricsCacheForVideoId(getAuthoritativeVideoId());
    restartLyricsSearch('提供元設定を反映して再検索中…');
  }
}
