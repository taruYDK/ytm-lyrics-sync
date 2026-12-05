  // ---------- building ----------
  function button(name, label, icon, onClick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `ytmls-am-btn ytmls-am-${name}`;
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-label', label);
    el.innerHTML = ICONS[icon] || '';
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
    searchBox.addEventListener('submit', event => { event.preventDefault(); runSearch(input.value); input.blur(); });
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
      // The extension's shuffle on / off (the same as the fullscreen lyrics'): the songs after the
      // one playing come at random. (YouTube Music's own button did not make the next song random.)
      button('shuffle', 'シャッフル', 'shuffle', transport.shuffle),
      button('prev', '前へ', 'prev', transport.prev),
      button('play', '再生', 'play', transport.play),
      button('next', '次へ', 'next', transport.next),
      button('repeat', 'リピート', 'repeat', transport.repeat),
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
    info.append(ui.title, ui.subtitle);
    info.addEventListener('click', togglePlayerPage);
    ui.art.addEventListener('click', togglePlayerPage);
    ui.progress = document.createElement('div');
    ui.progress.className = 'ytmls-am-progress';
    ui.progress.setAttribute('aria-label', '再生位置');
    // A slider for the keyboard too: ← / → move 5 seconds, Home / End to the start / end.
    ui.progress.setAttribute('role', 'slider');
    ui.progress.tabIndex = 0;
    ui.progress.setAttribute('aria-valuemin', '0');
    ui.progress.addEventListener('keydown', event => {
      const {time, duration} = playbackPosition();
      if (!Number.isFinite(duration) || duration <= 0 || event.altKey || event.ctrlKey || event.metaKey) return;
      const step = {ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5}[event.key];
      let target = null;
      if (step) target = (Number.isFinite(time) ? time : 0) + step;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = duration - 1;
      if (target == null) return;
      event.preventDefault();
      seekPlayback(Math.min(Math.max(0, target), Math.max(0, duration - 0.5)));
    });
    ui.progress.innerHTML = '<span class="ytmls-am-progress-track"><span class="ytmls-am-progress-fill"></span></span>';
    ui.progressFill = ui.progress.querySelector('.ytmls-am-progress-fill');
    ui.elapsed = document.createElement('span');
    ui.elapsed.className = 'ytmls-am-time ytmls-am-elapsed';
    ui.remaining = document.createElement('span');
    ui.remaining.className = 'ytmls-am-time ytmls-am-remaining';
    const star = button('star', 'お気に入り（高評価）', 'star', () => { toggleLike(); setTimeout(updateNowPlaying, 250); setTimeout(updateNowPlaying, 900); });
    lcd.append(ui.art, placeholder, info, star, ui.elapsed, ui.remaining, ui.progress);
    bindProgress();

    const right = document.createElement('div');
    right.className = 'ytmls-am-cluster ytmls-am-right';
    const views = document.createElement('div');
    views.className = 'ytmls-am-capsule';
    views.append(
      button('lyrics', '歌詞', 'lyrics', toggleLyricsView),
      button('queue', '次に再生', 'queue', toggleQueueView),
      button('miniplayer', 'ミニプレーヤー', 'miniplayer', toggleMiniPlayer),
    );
    ui.volume = createVolumeControl('ytmls-am-capsule');
    right.append(ui.volume, views, button('account', 'アカウント', 'account', () => {
      const native = q('ytmusic-nav-bar ytmusic-settings-button');
      press(native?.querySelector('button, tp-yt-paper-icon-button, #button, img') || native);
    }));

    toolbar.append(left, lcd, right);
    const scrim = document.createElement('div');
    scrim.className = 'ytmls-am-scrim';
    scrim.addEventListener('click', closeDrawer);
    shell.append(scrim, sidebar, toolbar);
    document.body.append(shell);
    // Added once, not on every build (a rebuilt shell stacked another copy each time).
    if (!escapeListenerAdded) { escapeListenerAdded = true; document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      closeDrawer();
      // Esc leaves the Now Playing page, unless something on top of it takes Esc first (menus,
      // panes, text fields, the lyrics tools…).
      if (event.defaultPrevented || !root.classList.contains('ytmls-am') || !playerPageOpen()) return;
      if (editableTarget(event)) return;
      if (document.querySelector('tp-yt-iron-dropdown:not([aria-hidden="true"]):not([style*="display: none"]) ytmusic-menu-popup-renderer, #ytmls-more[open], #ytmls-tools-pane:not([hidden]), #ytmls-track-offset-popover:not([hidden]), #ytmls-fullscreen, tp-yt-paper-dialog[opened]')) return;
      closePlayerPage();
    }); }
    addShortcutHints();
  }

