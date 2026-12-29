function closeMoreMenu(more) {
  if (!more?.open) return;
  const menu = more.querySelector('.ytmls-more-menu');
  const summary = more.querySelector(':scope > summary');
  if (!menu || typeof glassMorph !== 'function' || !glassMorphAllowed(menu)) {
    more.open = false;
    return;
  }
  if (more.dataset.closing === 'true') return;
  more.dataset.closing = 'true';
  menu.style.pointerEvents = 'none';
  // Shrink back into the "その他" button.
  const settle = () => {
    delete more.dataset.closing;
    menu.style.removeProperty('pointer-events');
  };
  glassMorph(menu, summary, {
    closing: true,
    onDone: () => {
      more.open = false;
      settle();
    },
    onCancel: settle
  });
}

function ensureLyricsMount() {
  maintainExternalLyricsTab();
  const renderer = externalLyricsOpen ? externalLyricsHost : findLyricsRenderer();
  if (!renderer) {
    if (lyricsRendererEl) lyricsRendererEl.classList.remove('ytmls-replaced');
    lyricsRendererEl = null;
    if (panelEl) {
      panelEl.style.display = 'none';
      panelEl.remove();
    }
    lyricsWasVisible = false;
    return;
  }

  createPanel();

  if (lyricsRendererEl !== renderer) {
    if (lyricsRendererEl) lyricsRendererEl.classList.remove('ytmls-replaced');
    lyricsRendererEl = renderer;
  }

  if (panelEl && panelEl.parentElement !== renderer) {
    renderer.prepend(panelEl);
    renderLines();
  }

  // 歌詞タブを開き直した時、古いスクロール位置（特に最下部）をそのまま使わない。
  // From the page's marks (no style or layout work every 300ms): the panel is active and the
  // renderer is not hidden.
  const isVisible =
    isLyricsPanelActive() &&
    !renderer.closest('[hidden]') &&
    (renderer === externalLyricsHost || isLyricsViewVisible());
  if (isVisible && !lyricsWasVisible) {
    // Give the next animation frame time to restart before the watchdog checks.
    trackingDisplayResumedAt = performance.now();
    // 「歌詞」タブを開いた瞬間にも実再生曲と表示歌詞を照合する。
    // 前曲DOM/歌詞が裏で残っていても、そのまま見せず次曲検索へ切り替える。
    const activeVideoId = getAuthoritativeVideoId();
    if (STATE.hasLyricsResult && STATE.displayedVideoId && activeVideoId && STATE.displayedVideoId !== activeVideoId) {
      STATE.searchGeneration += 1;
      STATE.lastTrackKey = null;
      STATE.trackCandidateKey = '';
      STATE.trackCandidateSince = 0;
      setTimeout(() => {
        if (!STATE.enabled) return;
        clearLyricsForNewTrack('次の曲の歌詞を読み込み中…');
        tick();
      }, 0);
    } else if (STATE.hasLyricsResult) {
      requestAnimationFrame(() => {
        const media = getVideoElement();
        if (STATE.hasSync && media && canTrackCurrentPlayback(media)) {
          STATE.currentIndex = -1;
          STATE.currentWordIndex = -1;
          updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
        } else if (listEl) {
          listEl.scrollTop = 0;
        }
      });
    }
  }
  lyricsWasVisible = isVisible;

  applySettings();
}

function isLyricsPanelActive() {
  if (
    externalLyricsOpen &&
    STATE.enabled &&
    lyricsRendererEl === externalLyricsHost &&
    panelEl?.parentElement === externalLyricsHost
  ) {
    return true;
  }
  if (
    !lyricsRendererEl ||
    !lyricsRendererEl.isConnected ||
    lyricsRendererEl.getAttribute('page-type') !== 'MUSIC_PAGE_TYPE_TRACK_LYRICS' ||
    panelEl?.parentElement !== lyricsRendererEl
  ) {
    return false;
  }
  const selected = getSelectedPlayerTab();
  if (!selected) return true; // Older layouts expose only the renderer's page-type.
  return isLyricsLabelText(tabLabel(selected));
}

let bridgeEnabledSetting;
function applySettings() {
  if (bridgeEnabledSetting !== STATE.enabled) {
    bridgeEnabledSetting = STATE.enabled;
    sendToPlayerBridge({type: 'tracking-config', enabled: STATE.enabled === true});
  }
  // Only what changed is written: this runs every 300ms, and writing even the same value (above
  // all the attribute on <html>, which many style rules depend on) made the browser recheck the
  // styles of the whole page each time — tens of milliseconds on a big YouTube Music page.
  const setStyle = (el, prop, value) => {
    if (el && el.style[prop] !== value) el.style[prop] = value;
  };
  const setData = (el, key, value) => {
    if (el && el.dataset[key] !== value) el.dataset[key] = value;
  };
  setStyle(listEl, 'fontSize', `calc(${STATE.fontSize}px * var(--ytmls-look-text, 1))`);
  if (panelEl) {
    setData(panelEl, 'sync', STATE.syncLevel || 'none');
    setData(panelEl, 'trackingMode', 'auto');
    setData(panelEl, 'wordTracking', 'silky'); // the soft-edged word fill (the only one now)
    setData(panelEl, 'wordGlow', STATE.wordGlow === false ? 'off' : 'on');
    setData(panelEl, 'focusFade', STATE.focusFade ? 'on' : 'off');
  }

  // 拡張が有効な間はYouTube Music標準歌詞へフォールバックしない。
  // 外部同期歌詞が見つからない場合も、標準歌詞を露出させず拡張パネルに状態を表示する。
  const shouldReplaceNative = STATE.enabled && isLyricsPanelActive();

  setStyle(panelEl, 'display', shouldReplaceNative ? 'flex' : 'none');
  if (!shouldReplaceNative) {
    const more = panelEl?.querySelector('#ytmls-more');
    if (more?.open) more.open = false;
  }
  if (lyricsRendererEl && lyricsRendererEl.classList.contains('ytmls-replaced') !== shouldReplaceNative) {
    lyricsRendererEl.classList.toggle('ytmls-replaced', shouldReplaceNative);
  }
  const enabledValue = STATE.enabled ? 'true' : 'false';
  if (document.documentElement && document.documentElement.getAttribute('data-ytmls-enabled') !== enabledValue) {
    document.documentElement.setAttribute('data-ytmls-enabled', enabledValue);
  }
  // YouTube Music's 曲／動画 switch hidden (playing-screen.css).
  setData(document.documentElement, 'ytmlsAvHidden', String(Boolean(STATE.enabled && STATE.showAvToggle === false)));
  // Where the video is behind the fullscreen lyrics (apple-shell.js fitVideo).
  setData(document.documentElement, 'ytmlsVideoPlace', STATE.enabled ? STATE.fullscreenVideoPlace || 'full' : 'full');
  // The form of the Now Playing page (apple-shell.js fitPlayerLook, player-looks.css).
  setData(document.documentElement, 'ytmlsPlayerLook', STATE.enabled ? STATE.playerLook || 'under' : '');
  // Whether the red シャッフル opens it (album-buttons.js).
  setData(document.documentElement, 'ytmlsShuffleOpens', STATE.shuffleOpens);
  if (resyncButtonEl && resyncButtonEl.hidden !== !STATE.enabled) resyncButtonEl.hidden = !STATE.enabled;
  if (trackTimingButtonEl && trackTimingButtonEl.hidden !== !STATE.enabled) trackTimingButtonEl.hidden = !STATE.enabled;
  updateLyricsToolsUi();
  if (!STATE.enabled) {
    closeExternalLyrics();
    if (externalLyricsButton) externalLyricsButton.hidden = true;
    closeTrackTimingPopover();
    closeLyricsToolsPane();
  }
}

function setStatus(text) {
  if (STATE.contextInvalidated) text = CONTEXT_RELOAD_MESSAGE;
  // すでに歌詞を表示できている間は、裏検索の進捗表示で見出しを上書きしない。
  // 歌詞候補を開いたときの裏の候補集めでも同じ。
  if (
    STATE.hasLyricsResult &&
    (STATE.isSearching || STATE.isCollectingCandidates) &&
    /(探し中|検索中|確認中|準備中|探索中)/.test(String(text || ''))
  ) {
    return;
  }
  STATE.statusText = text;
  if (statusEl) statusEl.textContent = text;
  // The search's end shows here: the candidates badge follows it (red when nothing was found).
  if (typeof candidateButtonEl !== 'undefined' && candidateButtonEl) updateLyricsToolsUi();
  updatePlayerBarHealth();
  updateDiagnosticsSummary();
}

function sourceLabel(source, syncLevel) {
  if (syncLevel === 'syllable') return `${source} • 音節追跡中`;
  if (syncLevel === 'word') return `${source} • 単語追跡中`;
  if (syncLevel === 'line') return `${source} • 行追跡中`;
  return `${source} • 同期なし`;
}
