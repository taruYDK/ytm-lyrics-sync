// ---------- Mac-style shortcuts (Ctrl on Windows, ⌘ on Mac) ----------
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const MOD = isMac ? '⌘' : 'Ctrl+';
const SHORTCUTS = [
  {
    name: 'next',
    label: '次へ',
    keys: `${MOD}→`,
    match: e => !e.shiftKey && e.key === 'ArrowRight',
    run: () => transport.next(),
    text: false
  },
  {
    name: 'prev',
    label: '前へ',
    keys: `${MOD}←`,
    match: e => !e.shiftKey && e.key === 'ArrowLeft',
    run: () => transport.prev(),
    text: false
  },
  {
    name: 'volumeUp',
    label: '音量を上げる',
    keys: `${MOD}↑`,
    match: e => !e.shiftKey && e.key === 'ArrowUp',
    run: () => setVolume(getVolume().volume + 10),
    text: false
  },
  {
    name: 'volumeDown',
    label: '音量を下げる',
    keys: `${MOD}↓`,
    match: e => !e.shiftKey && e.key === 'ArrowDown',
    run: () => setVolume(getVolume().volume - 10),
    text: false
  },
  {
    name: 'search',
    label: '検索',
    keys: `${MOD}F`,
    match: e => !e.shiftKey && e.code === 'KeyF',
    run: focusSearch,
    text: true
  }
];
function editableTarget(event) {
  return event
    .composedPath()
    .some(
      el =>
        el instanceof Element &&
        (el.isContentEditable ||
          el.matches('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])'))
    );
}
function focusSearch() {
  const input = ui.searchBox?.querySelector('input');
  if (!input) return;
  if (root.classList.contains('ytmls-am-no-side')) root.classList.add('ytmls-am-drawer-open');
  else if (root.classList.contains('ytmls-am-compact')) ui.searchBox.classList.add('is-open');
  input.focus();
  input.select();
}
document.addEventListener(
  'keydown',
  event => {
    if (!root.classList.contains('ytmls-am') || event.altKey || event.isComposing) return;
    if (!(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return;
    const shortcut = SHORTCUTS.find(item => item.match(event));
    if (!shortcut) return;
    // Arrow keys with Ctrl move by word in a text field: leave those to the field.
    if (!shortcut.text && editableTarget(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat || shortcut.name.startsWith('volume')) shortcut.run();
  },
  true
);
function addShortcutHints() {
  for (const shortcut of SHORTCUTS) {
    const el = ui[shortcut.name];
    if (!el) continue;
    const label = `${shortcut.label}（${shortcut.keys}）`;
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-keyshortcuts', shortcut.keys.replace('⌘', 'Meta+').replace('⇧', 'Shift+'));
  }
  const input = ui.searchBox?.querySelector('input');
  if (input) input.placeholder = `検索（${MOD}F）`;
}

// ---------- building ----------
function button(name, label, icon, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `ytmls-am-btn ytmls-am-${name}`;
  el.setAttribute('aria-label', label);
  el.innerHTML = ICONS[icon];
  el.addEventListener('click', onClick);
  ui[name] = el;
  return el;
}

function build() {
  if (shell) return;
  shell = document.createElement('div');
  shell.id = 'ytmls-am';

  // Sidebar
  const sidebar = document.createElement('nav');
  sidebar.className = 'ytmls-am-sidebar';
  sidebar.setAttribute('aria-label', 'メニュー');
  const searchBox = document.createElement('form');
  searchBox.className = 'ytmls-am-search';
  searchBox.setAttribute('role', 'search');
  searchBox.innerHTML = `<span class="ytmls-am-search-icon">${ICONS.search}</span>`;
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = '検索';
  input.setAttribute('aria-label', '曲、アルバム、アーティストを検索');
  searchBox.append(input);
  searchBox.addEventListener('submit', event => {
    event.preventDefault();
    runSearch(input.value);
    input.blur();
  });
  const searchToggle = document.createElement('button');
  searchToggle.type = 'button';
  searchToggle.className = 'ytmls-am-search-toggle ytmls-am-item';
  searchToggle.setAttribute('aria-label', '検索');
  searchToggle.innerHTML = `<span class="ytmls-am-item-icon">${ICONS.search}</span>`;
  searchToggle.addEventListener('click', () => {
    searchBox.classList.toggle('is-open');
    if (searchBox.classList.contains('is-open')) input.focus();
  });
  ui.searchBox = searchBox;
  ui.nav = document.createElement('div');
  ui.nav.className = 'ytmls-am-nav';
  // Wide / icon-only sidebar: YouTube Music's own ≡ button (hidden with its top bar) switches its
  // side menu between the two, and the sidebar follows the space it takes.
  const sideHead = document.createElement('div');
  sideHead.className = 'ytmls-am-side-head';
  const sideToggle = document.createElement('button');
  sideToggle.type = 'button';
  sideToggle.className = 'ytmls-am-btn ytmls-am-side-toggle';
  sideToggle.innerHTML = ICONS.sidebar;
  sideToggle.addEventListener('click', () => {
    press(guideButton());
    followLayout(900);
  });
  ui.sideToggle = sideToggle;
  sideHead.append(sideToggle);
  sidebar.append(sideHead, searchBox, searchToggle, ui.nav);
  // Shown when the pointer reaches the window's left edge, hidden once it has moved well to the
  // right of the sidebar (sidePeekPointer). Position-based, not enter / leave: those fired again
  // and again while the sidebar slid in under a still pointer, and it flickered.
  // Toolbar
  const toolbar = document.createElement('div');
  toolbar.className = 'ytmls-am-toolbar';
  const left = document.createElement('div');
  left.className = 'ytmls-am-cluster ytmls-am-left';
  const menu = button('menu', 'メニュー', 'menu', () => root.classList.toggle('ytmls-am-drawer-open'));
  const controls = document.createElement('div');
  controls.className = 'ytmls-am-capsule ytmls-am-controls';
  controls.append(
    button('shuffle', 'シャッフル', 'shuffle', transport.shuffle),
    button('prev', '前へ', 'prev', () => {
      swapIcon(ui.prev, ICONS.prev, 'prev');
      transport.prev();
    }),
    button('play', '再生', 'play', transport.play),
    bindNextPeek(
      button('next', '次へ', 'next', () => {
        swapIcon(ui.next, ICONS.next, 'next');
        transport.next();
      })
    ),
    button('repeat', 'リピート', 'repeat', transport.repeat)
  );
  // The sidebar stays out of the way (like the Mac's full screen player); the pointer at the
  // window's left edge brings it over the page.
  left.append(menu, controls);

  const lcd = document.createElement('div');
  lcd.className = 'ytmls-am-lcd is-empty';
  ui.lcd = lcd;
  ui.art = document.createElement('img');
  ui.art.className = 'ytmls-am-art';
  ui.art.alt = '';
  ui.art.hidden = true;
  const placeholder = document.createElement('span');
  placeholder.className = 'ytmls-am-placeholder';
  placeholder.innerHTML = ICONS.note;
  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'ytmls-am-info';
  // No hover tooltip (it covered the display while reading the title); screen readers still get the name.
  info.setAttribute('aria-label', '再生中の画面を開く・閉じる（Esc でも閉じる）');
  ui.title = document.createElement('span');
  ui.title.className = 'ytmls-am-title';
  ui.subtitle = document.createElement('span');
  ui.subtitle.className = 'ytmls-am-subtitle';
  // The lyric being sung, in place of the artist line while the Now Playing page is closed
  // (updateLcdLyric). Under the pointer the artist line comes back.
  ui.lyric = document.createElement('span');
  ui.lyric.className = 'ytmls-am-lyric';
  ui.lyric.setAttribute('aria-hidden', 'true');
  info.append(ui.title, ui.subtitle, ui.lyric);
  info.addEventListener('click', togglePlayerPage);
  for (const el of [info, ui.art]) {
    el.addEventListener('pointerenter', () => {
      if (playerPageOpen()) readyBehind();
    });
  }
  ui.art.addEventListener('click', togglePlayerPage);
  ui.progress = document.createElement('div');
  ui.progress.className = 'ytmls-am-progress';
  ui.progress.setAttribute('aria-label', '再生位置');
  ui.progress.innerHTML =
    '<span class="ytmls-am-progress-track"><span class="ytmls-am-progress-fill"></span></span><span class="ytmls-am-progress-knob"></span>';
  ui.progressFill = ui.progress.querySelector('.ytmls-am-progress-fill');
  ui.elapsed = document.createElement('span');
  ui.elapsed.className = 'ytmls-am-time ytmls-am-elapsed';
  ui.remaining = document.createElement('span');
  ui.remaining.className = 'ytmls-am-time ytmls-am-remaining';
  const star = button('star', 'お気に入り（高評価）', 'star', () => {
    ui.star.dataset.pressedAt = String(Date.now());
    toggleLike();
    setTimeout(updateNowPlaying, 250);
    setTimeout(updateNowPlaying, 900);
  });
  star.addEventListener('animationend', () => star.classList.remove('is-pop'));
  lcd.append(ui.art, placeholder, info, star, ui.elapsed, ui.remaining, ui.progress);
  bindProgress();

  const right = document.createElement('div');
  right.className = 'ytmls-am-cluster ytmls-am-right';
  ui.volume = createVolumeControl('ytmls-am-capsule');
  right.append(
    ui.volume,
    button('account', 'アカウント', 'account', () => {
      placeAccountMenu();
      requestAnimationFrame(() => requestAnimationFrame(() => watchMenuClosing('ytmusic-multi-page-menu-renderer')));
      const native = q('ytmusic-nav-bar ytmusic-settings-button');
      press(native?.querySelector('button, tp-yt-paper-icon-button, #button, img') || native);
    })
  );

  toolbar.append(left, lcd, right);
  const scrim = document.createElement('div');
  scrim.className = 'ytmls-am-scrim';
  scrim.addEventListener('click', closeDrawer);
  shell.append(scrim, sidebar, toolbar);
  document.body.append(shell);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeDrawer();
    // Esc leaves the Now Playing page, unless something on top of it takes Esc first (menus,
    // panes, text fields, the lyrics tools…).
    if (event.defaultPrevented || !root.classList.contains('ytmls-am') || !playerPageOpen()) return;
    if (editableTarget(event)) return;
    if (
      document.querySelector(
        'tp-yt-iron-dropdown:not([aria-hidden="true"]):not([style*="display: none"]) ytmusic-menu-popup-renderer, #ytmls-more[open], #ytmls-tools-pane:not([hidden]), #ytmls-track-offset-popover:not([hidden]), #ytmls-fullscreen, tp-yt-paper-dialog[opened]'
      )
    ) {
      return;
    }
    closePlayerPage();
  });
  addShortcutHints();
}

// ---------- keeping it in place ----------
function active() {
  return (
    settingsLoaded &&
    wanted &&
    extensionEnabled &&
    !document.fullscreenElement &&
    !layoutEl()?.hasAttribute('player-fullscreened')
  );
}

let lastSide = 0;
let sideGoneSince = 0;
// Follow the side menu every frame for a short while (after the sidebar switch).
function followLayout(ms) {
  const until = performance.now() + ms;
  const step = () => {
    invalidateMeasure();
    refresh();
    if (performance.now() < until) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
