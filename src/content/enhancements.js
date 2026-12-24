// Convenience controls reuse the existing playback and settings paths.
// 小・中・大 with 文字サイズを曲ごとに覚える on: saved for this song only. Shown at once (the lyrics and
// the chosen button); the save follows in order, and the button stays usable while saving.
function saveSongFontSize(sizes, button, size) {
  const id = practiceVideoId();
  if (!practiceCurrent(id) || !practiceLocalReady) return;
  practicePendingSettings[id] = {...(practicePendingSettings[id] || {}), fontSize: size};
  applyPracticePrefs();
  for (const other of sizes.querySelectorAll(':scope > button')) {
    other.setAttribute('aria-pressed', String(other === button));
  }
  button.dataset.saving = 'true';
  void queuePracticeSettingsSave(() =>
    savePracticeEntry(id, {...practiceEntry(id), settings: {...(practiceEntry(id).settings || {}), fontSize: size}})
  )
    .then(() => {
      button.removeAttribute('aria-description');
      // The last choice wins: drop the pending value once its own save is done.
      if (practicePendingSettings[id]?.fontSize === size) {
        delete practicePendingSettings[id].fontSize;
        if (!Object.keys(practicePendingSettings[id]).length) delete practicePendingSettings[id];
        applyPracticePrefs();
      }
    })
    .catch(e => {
      // Keep the chosen size on screen for now (it stays pending) and say why it was not kept.
      button.setAttribute('aria-description', '保存できませんでした：' + e.message);
      if (typeof reportSaveError === 'function') reportSaveError(e);
    })
    .finally(() => {
      delete button.dataset.saving;
    });
}
function ensureEnhancementControls() {
  const menu = lyricsToolsEl?.querySelector('.ytmls-more-menu');
  if (!menu || !panelEl) return;
  const display = menu.querySelector('#ytmls-practice-controls');
  const playback = menu.querySelector('#ytmls-playback-menu');
  if (!display || !playback) return;
  if (!display.querySelector('.ytmls-size-presets')) {
    const sizes = document.createElement('div');
    sizes.className = 'ytmls-size-presets';
    sizes.setAttribute('aria-label', '歌詞の文字サイズ');
    // The text size for every song (the same setting as 文字サイズ in the settings page), or, with
    // 文字サイズを曲ごとに覚える on, for this song only.
    for (const [name, size] of [
      ['小', 26],
      ['中', 32],
      ['大', 40]
    ]) {
      const button = practiceButton(sizes, name, () => {
        if (!practiceSyncReady) return;
        if (practiceGlobal.fontSizePerSong) {
          saveSongFontSize(sizes, button, size);
          return;
        }
        // Shown at once (the lyrics and the chosen button); the save follows.
        const before = practiceGlobal.fontSize;
        practiceGlobal.fontSize = size;
        applyPracticePrefs();
        for (const other of sizes.querySelectorAll(':scope > button')) {
          other.setAttribute('aria-pressed', String(other === button));
        }
        try {
          chrome.storage.sync.set({fontSize: size, uiVersion: 9}, () => {
            const error = chrome.runtime.lastError;
            if (!error) {
              button.removeAttribute('aria-description');
              return;
            }
            // Not kept: back to the size that is saved, and say why.
            if (practiceGlobal.fontSize === size) {
              practiceGlobal.fontSize = before;
              applyPracticePrefs();
            }
            button.setAttribute('aria-description', '保存できませんでした：' + (error.message || ''));
            if (typeof reportSaveError === 'function') reportSaveError(Error(error.message || '保存できませんでした'));
          });
        } catch (e) {
          practiceGlobal.fontSize = before;
          applyPracticePrefs();
          if (typeof reportSaveError === 'function') reportSaveError(e);
        }
      });
      button.setAttribute('aria-label', '文字サイズ ' + name);
      button.dataset.size = String(size);
    }
    // Between the heading's line (with 共通設定に戻す) and the tiles.
    (display.querySelector('.ytmls-menu-reset') || display.querySelector('.ytmls-menu-label')).after(sizes);
    if (typeof attachGlassSegment === 'function') attachGlassSegment(sizes);
    // Timing is adjusted from the player bar's 歌詞 0.0秒 button (inside this menu on narrow windows), so no second entry here.
  }
  const available = practiceCurrent(STATE.displayedVideoId) && STATE.lines.length > 0;
  display.querySelectorAll('.ytmls-size-presets button').forEach(b => {
    if (!b.dataset.saving) {
      b.disabled = !available || !practiceSyncReady || (practiceGlobal.fontSizePerSong && !practiceLocalReady);
    }
    const current = String(Number(b.dataset.size) === Number(STATE.fontSize));
    if (b.getAttribute('aria-pressed') !== current) b.setAttribute('aria-pressed', current);
  });
  const empty = panelEl.querySelector('#ytmls-empty');
  if (!empty) return;
  let emptyActions = empty.querySelector('#ytmls-empty-actions');
  if (!emptyActions) {
    emptyActions = document.createElement('div');
    emptyActions.id = 'ytmls-empty-actions';
    practiceButton(emptyActions, '歌詞を追加', () => renderLocalLyricsPane());
    practiceButton(emptyActions, '別の条件で探す', () => renderManualSearchPane());
    empty.append(emptyActions);
  }
  emptyActions.hidden = Boolean(STATE.lines.length || STATE.isSearching || !STATE.enabled || !STATE.lastTrackKey);
  emptyActions.children[0].disabled = Boolean(localLyricsButtonEl?.disabled);
  emptyActions.children[1].disabled = Boolean(manualSearchButtonEl?.disabled);
}
