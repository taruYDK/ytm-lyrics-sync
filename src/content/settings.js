  // ---------- 設定 ----------
  function boundedTrackingSetting(value, fallback, min, max) {
    const number = typeof value === "number" ? value : NaN;
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  }
  // 文字の太さ・行の間隔: marks on the page (style.css), written only when they change; the lyrics
  // then line up again on the current line (the lines' height changed).
  function applyLyricsTypeSettings() {
    const root = typeof document === "undefined" ? null : document.documentElement;
    if (!root?.dataset) return;
    const weight = ["light", "heavy"].includes(STATE.lyricsWeight) ? STATE.lyricsWeight : "normal";
    const spacing = ["narrow", "wide"].includes(STATE.lyricsSpacing) ? STATE.lyricsSpacing : "normal";
    let changed = false;
    if (root.dataset.ytmlsLyricsWeight !== weight) { root.dataset.ytmlsLyricsWeight = weight; changed = true; }
    if (root.dataset.ytmlsLyricsSpacing !== spacing) { root.dataset.ytmlsLyricsSpacing = spacing; changed = true; }
    if (changed && typeof scheduleTrackingRealignment === "function") scheduleTrackingRealignment();
  }

  function loadSettings() {
    try {
      chrome.storage.sync.get(
        {
          enabled: true,
          fontSize: 32,
          readingJapanese: true,
          readingEnglish: true,
          trackingPosition: 30,
          manualScrollReturnMs: 3500,
          trackingEnabled: true, // read only to clear an old saved "off" (読むモード was removed)
          wordGlow: true,
          lineFill: true,
          prefetchNextLyrics: true,
          outroNextSong: true,
          paneResizeMotion: true,
          fullscreenProgressLine: true,
          fullscreenIdleCenter: true,
          outroCoverFlight: true,
          lyricsWeight: "normal",
          lyricsSpacing: "normal",
          focusFade: true,
          autoLyricsOnIdle: true,
          providerOrder: DEFAULT_PROVIDER_ORDER,
          providerEnabled: normalizedProviderEnabled({}),
          uiVersion: 0,
          trackingMode: null, scrollReturnDelay: null, sourcePreference: null, timingOffsetMs: null,
        },
        (data) => {
          STATE.trackingPosition = boundedTrackingSetting(data.trackingPosition, 30, 25, 65);
          STATE.manualScrollReturnMs = boundedTrackingSetting(data.manualScrollReturnMs, 3500, 1000, 10000);
          STATE.readingJapanese = data.readingJapanese !== false;
          STATE.readingEnglish = data.readingEnglish !== false;
          STATE.enabled = data.enabled !== false;
          // 読むモード was removed: lyrics always follow playback. A saved "off" from before is cleared.
          if (data.trackingEnabled === false) chrome.storage.sync.remove('trackingEnabled', () => void chrome.runtime.lastError);
          STATE.autoLyricsOnIdle = data.autoLyricsOnIdle !== false;
          STATE.focusFade = data.focusFade !== false;
          STATE.wordGlow = data.wordGlow !== false;
          STATE.lineFill = data.lineFill !== false;
          STATE.prefetchNextLyrics = data.prefetchNextLyrics !== false;
          STATE.outroNextSong = data.outroNextSong !== false;
          STATE.paneResizeMotion = data.paneResizeMotion !== false;
          STATE.fullscreenProgressLine = data.fullscreenProgressLine !== false;
          STATE.fullscreenIdleCenter = data.fullscreenIdleCenter !== false;
          STATE.outroCoverFlight = data.outroCoverFlight !== false;
          STATE.lyricsWeight = data.lyricsWeight;
          STATE.lyricsSpacing = data.lyricsSpacing;
          applyLyricsTypeSettings();
          STATE.providerOrder = normalizedProviderOrder(data.providerOrder);
          STATE.providerEnabled = normalizedProviderEnabled(data.providerEnabled);

          // もう使わない昔の設定が残っていれば消す。
          try {
            const oldKeys = ["trackingMode", "scrollReturnDelay", "sourcePreference", "timingOffsetMs"].filter(key => data[key] !== null && data[key] !== undefined);
            if (oldKeys.length) chrome.storage.sync.remove(oldKeys, () => { void chrome.runtime?.lastError; });
          } catch (_) {}

          if ((data.uiVersion || 0) < 6) {
            STATE.fontSize = 32;
            chrome.storage.sync.set({ fontSize: 32, uiVersion: 6 });
          } else {
            STATE.fontSize = Number(data.fontSize) || 32;
          }

          if (typeof applyPracticePrefs === "function") applyPracticePrefs();
          applySettings();
          if (STATE.enabled) {
            STATE.lastTrackKey = null;
            tick();
          }
        }
      );

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (!areaName || areaName === "local") {
          // Edits saved in another tab for the song shown here are applied right away.
          const editsChange = changes[LYRICS_EDITS_STORAGE_KEY];
          const shownId = String(STATE.displayedVideoId || "");
          const editsForShownChanged = Boolean(editsChange && shownId &&
            JSON.stringify((STATE.lyricsEdits || {})[shownId] || null) !== JSON.stringify((editsChange.newValue || {})[shownId] || null));
          for (const [key, field] of [
            [TRACK_TIMING_OFFSETS_STORAGE_KEY, "trackTimingOffsets"],
            [LYRICS_EDITS_STORAGE_KEY, "lyricsEdits"],
            [MANUAL_SEARCH_STORAGE_KEY, "manualSearchOverrides"],
          ]) {
            if (changes[key]) STATE[field] = changes[key].newValue || {};
          }
          if (editsForShownChanged && lyricsToolsPaneMode !== "edit" && typeof activeOriginalLyricsCandidate === "function") {
            const candidate = activeOriginalLyricsCandidate();
            const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
            if (candidate && info && STATE.lastTrackKey) applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
          }
          if (typeof LYRICS_CACHE_STORAGE_KEY !== "undefined" && changes[LYRICS_CACHE_STORAGE_KEY]) mergeLyricsCacheChange(changes[LYRICS_CACHE_STORAGE_KEY]);
          if (changes[TRACK_TIMING_OFFSETS_STORAGE_KEY]) {
            updateTrackTimingControl();
            const media = getVideoElement();
            if (STATE.enabled && STATE.hasSync && canTrackCurrentPlayback(media)) {
              updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
            }
          }
          if (changes[PINNED_LYRICS_STORAGE_KEY]) {
            const value = changes[PINNED_LYRICS_STORAGE_KEY].newValue;
            STATE.pinnedLyrics = value && typeof value === "object" ? value : {};
            STATE.pinnedLyricsLoaded = true;
          }
          if (changes[LOCAL_LYRICS_STORAGE_KEY]) {
            const value = changes[LOCAL_LYRICS_STORAGE_KEY].newValue;
            STATE.localLyrics = value && typeof value === "object" ? value : {};
            STATE.localLyricsLoaded = true;
          }
          if (changes[PINNED_LYRICS_STORAGE_KEY] || changes[LOCAL_LYRICS_STORAGE_KEY]) {
            updateLyricsToolsUi();
          }
        }

        if (areaName && areaName !== "sync") return;
        if (changes.readingJapanese || changes.readingEnglish) {
          if (changes.readingJapanese) STATE.readingJapanese = changes.readingJapanese.newValue !== false;
          if (changes.readingEnglish) STATE.readingEnglish = changes.readingEnglish.newValue !== false;
          void refreshLyricsReadings();
        }
        if (changes.trackingPosition) {
          STATE.trackingPosition = boundedTrackingSetting(changes.trackingPosition.newValue, 30, 25, 65);
          scheduleTrackingRealignment();
        }
        if (changes.manualScrollReturnMs) {
          STATE.manualScrollReturnMs = boundedTrackingSetting(changes.manualScrollReturnMs.newValue, 3500, 1000, 10000);
          if (isManualScrollPaused()) pauseAutoScrollFromUser();
        }
        if (changes.enabled) {
          STATE.enabled = changes.enabled.newValue !== false;
          if (STATE.enabled) STATE.lastTrackKey = null;
          // Turned off in an outro: the next-song card and its colour in the background go too (the
          // tick that would take them away stops with the extension).
          else if (STATE.lyricsOutro && typeof setLyricsOutro === "function") setLyricsOutro(false);
          applySettings();
          tick();
        }

        if (changes.fontSize) {
          STATE.fontSize = Number(changes.fontSize.newValue) || 32;
          applySettings();
          scheduleTrackingRealignment();
        }


        if (changes.wordGlow) {
          STATE.wordGlow = changes.wordGlow.newValue !== false;
          applySettings();
        }
        // The next tick fills the line again, or takes the fill off (tracking.js lineFillLeft).
        if (changes.lineFill) STATE.lineFill = changes.lineFill.newValue !== false;

        if (changes.paneResizeMotion) STATE.paneResizeMotion = changes.paneResizeMotion.newValue !== false;
        if (changes.fullscreenProgressLine) STATE.fullscreenProgressLine = changes.fullscreenProgressLine.newValue !== false;
        if (changes.fullscreenIdleCenter) STATE.fullscreenIdleCenter = changes.fullscreenIdleCenter.newValue !== false;
        if (changes.outroCoverFlight) STATE.outroCoverFlight = changes.outroCoverFlight.newValue !== false;
        if (changes.lyricsWeight || changes.lyricsSpacing) {
          if (changes.lyricsWeight) STATE.lyricsWeight = changes.lyricsWeight.newValue;
          if (changes.lyricsSpacing) STATE.lyricsSpacing = changes.lyricsSpacing.newValue;
          applyLyricsTypeSettings();
        }
        if (changes.prefetchNextLyrics) STATE.prefetchNextLyrics = changes.prefetchNextLyrics.newValue !== false;
        if (changes.outroNextSong) {
          STATE.outroNextSong = changes.outroNextSong.newValue !== false;
          // Turned on in the outro: the card comes now; turned off: it goes.
          if (typeof showOutroNext === "function") void showOutroNext(STATE.outroNextSong && STATE.lyricsOutro);
        }

        if (changes.focusFade) {
          STATE.focusFade = changes.focusFade.newValue !== false;
          applySettings();
          const media = getVideoElement();
          if (media && STATE.hasSync && canTrackCurrentPlayback(media)) updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
        }

        if (changes.autoLyricsOnIdle) {
          STATE.autoLyricsOnIdle = changes.autoLyricsOnIdle.newValue !== false;
          if (!STATE.autoLyricsOnIdle) {
            cancelLyricsAutoOpen();
          } else {
              armLyricsAutoOpenIfNeeded(getAuthoritativeVideoId());
          }
        }

        if (changes.providerOrder || changes.providerEnabled) {
          STATE.providerOrder = normalizedProviderOrder(
            changes.providerOrder ? changes.providerOrder.newValue : STATE.providerOrder
          );
          STATE.providerEnabled = normalizedProviderEnabled(
            changes.providerEnabled ? changes.providerEnabled.newValue : STATE.providerEnabled
          );
          deleteLyricsCacheForVideoId(getAuthoritativeVideoId());
          restartLyricsSearch("提供元設定を反映して再検索中…");
        }
      });
    } catch (_) {
      // 拡張機能再読み込み直後などは無視
    }
  }
