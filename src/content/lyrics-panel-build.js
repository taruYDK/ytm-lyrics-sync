// ---------- 歌詞パネルの組み立て ----------
// The panel of the lyrics tab, once: the status line, the tools (候補・「…」メニュー), the pane they
// open, and the lyrics list. lyrics-panel.js puts it in the page and keeps it up to date.
function createPanel() {
  if (panelEl) return;
  panelEl = panelPart('div', {id: 'ytmls-panel'});
  panelEl.dataset.sync = 'none';

  statusEl = panelPart('div', {id: 'ytmls-status', textContent: STATE.statusText});
  // Announce status changes only; a live panel would read every lyric line on each render.
  statusEl.setAttribute('aria-live', 'polite');

  candidateButtonEl = toolButton('', '', renderCandidatePane);
  // Items that open a pane end in "…", as in Apple's menus.
  manualSearchButtonEl = toolButton('別の歌詞を検索…', 'search', renderManualSearchPane);
  editLyricsButtonEl = toolButton('歌詞を編集…', 'pencil', renderLyricsEditPane);
  lyricsFindButtonEl = toolButton('歌詞の中を探す…', 'find', renderLyricsFindPane);
  localLyricsButtonEl = toolButton('歌詞を追加…', 'plus', renderLocalLyricsPane);
  const {more, moreToggle} = createMoreMenu({
    view: [lyricsFindButtonEl],
    fix: [editLyricsButtonEl],
    source: [manualSearchButtonEl, localLyricsButtonEl]
  });
  candidateButtonEl.addEventListener('click', () => closeMoreMenu(more));
  lyricsToolsEl = panelPart('div', {id: 'ytmls-tools'}, candidateButtonEl, more);

  createToolsPane(moreToggle);
  listEl = panelPart('div', {id: 'ytmls-list'});
  panelEl.append(statusEl, lyricsToolsEl, lyricsToolsPaneEl, listEl);
  bindScrollInteraction();

  applySettings();
  updateLyricsToolsUi();
  renderLines();
}

// A round field of a small pane, with a sign at its left (search, song, artist, ruby) in place of a label.
function pillField(icon, control) {
  const field = panelPart('label', {className: 'ytmls-pill-field'}, control);
  field.dataset.icon = icon;
  return field;
}
function panelPart(tag, props, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  if (children.length) el.append(...children);
  return el;
}
function panelButton(label, icon, className, onClick) {
  const button = panelPart('button', {type: 'button', className, textContent: label});
  if (icon) button.dataset.icon = icon;
  button.addEventListener('click', onClick);
  return button;
}
// A button that opens a pane (pressed while its pane is open).
function toolButton(label, icon, onClick) {
  const button = panelButton(label, icon, 'ytmls-tool-button', onClick);
  button.setAttribute('aria-pressed', 'false');
  return button;
}

// ---------- 「…」メニュー ----------
// Short enough to be seen whole (liquid-glass.css lays it out): 表示 as small tiles side by side, the
// other items two to a row by what they are for: seeing the lyrics, putting these ones right, getting
// others; 設定… and 診断情報 last. Added later: 全画面で表示 (practice-menu.js), ふりがなを編集… (readings.js)
// and, unless they are in the player bar (wide windows), タイミング調整 and 読み込み直す (timing-popover.js).
function createMoreMenu({view, fix, source}) {
  // A round "…" button, like Apple Music's more-actions button (it read "その他" before). The dots are
  // their own element (the summary's ::after holds the glass behind them).
  const moreDots = panelPart('span', {className: 'ytmls-more-dots'});
  moreDots.setAttribute('aria-hidden', 'true');
  moreDots.innerHTML =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><circle cx="4" cy="10" r="1.9"/><circle cx="10" cy="10" r="1.9"/><circle cx="16" cy="10" r="1.9"/></svg>';
  const moreToggle = panelPart('summary', {className: 'ytmls-tool-button ytmls-more-dots-button'}, moreDots);
  moreToggle.setAttribute('aria-label', '歌詞のメニュー');

  // The menu draws the glass and its rim; the body inside scrolls (so the rim never scrolls away).
  const menuBody = panelPart(
    'div',
    {className: 'ytmls-more-body'},
    menuGroup('表示', 'ytmls-practice-controls', [
      panelPart('div', {className: 'ytmls-menu-label', textContent: '表示'})
    ]),
    menuGroup('見る', 'ytmls-view-menu', view),
    menuGroup('直す', 'ytmls-lyrics-menu', fix),
    menuGroup('別の歌詞にする', 'ytmls-source-menu', source)
  );
  const menu = panelPart('div', {className: 'ytmls-more-menu'}, menuBody);
  const more = panelPart('details', {id: 'ytmls-more'}, moreToggle, menu);
  const diagnosticDetails = createDiagnostics();
  // The extension's settings, in the middle of the page (settings-overlay.js).
  const settingsButton = panelButton('設定…', 'gear', 'ytmls-tool-button', () => {
    closeMoreMenu(more);
    openSettingsOverlay();
  });
  settingsButton.id = 'ytmls-open-settings';
  // Rarely needed: their own footer under the last group, without a heading.
  menuBody.append(
    panelPart(
      'div',
      {id: 'ytmls-diagnostics-menu', className: 'ytmls-menu-group ytmls-menu-footer'},
      settingsButton,
      diagnosticDetails
    )
  );

  for (const button of [...view, ...fix, ...source]) button.addEventListener('click', () => closeMoreMenu(more));
  bindMoreMenu(more, moreToggle, menu, diagnosticDetails);
  return {more, moreToggle};
}

// The group's name is for screen readers only (lines between the groups set them apart).
function menuGroup(title, id, children) {
  const group = panelPart('div', {id, className: 'ytmls-menu-group'}, ...children);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  return group;
}

function createDiagnostics() {
  diagnosticsSummaryEl = panelPart('span', {className: 'ytmls-diagnostics-summary'});
  diagnosticsCopyButtonEl = panelButton('診断情報をコピー', 'copy', 'ytmls-diagnostics-button', () =>
    copyDiagnostics(false)
  );
  // Everything, with the long lines about YouTube Music's page layout.
  diagnosticsDetailButtonEl = panelButton('詳しい情報をコピー', 'copy', 'ytmls-diagnostics-button', () =>
    copyDiagnostics(true)
  );
  diagnosticsEl = panelPart(
    'div',
    {id: 'ytmls-diagnostics'},
    diagnosticsSummaryEl,
    panelPart('div', {className: 'ytmls-diagnostics-buttons'}, diagnosticsCopyButtonEl, diagnosticsDetailButtonEl)
  );
  const toggle = panelPart('summary', {textContent: '診断情報'});
  toggle.dataset.icon = 'info';
  const details = panelPart('details', {className: 'ytmls-diagnostic-details'}, toggle, diagnosticsEl);
  // The Perf: timings only run while someone is looking at the diagnostics.
  details.addEventListener('toggle', () => {
    if (details.open && typeof perfProbeStart === 'function') perfProbeStart();
  });
  return details;
}

function bindMoreMenu(more, moreToggle, menu, diagnosticDetails) {
  moreToggle.addEventListener('click', event => {
    if (!more.open) return;
    event.preventDefault();
    // Pressed again while it shrinks back: grow out of the button again instead of ignoring the press.
    if (more.dataset.closing === 'true' && typeof stopGlassMorph === 'function') {
      stopGlassMorph(menu);
      fitMoreMenu(more, menu);
      glassMorph(menu, moreToggle);
      return;
    }
    closeMoreMenu(more);
  });
  document.addEventListener('click', event => {
    if (!more.open || more.contains(event.target)) return;
    // In the fullscreen view, a click on the page underneath is not the person's: the lyrics tab opened
    // by itself there (auto-open.js) closed the menu while it was being read.
    const view = more.closest('#ytmls-fullscreen');
    if (view && !view.contains(event.target)) return;
    closeMoreMenu(more);
  });
  more.addEventListener('keydown', event => {
    // Closed already (its button keeps the focus): this Escape is for what is behind, such as the
    // fullscreen view, which could not be closed by it any more.
    if (event.key === 'Escape' && more.open) {
      closeMoreMenu(more);
      moreToggle.focus();
      event.stopPropagation();
    }
  });
  more.addEventListener('toggle', () => {
    if (!more.open) {
      diagnosticDetails.open = false;
      return;
    }
    fitMoreMenu(more, menu);
    if (typeof updateHelpfulUi === 'function') updateHelpfulUi();
  });
  // Grow out of the button as soon as it opens (a mutation runs before the next paint).
  onPanelMutation(more, {attributes: true, attributeFilter: ['open']}, () => {
    if (!more.open || more.dataset.closing === 'true') return;
    fitMoreMenu(more, menu);
    if (typeof glassMorph === 'function') glassMorph(menu, moreToggle);
  });
}

function onPanelMutation(target, options, react) {
  if (typeof MutationObserver === 'function') new MutationObserver(react).observe(target, options);
}

// ---------- 候補・検索・編集などの画面 ----------
function createToolsPane(moreToggle) {
  lyricsToolsPaneEl = panelPart('div', {id: 'ytmls-tools-pane'});
  // Its height moves on a spring when its content changes (pane-resize.js).
  if (typeof watchPaneResize === 'function') watchPaneResize(lyricsToolsPaneEl);
  // The lyrics slide with it as it opens and closes from the "…" menu (pane-resize.js).
  if (typeof watchPaneMorph === 'function') watchPaneMorph(lyricsToolsPaneEl);
  keepPaneCloseButton();
  lyricsToolsPaneEl.hidden = true;
  bindToolsPane(moreToggle);
  holdCandidatesUnderPress();
}

// Every pane closes from a round × at its top right, like the timing pane (each pane is built
// afresh, so the × is put back whenever its content is replaced). The panes' own 閉じる buttons
// stay in the page for focus and keyboard order, hidden (liquid-glass.css).
function keepPaneCloseButton() {
  const paneX = panelButton('', '', 'ytmls-pane-x', () => closeLyricsToolsPane());
  paneX.setAttribute('aria-label', '閉じる');
  // Drawn, not the × character (it sat off centre in the circle; its glyph box differs by font).
  paneX.innerHTML =
    '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  onPanelMutation(lyricsToolsPaneEl, {childList: true}, () => {
    if (lyricsToolsPaneEl.firstElementChild && paneX.parentNode !== lyricsToolsPaneEl) lyricsToolsPaneEl.prepend(paneX);
  });
}

// Tool panes grow out of the button that opened them (a menu item counts as the "…" button), and
// shrink back into it when closed by hand.
function bindToolsPane(moreToggle) {
  let toolPaneAnchor = null;
  lyricsToolsEl.addEventListener(
    'click',
    event => {
      const button = event.target.closest?.('button, summary');
      if (button) toolPaneAnchor = button.closest('.ytmls-more-menu') ? moreToggle : button;
    },
    true
  );
  // Closing by hand ("閉じる", the same button again, Escape) shrinks back into that button.
  // Switching to another pane or closing for other reasons stays instant.
  const closeToolPaneByHand = () => {
    if (lyricsToolsPaneEl.hidden || lyricsToolsPaneEl.dataset.morphing === 'closing' || candidateSaveBusy) return false;
    const anchor =
      toolPaneAnchor?.isConnected && toolPaneAnchor.getClientRects().length ? toolPaneAnchor : candidateButtonEl;
    if (typeof glassMorph !== 'function' || !glassMorphAllowed(lyricsToolsPaneEl)) return false;
    const mode = lyricsToolsPaneMode;
    // Lift the pane out of the layout where it is, so the lyrics move back at once and the
    // glass shrinks over them (instead of leaving a gap that closes with a jump at the end).
    const pane = lyricsToolsPaneEl;
    const lifted = {
      position: 'absolute',
      top: `${pane.offsetTop}px`,
      left: `${pane.offsetLeft}px`,
      width: `${pane.offsetWidth}px`,
      height: `${pane.offsetHeight}px`,
      margin: '0',
      zIndex: '31'
    };
    if (pane.offsetParent) Object.assign(pane.style, lifted);
    pane.style.pointerEvents = 'none';
    const unlift = () => {
      for (const key of ['position', 'top', 'left', 'width', 'height', 'margin', 'z-index', 'pointer-events']) {
        pane.style.removeProperty(key);
      }
    };
    glassMorph(pane, anchor, {
      closing: true,
      onCancel: unlift,
      onDone: () => {
        unlift();
        // Another pane opened meanwhile: keep it.
        if (lyricsToolsPaneMode === mode) closeLyricsToolsPane();
      }
    });
    return true;
  };
  lyricsToolsPaneEl.addEventListener(
    'click',
    event => {
      if (!event.target.closest?.('.ytmls-tools-close, .ytmls-pane-x')) return;
      if (closeToolPaneByHand()) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );
  lyricsToolsEl.addEventListener(
    'click',
    event => {
      const button = event.target.closest?.("#ytmls-tools > .ytmls-tool-button[aria-pressed='true']");
      if (button && closeToolPaneByHand()) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );
  // Escape closes the pane from its fields too, but not while a Japanese conversion or a list of choices
  // is open (Escape is for them), nor with something typed and not saved: the note says how to leave.
  // Pressing an empty part of the pane keeps the focus in it.
  lyricsToolsPaneEl.tabIndex = -1;
  lyricsToolsPaneEl.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    const list = event.target.closest?.('select');
    if (list && CSS.supports('selector(:open)') && list.matches(':open')) return;
    if (lyricsToolsPaneEl.hidden || candidateSaveBusy) return;
    event.stopPropagation();
    if (lyricsToolsPaneUnsaved?.()) {
      const note = lyricsToolsPaneEl.querySelector('.ytmls-tools-note');
      if (note) note.textContent = '未保存です。やめるときは × で閉じます。';
      return;
    }
    if (!closeToolPaneByHand() && lyricsToolsPaneEl.dataset.morphing !== 'closing') closeLyricsToolsPane();
    (toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl)?.focus();
  });
  // Another pane replacing the contents during a hand close takes over: stop the shrink.
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (lyricsToolsPaneEl.dataset.morphing === 'closing' && typeof stopGlassMorph === 'function') {
        stopGlassMorph(lyricsToolsPaneEl);
      }
    }).observe(lyricsToolsPaneEl, {childList: true});
  }
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (lyricsToolsPaneEl.hidden) {
        lyricsToolsPaneEl.wasShown = false;
        return;
      }
      if (lyricsToolsPaneEl.wasShown) return;
      lyricsToolsPaneEl.wasShown = true;
      if (typeof glassMorph === 'function') {
        glassMorph(lyricsToolsPaneEl, toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl);
      }
    }).observe(lyricsToolsPaneEl, {attributes: true, attributeFilter: ['hidden']});
  }
}

// Rebuilding the candidate list under a press would swallow the click: wait until it ends.
function holdCandidatesUnderPress() {
  lyricsToolsPaneEl.addEventListener('pointerdown', () => {
    candidatePointerDown = true;
  });
  const endCandidatePress = () => {
    if (!candidatePointerDown) return;
    candidatePointerDown = false;
    if (candidateRefreshPending) setTimeout(refreshCandidatePane, 0);
  };
  window.addEventListener('pointerup', endCandidatePress, true);
  window.addEventListener('pointercancel', endCandidatePress, true);
}
