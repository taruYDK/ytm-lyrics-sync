  function closeMoreMenu(more) {
    if (!more?.open) return;
    const menu=more.querySelector('.ytmls-more-menu');
    const summary=more.querySelector(':scope > summary');
    if (!menu || typeof glassMorph !== 'function' || !glassMorphAllowed(menu)) { more.open=false; return; }
    if (more.dataset.closing==='true') return;
    more.dataset.closing='true';menu.style.pointerEvents='none';
    // Shrink back into the "その他" button.
    const settle=()=>{delete more.dataset.closing;menu.style.removeProperty('pointer-events');};
    glassMorph(menu, summary, {closing: true, onDone: () => {more.open=false;settle();}, onCancel: settle});
  }

  function createPanel() {
    if (panelEl) return;

    panelEl = document.createElement("div");
    panelEl.id = "ytmls-panel";
    panelEl.dataset.sync = "none";

    statusEl = document.createElement("div");
    statusEl.id = "ytmls-status";
    // Announce status changes only; a live panel would read every lyric line on each render.
    statusEl.setAttribute("aria-live", "polite");
    statusEl.textContent = STATE.statusText;
    panelEl.appendChild(statusEl);

    lyricsToolsEl = document.createElement("div");
    lyricsToolsEl.id = "ytmls-tools";

    candidateButtonEl = document.createElement("button");
    candidateButtonEl.type = "button";
    candidateButtonEl.className = "ytmls-tool-button";
    candidateButtonEl.setAttribute("aria-pressed", "false");
    candidateButtonEl.addEventListener("click", renderCandidatePane);

    manualSearchButtonEl = document.createElement("button");
    manualSearchButtonEl.type = "button";
    manualSearchButtonEl.className = "ytmls-tool-button";
    // Items that open a pane end in "…", as in Apple's menus.
    manualSearchButtonEl.textContent = "歌詞を検索…";
    manualSearchButtonEl.dataset.icon = "search";
    manualSearchButtonEl.setAttribute("aria-pressed", "false");
    manualSearchButtonEl.addEventListener("click", renderManualSearchPane);

    editLyricsButtonEl = document.createElement("button");
    editLyricsButtonEl.type = "button";
    editLyricsButtonEl.className = "ytmls-tool-button";
    editLyricsButtonEl.textContent = "歌詞を編集…";
    editLyricsButtonEl.dataset.icon = "pencil";
    editLyricsButtonEl.setAttribute("aria-pressed", "false");
    editLyricsButtonEl.addEventListener("click", renderLyricsEditPane);

    lyricsFindButtonEl = document.createElement("button");
    lyricsFindButtonEl.type = "button";
    lyricsFindButtonEl.className = "ytmls-tool-button";
    lyricsFindButtonEl.textContent = "歌詞から言葉を探す…";
    lyricsFindButtonEl.dataset.icon = "find";
    lyricsFindButtonEl.setAttribute("aria-pressed", "false");
    lyricsFindButtonEl.addEventListener("click", renderLyricsFindPane);

    localLyricsButtonEl = document.createElement("button");
    localLyricsButtonEl.type = "button";
    localLyricsButtonEl.className = "ytmls-tool-button ytmls-local-lyrics-button";
    localLyricsButtonEl.textContent = "歌詞を追加…";
    localLyricsButtonEl.dataset.icon = "plus";
    localLyricsButtonEl.setAttribute("aria-pressed", "false");
    localLyricsButtonEl.addEventListener("click", renderLocalLyricsPane);

    const more = document.createElement("details");
    more.id = "ytmls-more";
    const moreToggle = document.createElement("summary");
    moreToggle.className = "ytmls-tool-button";
    // A round "…" button, like Apple Music's more-actions button (it read "その他" before). The dots are
    // their own element (the summary's ::after holds the glass behind them).
    moreToggle.classList.add("ytmls-more-dots-button");
    moreToggle.setAttribute("aria-label", "歌詞のメニュー");
    moreToggle.title = "歌詞のメニュー";
    const moreDots = document.createElement("span");
    moreDots.className = "ytmls-more-dots";
    moreDots.setAttribute("aria-hidden", "true");
    moreDots.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><circle cx="4" cy="10" r="1.9"/><circle cx="10" cy="10" r="1.9"/><circle cx="16" cy="10" r="1.9"/></svg>';
    moreToggle.append(moreDots);
    moreToggle.addEventListener('click',event=>{
      if(!more.open)return;
      event.preventDefault();
      // Pressed again while it shrinks back: grow out of the button again instead of ignoring the press.
      if(more.dataset.closing==='true'&&typeof stopGlassMorph==='function'){stopGlassMorph(menu);fitMoreMenu(more,menu);glassMorph(menu,moreToggle);return;}
      closeMoreMenu(more);
    });
    const menu = document.createElement("div");
    menu.className = "ytmls-more-menu";
    function menuGroup(title, id) {
      const group = document.createElement('div');
      group.id = id;
      group.className = 'ytmls-menu-group';
      group.setAttribute('role', 'group');
      const label = document.createElement('div');
      label.className = 'ytmls-menu-label';
      label.id = id + '-label';
      label.textContent = title;
      group.setAttribute('aria-labelledby', label.id);
      group.append(label);
      return group;
    }
    const displayGroup = menuGroup('表示', 'ytmls-practice-controls');
    const playbackGroup = menuGroup('再生・同期', 'ytmls-playback-menu');
    const lyricsGroup = menuGroup('歌詞の検索・編集', 'ytmls-lyrics-menu');
    lyricsGroup.append(lyricsFindButtonEl, manualSearchButtonEl, localLyricsButtonEl, editLyricsButtonEl);
    // The menu draws the glass and its rim; the body inside scrolls (so the rim never scrolls away).
    const menuBody = document.createElement("div");
    menuBody.className = "ytmls-more-body";
    menuBody.append(displayGroup, playbackGroup, lyricsGroup);
    menu.append(menuBody);
    more.append(moreToggle, menu);
    lyricsToolsEl.append(candidateButtonEl, more);
    for (const button of [candidateButtonEl, manualSearchButtonEl, editLyricsButtonEl, localLyricsButtonEl, lyricsFindButtonEl]) {
      button.addEventListener("click", () => { closeMoreMenu(more); });
    }
    document.addEventListener("click", event => {
      if (more.open && !more.contains(event.target)) closeMoreMenu(more);
    });
    // As tall as the window allows below it, so the whole menu shows (it scrolls only when it cannot).
    more.addEventListener("toggle", () => {
      if (!more.open) return;
      menu.style.maxHeight = "";
      const top = menu.getBoundingClientRect().top;
      if (top > 0) menu.style.maxHeight = `${Math.max(240, Math.floor(window.innerHeight - top - 12))}px`;
    });
    more.addEventListener("keydown", event => {
      if (event.key === "Escape") { closeMoreMenu(more); moreToggle.focus(); event.stopPropagation(); }
    });
    panelEl.appendChild(lyricsToolsEl);

    diagnosticsEl = document.createElement("div");
    diagnosticsEl.id = "ytmls-diagnostics";
    diagnosticsSummaryEl = document.createElement("span");
    diagnosticsSummaryEl.className = "ytmls-diagnostics-summary";
    diagnosticsCopyButtonEl = document.createElement("button");
    diagnosticsCopyButtonEl.type = "button";
    diagnosticsCopyButtonEl.className = "ytmls-diagnostics-button";
    diagnosticsCopyButtonEl.dataset.icon = "copy";
    diagnosticsCopyButtonEl.textContent = "診断情報をコピー";
    diagnosticsCopyButtonEl.addEventListener("click", () => copyDiagnostics(false));
    // Everything, with the long lines about YouTube Music's page layout.
    diagnosticsDetailButtonEl = document.createElement("button");
    diagnosticsDetailButtonEl.type = "button";
    diagnosticsDetailButtonEl.className = "ytmls-diagnostics-button";
    diagnosticsDetailButtonEl.dataset.icon = "copy";
    diagnosticsDetailButtonEl.textContent = "詳しい情報をコピー";
    diagnosticsDetailButtonEl.addEventListener("click", () => copyDiagnostics(true));
    const diagnosticsButtons = document.createElement("div");
    diagnosticsButtons.className = "ytmls-diagnostics-buttons";
    diagnosticsButtons.append(diagnosticsCopyButtonEl, diagnosticsDetailButtonEl);
    diagnosticsEl.append(diagnosticsSummaryEl, diagnosticsButtons);
    const diagnosticDetails = document.createElement("details");
    diagnosticDetails.className = "ytmls-diagnostic-details";
    const diagnosticToggle = document.createElement("summary");
    diagnosticToggle.textContent = "診断情報";
    diagnosticToggle.dataset.icon = "info";
    diagnosticDetails.append(diagnosticToggle, diagnosticsEl);
    // Rarely needed: its own footer under the last group, without a heading.
    const diagnosticsGroup = document.createElement("div");
    diagnosticsGroup.id = "ytmls-diagnostics-menu";
    diagnosticsGroup.className = "ytmls-menu-group ytmls-menu-footer";
    // The extension's settings, in the middle of the page (settings-overlay.js).
    const settingsButton = document.createElement("button");
    settingsButton.type = "button";
    settingsButton.className = "ytmls-tool-button";
    settingsButton.id = "ytmls-open-settings";
    settingsButton.dataset.icon = "gear";
    settingsButton.textContent = "設定…";
    settingsButton.addEventListener("click", () => { closeMoreMenu(more); openSettingsOverlay(); });
    diagnosticsGroup.append(settingsButton, diagnosticDetails);
    menuBody.append(diagnosticsGroup);
    // The Perf: timings only run while someone is looking at the diagnostics.
    diagnosticDetails.addEventListener("toggle", () => { if (diagnosticDetails.open && typeof perfProbeStart === "function") perfProbeStart(); });
    more.addEventListener("toggle", () => {
      if (more.open) { fitMoreMenu(more, menu); if (typeof updateHelpfulUi === "function") updateHelpfulUi(); }
      else diagnosticDetails.open = false;
    });
    // Grow out of the button as soon as it opens (a mutation runs before the next paint).
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (!more.open || more.dataset.closing === "true") return;
      fitMoreMenu(more, menu);
      if (typeof glassMorph === "function") glassMorph(menu, moreToggle);
    }).observe(more, { attributes: true, attributeFilter: ["open"] });

    lyricsToolsPaneEl = document.createElement("div");
    lyricsToolsPaneEl.id = "ytmls-tools-pane";
    // Its height moves on a spring when its content changes (pane-resize.js).
    if (typeof watchPaneResize === "function") watchPaneResize(lyricsToolsPaneEl);
    // The lyrics slide with it as it opens and closes from the "…" menu (pane-resize.js).
    if (typeof watchPaneMorph === "function") watchPaneMorph(lyricsToolsPaneEl);
    // Every pane closes from a round × at its top right, like the timing pane (each pane is built
    // afresh, so the × is put back whenever its content is replaced). The panes' own 閉じる buttons
    // stay in the page for focus and keyboard order, hidden (liquid-glass.css).
    const paneX = document.createElement("button");
    paneX.type = "button";
    paneX.className = "ytmls-pane-x";
    paneX.setAttribute("aria-label", "閉じる");
    // Drawn, not the × character (it sat off centre in the circle; its glyph box differs by font).
    paneX.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
    paneX.addEventListener("click", () => closeLyricsToolsPane());
    if (typeof MutationObserver === "function") {
      new MutationObserver(() => {
        if (lyricsToolsPaneEl.firstElementChild && paneX.parentNode !== lyricsToolsPaneEl) lyricsToolsPaneEl.prepend(paneX);
      }).observe(lyricsToolsPaneEl, {childList: true});
    }
    lyricsToolsPaneEl.hidden = true;
    // Tool panes grow out of the button that opened them (a menu item counts as "その他").
    let toolPaneAnchor = null;
    lyricsToolsEl.addEventListener("click", event => {
      const button = event.target.closest?.("button, summary");
      if (button) toolPaneAnchor = button.closest(".ytmls-more-menu") ? moreToggle : button;
    }, true);
    // Closing by hand ("閉じる", the same button again, Escape) shrinks back into that button.
    // Switching to another pane or closing for other reasons stays instant.
    const closeToolPaneByHand = () => {
      if (lyricsToolsPaneEl.hidden || lyricsToolsPaneEl.dataset.morphing === "closing" || candidateSaveBusy) return false;
      const anchor = toolPaneAnchor?.isConnected && toolPaneAnchor.getClientRects().length ? toolPaneAnchor : candidateButtonEl;
      if (typeof glassMorph !== "function" || !glassMorphAllowed(lyricsToolsPaneEl)) return false;
      const mode = lyricsToolsPaneMode;
      // Lift the pane out of the layout where it is, so the lyrics move back at once and the
      // glass shrinks over them (instead of leaving a gap that closes with a jump at the end).
      const pane = lyricsToolsPaneEl;
      const lifted = { position: "absolute", top: `${pane.offsetTop}px`, left: `${pane.offsetLeft}px`, width: `${pane.offsetWidth}px`, height: `${pane.offsetHeight}px`, margin: "0", zIndex: "31" };
      if (pane.offsetParent) Object.assign(pane.style, lifted);
      pane.style.pointerEvents = "none";
      const unlift = () => { for (const key of ["position", "top", "left", "width", "height", "margin", "z-index", "pointer-events"]) pane.style.removeProperty(key); };
      glassMorph(pane, anchor, { closing: true, onCancel: unlift, onDone: () => {
        unlift();
        // Another pane opened meanwhile: keep it.
        if (lyricsToolsPaneMode === mode) closeLyricsToolsPane();
      } });
      return true;
    };
    lyricsToolsPaneEl.addEventListener("click", event => {
      if (!event.target.closest?.(".ytmls-tools-close, .ytmls-pane-x")) return;
      if (closeToolPaneByHand()) { event.stopImmediatePropagation(); event.preventDefault(); }
    }, true);
    lyricsToolsEl.addEventListener("click", event => {
      const button = event.target.closest?.("#ytmls-tools > .ytmls-tool-button[aria-pressed='true']");
      if (button && closeToolPaneByHand()) { event.stopImmediatePropagation(); event.preventDefault(); }
    }, true);
    // Escape closes the pane, but not while a Japanese conversion is open or a field is in use
    // (Escape there belongs to the IME or the field, and closing would drop unsaved text).
    lyricsToolsPaneEl.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      if (event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (lyricsToolsPaneEl.hidden || candidateSaveBusy) return;
      event.stopPropagation();
      if (!closeToolPaneByHand() && lyricsToolsPaneEl.dataset.morphing !== "closing") closeLyricsToolsPane();
      (toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl)?.focus();
    });
    // Another pane replacing the contents during a hand close takes over: stop the shrink.
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (lyricsToolsPaneEl.dataset.morphing === "closing" && typeof stopGlassMorph === "function") stopGlassMorph(lyricsToolsPaneEl);
    }).observe(lyricsToolsPaneEl, { childList: true });
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (lyricsToolsPaneEl.hidden) { lyricsToolsPaneEl.wasShown = false; return; }
      if (lyricsToolsPaneEl.wasShown) return;
      lyricsToolsPaneEl.wasShown = true;
      if (typeof glassMorph === "function") glassMorph(lyricsToolsPaneEl, toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl);
    }).observe(lyricsToolsPaneEl, { attributes: true, attributeFilter: ["hidden"] });
    // Rebuilding the candidate list under a press would swallow the click: wait until it ends.
    lyricsToolsPaneEl.addEventListener("pointerdown", () => { candidatePointerDown = true; });
    const endCandidatePress = () => {
      if (!candidatePointerDown) return;
      candidatePointerDown = false;
      if (candidateRefreshPending) setTimeout(refreshCandidatePane, 0);
    };
    window.addEventListener("pointerup", endCandidatePress, true);
    window.addEventListener("pointercancel", endCandidatePress, true);
    panelEl.appendChild(lyricsToolsPaneEl);

    listEl = document.createElement("div");
    listEl.id = "ytmls-list";
    panelEl.appendChild(listEl);
    bindScrollInteraction();

    applySettings();
    updateLyricsToolsUi();
    renderLines();
  }

  function ensureLyricsMount() {
    maintainExternalLyricsTab();
    const renderer = externalLyricsOpen ? externalLyricsHost : findLyricsRenderer();
    if (!renderer) {
      if (lyricsRendererEl) lyricsRendererEl.classList.remove("ytmls-replaced");
      lyricsRendererEl = null;
      if (panelEl) { panelEl.style.display = "none"; panelEl.remove(); }
      lyricsWasVisible = false;
      return;
    }

    createPanel();

    if (lyricsRendererEl !== renderer) {
      if (lyricsRendererEl) lyricsRendererEl.classList.remove("ytmls-replaced");
      lyricsRendererEl = renderer;
    }

    if (panelEl && panelEl.parentElement !== renderer) {
      renderer.prepend(panelEl);
      renderLines();
    }

    // 歌詞タブを開き直した時、古いスクロール位置（特に最下部）をそのまま使わない。
    // From the page's marks (no style or layout work every 300ms): the panel is active and the
    // renderer is not hidden.
    const isVisible = isLyricsPanelActive() && !renderer.closest("[hidden]") && (renderer === externalLyricsHost || isLyricsViewVisible());
    if (isVisible && !lyricsWasVisible) {
      // Give the next animation frame time to restart before the watchdog checks.
      trackingDisplayResumedAt = performance.now();
      // 「歌詞」タブを開いた瞬間にも実再生曲と表示歌詞を照合する。
      // 前曲DOM/歌詞が裏で残っていても、そのまま見せず次曲検索へ切り替える。
      const activeVideoId = getAuthoritativeVideoId();
      if (STATE.hasLyricsResult && STATE.displayedVideoId && activeVideoId && STATE.displayedVideoId !== activeVideoId) {
        STATE.searchGeneration += 1;
        STATE.lastTrackKey = null;
        STATE.trackCandidateKey = "";
        STATE.trackCandidateSince = 0;
        setTimeout(() => {
          if (!STATE.enabled) return;
          clearLyricsForNewTrack("次の曲の歌詞を読み込み中…");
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
    if (externalLyricsOpen && STATE.enabled && lyricsRendererEl === externalLyricsHost && panelEl?.parentElement === externalLyricsHost) return true;
    if (!lyricsRendererEl || !lyricsRendererEl.isConnected ||
        lyricsRendererEl.getAttribute("page-type") !== "MUSIC_PAGE_TYPE_TRACK_LYRICS" ||
        panelEl?.parentElement !== lyricsRendererEl) return false;
    const selected = getSelectedPlayerTab();
    if (!selected) return true; // Older layouts expose only the renderer's page-type.
    return isLyricsLabelText(tabLabel(selected));
  }

  let bridgeEnabledSetting;
  function applySettings() {
    if (bridgeEnabledSetting !== STATE.enabled) {
      bridgeEnabledSetting = STATE.enabled;
      sendToPlayerBridge({type:'tracking-config',enabled:STATE.enabled===true});
    }
    // Only what changed is written: this runs every 300ms, and writing even the same value (above
    // all the attribute on <html>, which many style rules depend on) made the browser recheck the
    // styles of the whole page each time — tens of milliseconds on a big YouTube Music page.
    const setStyle = (el, prop, value) => { if (el && el.style[prop] !== value) el.style[prop] = value; };
    const setData = (el, key, value) => { if (el && el.dataset[key] !== value) el.dataset[key] = value; };
    setStyle(listEl, "fontSize", STATE.fontSize + "px");
    if (panelEl) {
      setData(panelEl, "sync", STATE.syncLevel || "none");
      setData(panelEl, "trackingMode", "auto");
      setData(panelEl, "wordTracking", "silky"); // the soft-edged word fill (the only one now)
      setData(panelEl, "wordGlow", STATE.wordGlow === false ? "off" : "on");
      setData(panelEl, "focusFade", STATE.focusFade ? "on" : "off");
    }

    // 拡張が有効な間はYouTube Music標準歌詞へフォールバックしない。
    // 外部同期歌詞が見つからない場合も、標準歌詞を露出させず拡張パネルに状態を表示する。
    const shouldReplaceNative = STATE.enabled && isLyricsPanelActive();

    setStyle(panelEl, "display", shouldReplaceNative ? "flex" : "none");
    if (!shouldReplaceNative) {
      const more = panelEl?.querySelector("#ytmls-more");
      if (more?.open) more.open = false;
    }
    if (lyricsRendererEl && lyricsRendererEl.classList.contains("ytmls-replaced") !== shouldReplaceNative) {
      lyricsRendererEl.classList.toggle("ytmls-replaced", shouldReplaceNative);
    }
    const enabledValue = STATE.enabled ? "true" : "false";
    if (document.documentElement && document.documentElement.getAttribute("data-ytmls-enabled") !== enabledValue) {
      document.documentElement.setAttribute("data-ytmls-enabled", enabledValue);
    }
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
    if (STATE.hasLyricsResult && (STATE.isSearching || STATE.isCollectingCandidates) &&
        /(探し中|検索中|確認中|準備中|探索中)/.test(String(text || ""))) {
      return;
    }
    STATE.statusText = text;
    if (statusEl) statusEl.textContent = text;
    // The search's end shows here: the candidates badge follows it (red when nothing was found).
    if (typeof candidateButtonEl !== "undefined" && candidateButtonEl) updateLyricsToolsUi();
    updatePlayerBarHealth();
    updateDiagnosticsSummary();
  }

  function sourceLabel(source, syncLevel) {
    if (syncLevel === "syllable") return `${source} • 音節追跡中`;
    if (syncLevel === "word") return `${source} • 単語追跡中`;
    if (syncLevel === "line") return `${source} • 行追跡中`;
    return `${source} • 同期なし`;
  }
