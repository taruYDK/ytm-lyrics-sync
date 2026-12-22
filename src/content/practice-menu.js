// This song's display, right in the その他 menu (it used to be a pane of its own): ふりがな, カタカナ
// 読み, ローマ字 and 和訳 (a Japanese translation under each line of foreign lyrics) as switch rows,
// saved for this song only, and 共通設定に戻す while it has its own.
const PRACTICE_MENU_SWITCHES = [
  ['ふりがな', 'readingJapanese', 'kana'],
  ['カタカナ読み', 'readingEnglish', 'katakana'],
  ['ローマ字', 'showRomaji', 'romaji'],
  ['和訳', 'showTranslation', 'translate']
];
// Settings the settings page never turns off for every song (ローマ字 is set only here; 和訳 there is
// an "on for every song", which each song can still turn off): their switches always work.
const PRACTICE_SONG_ONLY = ['showRomaji', 'showTranslation'];
// Whether this song's own value shows anything other than the common settings would. A switch put
// back to the common value is no longer this song's own: it is not saved, and the reset row goes.
function practiceSettingDiffers(key, value) {
  if (key === 'fontSize') {
    return Boolean(practiceGlobal.fontSizePerSong) && Number(value) !== Number(practiceGlobal.fontSize);
  }
  // A reading switched off in the settings is off for every song whatever the song says.
  if (key === 'readingJapanese' || key === 'readingEnglish') return practiceGlobal[key] !== false && value === false;
  if (key === 'showRomaji') return value === true;
  if (key === 'showTranslation') return Boolean(value) !== (practiceGlobal.showTranslation === true);
  return true;
}
function savePracticeMenuSetting(key, value) {
  const id = practiceVideoId();
  if (!practiceCurrent(id) || !practiceLocalReady || !practiceSyncReady) return;
  const metadata = {title: STATE.lastDisplayedTitle || '', artist: STATE.lastDisplayedArtist || ''};
  // Shown at once and kept until its save is done (the menu is redrawn from the saved settings every
  // 300ms: in between, the switch went back to the old side for a moment).
  if (key !== null) practicePendingSettings[id] = {...(practicePendingSettings[id] || {}), [key]: value};
  const settle = () => {
    const pending = practicePendingSettings[id];
    if (key === null || !pending || pending[key] !== value) return;
    delete pending[key];
    if (!Object.keys(pending).length) delete practicePendingSettings[id];
  };
  void queuePracticeSettingsSave(() => {
    const entry = practiceEntry(id);
    if (key === null) {
      const next = {...entry, ...metadata};
      delete next.settings;
      return savePracticeEntry(id, next);
    }
    const settings = {...(entry.settings || {}), [key]: value};
    if (!practiceSettingDiffers(key, value)) delete settings[key];
    const next = {...entry, ...metadata, settings};
    if (!Object.keys(settings).length) delete next.settings;
    return savePracticeEntry(id, next);
  })
    .catch(e => {
      if (typeof reportSaveError === 'function') reportSaveError(e);
    })
    .finally(() => {
      settle();
      if (typeof lyricsToolsEl !== 'undefined') ensurePracticeControls();
    });
}
function ensurePracticeControls() {
  const menu = lyricsToolsEl?.querySelector('.ytmls-more-menu');
  if (!menu) return;
  const group = menu.querySelector('#ytmls-practice-controls');
  if (!group) return;
  if (!group.querySelector('button')) {
    practiceButton(group, '全画面で表示', () => {
      const details = menu.closest('details');
      if (details) closeMoreMenu(details);
      openPracticeFullscreen();
    }).dataset.icon = 'expand';
    for (const [label, key, icon] of PRACTICE_MENU_SWITCHES) {
      const row = practiceButton(group, '', () => {
        if (row.disabled) return;
        const on = row.getAttribute('aria-checked') !== 'true';
        savePracticeMenuSetting(key, on);
        row.setAttribute('aria-checked', String(on));
        // 和訳 on: from this click, the translator can get its language ready (a download the first time).
        if (key === 'showTranslation' && on) void startLyricsTranslationFromClick(STATE.lines);
      });
      // Like the items in Apple's menus: a ✓ at the right end while it is on (no switch).
      row.classList.add('ytmls-menu-switch-row');
      row.dataset.icon = icon;
      row.dataset.setting = key;
      row.setAttribute('role', 'checkbox');
      const name = document.createElement('span');
      name.className = 'ytmls-menu-name';
      name.textContent = label;
      const check = document.createElement('span');
      check.className = 'ytmls-menu-check';
      check.setAttribute('aria-hidden', 'true');
      row.append(name, check);
    }
    const reset = practiceButton(group, 'この曲の表示を共通設定に戻す', () => savePracticeMenuSetting(null));
    reset.classList.add('ytmls-menu-reset');
    reset.dataset.icon = 'reset';
    // No "only after loading" line under it (helpful-ui.js): that line coming and going changed the size too.
    reset.dataset.noHint = 'true';
  }
  const available = practiceCurrent(STATE.displayedVideoId) && STATE.lines.length > 0;
  const ready = available && practiceLocalReady && practiceSyncReady;
  const own = practiceEntry(practiceVideoId()).settings || {};
  const prefs = {...practiceGlobal, ...own, ...(practicePendingSettings[practiceVideoId()] || {})};
  for (const button of group.querySelectorAll(':scope > button')) {
    const key = button.dataset.setting;
    // 全画面で表示 also without lyrics (only the reset needs this song's lyrics and settings loaded).
    if (!key) {
      button.disabled = button.classList.contains('ytmls-menu-reset') ? !ready : !(STATE.enabled && practiceHasSong());
      continue;
    }
    // A reading switched off in the settings is off for every song.
    const globallyOff = !PRACTICE_SONG_ONLY.includes(key) && practiceGlobal[key] === false;
    button.disabled = !ready || globallyOff;
    const checked = String(!globallyOff && Boolean(prefs[key]));
    if (button.getAttribute('aria-checked') !== checked) button.setAttribute('aria-checked', checked);
    const note = globallyOff
      ? '設定画面でOFFになっています'
      : key === 'showTranslation'
        ? '外国語の歌詞の下に日本語訳（ブラウザー内蔵の翻訳。この曲だけに保存）'
        : 'この曲だけに保存';
    if (button.getAttribute('aria-description') !== note) button.setAttribute('aria-description', note);
  }
  const reset = group.querySelector('.ytmls-menu-reset');
  // (Only for what this song has of its own that is in use: its size only while sizes are per song.)
  // Always there, so turning a switch on or off never changes the menu's size (it came and went, and the
  // menu grew and shrank by a row); faded and not pressable while nothing of this song's own differs
  // from the common settings (a switch turned on and off again leaves nothing to put back).
  if (reset) {
    const mine = {...own, ...(practicePendingSettings[practiceVideoId()] || {})};
    const nothing = !Object.entries(mine).some(([key, value]) => practiceSettingDiffers(key, value));
    if (reset.hidden) reset.hidden = false;
    const off = !ready || nothing;
    if (reset.disabled !== off) reset.disabled = off;
  }
}
// ---------- 全画面の「…」メニュー ----------
// The lyrics panel's own "…" menu, moved into the fullscreen view's top right (left of 閉じる) while it
// is open and put back when it closes, so every switch in it works as it does by the panel. What
// works in place stays (ふりがな, カタカナ読み, ローマ字, 和訳, 歌詞を読み込み直す, 診断情報); what opens a
// pane or a window outside the view (the 歌詞の検索・編集 group, タイミング調整, 設定) closes the view
// first and then opens it by the panel. 全画面で表示 and A・A・A (the view has its own A−/A+) are
// hidden there (style.css).
function adoptPracticeMoreMenu(box, corner, close) {
  const more =
    typeof lyricsToolsEl !== 'undefined' && lyricsToolsEl ? lyricsToolsEl.querySelector?.('#ytmls-more') : null;
  if (!more || !corner?.insertBefore) return;
  more.open = false;
  box.moreHome = {parent: more.parentNode, next: more.nextSibling};
  box.moreMenu = more;
  corner.insertBefore(more, close);
  more.addEventListener('click', practiceMenuLeave, true);
  more.addEventListener('toggle', fitPracticeMoreMenu);
}
function returnPracticeMoreMenu(box) {
  const more = box?.moreMenu;
  const home = box?.moreHome;
  if (!more || !home) return;
  box.moreMenu = null;
  box.moreHome = null;
  more.open = false;
  delete more.dataset.closing;
  more.removeEventListener('click', practiceMenuLeave, true);
  more.removeEventListener('toggle', fitPracticeMoreMenu);
  more.querySelector('.ytmls-more-menu')?.style.removeProperty('max-height');
  // Back where it was, also while the panel is off the page (opened from 次のコンテンツ: the panel
  // waits off the page then, and the menu was left in the closed view and lost).
  const parent = home.parent || (typeof lyricsToolsEl !== 'undefined' ? lyricsToolsEl : null);
  if (parent) parent.insertBefore(more, home.next?.parentNode === parent ? home.next : null);
}
// As tall as the screen leaves below the button (the panel it is measured by otherwise is not drawn).
function fitPracticeMoreMenu(event) {
  const more = event.currentTarget;
  const menu = more?.querySelector('.ytmls-more-menu');
  if (!more?.open || !menu) return;
  menu.style.maxHeight = Math.max(160, Math.floor(innerHeight - more.getBoundingClientRect().bottom - 24)) + 'px';
  if (typeof packMoreMenu === 'function') packMoreMenu(menu);
}
function practiceMenuLeave(event) {
  const button = event.target?.closest?.('button');
  if (!button || button.disabled) return;
  const timing = typeof trackTimingButtonEl !== 'undefined' ? trackTimingButtonEl : null;
  if (!button.closest('#ytmls-lyrics-menu') && button.id !== 'ytmls-open-settings' && button !== timing) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closePracticeFullscreen(false);
  // Once the page is drawn again, the same button by the panel (its pane opens there). Opened from
  // 次のコンテンツ, the panel is off the page: the lyrics tab is opened first, and the button pressed
  // once the panel is in place (up to about 3 seconds).
  const panelShown = () => typeof panelEl !== 'undefined' && panelEl?.isConnected;
  if (!panelShown() && typeof clickLyricsTab === 'function' && typeof findLyricsTabButton === 'function') {
    clickLyricsTab(findLyricsTabButton());
  }
  let tries = 0;
  const press = () => {
    if (panelShown() || tries++ > 20) {
      if (button.isConnected && panelShown()) button.click();
      return;
    }
    setTimeout(press, 150);
  };
  requestAnimationFrame(() => requestAnimationFrame(press));
}

// ---------- ジャケットを押すと全画面の歌詞 ----------
// On the Now Playing page, pressing the large cover (song mode, not the video) opens the fullscreen
// lyrics, growing out of the cover as from the menu. Judged by where it was pressed (inside the
// cover's box), so a layer YouTube Music may lay over the cover does not stop it. The pointer shows
// a magnifier there (apple-shell.css, data-ytmls-cover-lyrics).
function practiceCoverAt(event) {
  const art = document.querySelector('ytmusic-player-page ytmusic-player:not([video-mode]) #song-image');
  if (!art || !event.target?.closest?.('ytmusic-player-page ytmusic-player')) return null;
  const r = art.getBoundingClientRect();
  return r.width > 40 &&
    event.clientX >= r.left &&
    event.clientX <= r.right &&
    event.clientY >= r.top &&
    event.clientY <= r.bottom
    ? art
    : null;
}
// On the window, ahead of everything on the document: Music Glass (music-glass.js) stops clicks on the
// cover there so YouTube Music does not act on them, and which of the two came first depended on the
// order the scripts loaded in.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener(
    'click',
    event => {
      if (event.button !== 0 || !STATE.enabled || practiceFullscreen || event.defaultPrevented) return;
      const layout = document.querySelector('ytmusic-app-layout');
      if (layout && (!layout.hasAttribute('player-page-open') || layout.hasAttribute('player-fullscreened'))) return;
      if (!practiceCoverAt(event)) return;
      event.preventDefault();
      event.stopPropagation();
      openPracticeFullscreen();
    },
    true
  );
}
function practiceTick() {
  const coverLyrics = String(Boolean(STATE.enabled));
  const rootData = document.documentElement?.dataset;
  if (rootData && rootData.ytmlsCoverLyrics !== coverLyrics) rootData.ytmlsCoverLyrics = coverLyrics;
  reportPracticeLoadError();
  applyPracticePrefs();
  ensurePracticeControls();
  if (typeof ensureEnhancementControls === 'function') ensureEnhancementControls();
  refreshPracticeFullscreen();
}
// ---------- 歌詞の行の時刻 ----------
// With the mouse resting on a lyric line (the panel or fullscreen), the time it jumps to shows small
// and faint at its top left (style.css: shown after a moment, so moving across the lines stays
// quiet). Worked out when the pointer arrives, with the timing adjustment, as a click would seek.
function lyricLineTimeLabel(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
// Furigana reaches up into the line's top padding, where the time sits (all the way in fullscreen, and
// how far depends on the font): the time goes just above the furigana as it is drawn. The top of its
// letters is taken from the middle of its box, which some fonts make much taller than the letters.
const LINE_TIME_HEIGHT = 12;
function placeLineTime(row) {
  let top = Infinity;
  const box = row.getBoundingClientRect();
  const scale = box.height / row.offsetHeight || 1;
  for (const rt of row.querySelectorAll('rt')) {
    const r = rt.getBoundingClientRect();
    if (!r.height) continue;
    const letters = parseFloat(getComputedStyle(rt).fontSize) || 0;
    top = Math.min(top, ((r.top + r.bottom) / 2 - box.top) / scale - letters / 2);
  }
  const above = Math.floor(top) - LINE_TIME_HEIGHT - 2;
  if (Number.isFinite(above) && above < parseFloat(getComputedStyle(row).paddingTop) - LINE_TIME_HEIGHT) {
    row.style.setProperty('--ytmls-time-top', above + 'px');
  } else row.style.removeProperty('--ytmls-time-top');
}
document.addEventListener?.(
  'pointerover',
  event => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const row = event.target?.closest?.('#ytmls-panel .ytmls-line, #ytmls-fullscreen .ytmls-full-line');
    if (!row || row.contains(event.relatedTarget)) return;
    const full = row.classList.contains('ytmls-full-line');
    const index = full
      ? Array.prototype.indexOf.call(row.parentElement?.children || [], row)
      : Number(row.dataset.index);
    // Fullscreen: only while its lines are this song's (just after a song change the last song's can
    // still be on screen, and a click on them does not seek).
    const current =
      !full ||
      (row.parentElement?.classList.contains('ytmls-full-list') &&
        typeof practiceFullscreen !== 'undefined' &&
        practiceFullscreen?.renderedLines === STATE.lines &&
        practiceCurrent(STATE.displayedVideoId));
    const line = STATE.enabled && STATE.hasSync && current ? STATE.lines[index] : null;
    let label = '';
    if (line && Number.isFinite(Number(line.time))) {
      let time = Number(line.time);
      try {
        const duration = getAuthoritativeDuration(getVideoElement());
        time = playbackTimeForLyricsTime(time, duration);
        if (Number.isFinite(duration) && duration > 0) time = Math.min(time, duration);
      } catch (_) {}
      if (Number.isFinite(time)) label = lyricLineTimeLabel(time);
    }
    if (label) {
      placeLineTime(row);
      if (row.dataset.time !== label) row.dataset.time = label;
    } else if (row.dataset.time) {
      delete row.dataset.time;
    }
  },
  true
);
