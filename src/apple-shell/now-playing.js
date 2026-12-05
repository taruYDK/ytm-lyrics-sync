  // ---------- now playing ----------
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const s = Math.floor(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateProgress() {
    const media = video;
    if (!ui.progressFill || !media) return;
    const {time, duration} = playbackPosition();
    const ratio = Number.isFinite(duration) && duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
    // Written only when it changes: this runs every frame while a song plays, and setting even the
    // same text replaces the text and makes the browser lay the page out again on every frame
    // (a big YouTube Music page made that the main cost of playing).
    const transform = `scaleX(${ratio.toFixed(4)})`;
    if (!seeking && ui.progressFill.style.transform !== transform) ui.progressFill.style.transform = transform;
    const elapsed = formatTime(time);
    if (ui.elapsed.textContent !== elapsed) ui.elapsed.textContent = elapsed;
    const remaining = Number.isFinite(duration) && duration > 0 ? `-${formatTime(duration - time)}` : '';
    if (ui.remaining.textContent !== remaining) ui.remaining.textContent = remaining;
    // For screen readers: whole seconds, so the attributes change once a second, not every frame.
    const now = String(Math.floor(Number.isFinite(time) ? time : 0)), max = String(Math.floor(Number.isFinite(duration) ? duration : 0));
    if (ui.progress.getAttribute('aria-valuenow') !== now) { ui.progress.setAttribute('aria-valuenow', now); ui.progress.setAttribute('aria-valuetext', remaining ? `${elapsed}（残り${remaining.slice(1)}）` : elapsed); }
    if (ui.progress.getAttribute('aria-valuemax') !== max) ui.progress.setAttribute('aria-valuemax', max);
  }

  function progressLoop(...args) {
   const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
   try { return progressLoopMeasured(...args); } finally { if (started) globalThis.ytmlsPerfAdd?.('toolbar progress frames', performance.now() - started); }
  }
  function progressLoopMeasured() {
    progressFrame = 0;
    updateProgress();
    // Five times a second is enough: the bar moves about a pixel a second and the times change once a
    // second. Every frame (60 times a second) was work that happened only while a song played.
    if (video && !video.paused && !document.hidden && root.classList.contains('ytmls-am')) {
      progressFrame = setTimeout(() => requestAnimationFrame(progressLoop), 200);
    }
  }
  function startProgress() {
    if (!progressFrame) progressFrame = requestAnimationFrame(progressLoop);
  }

  function updatePlayState() {
    if (!ui.play) return;
    const playing = Boolean(video && !video.paused);
    // Paused: the Now Playing page's artwork steps back a little (apple-shell.css), like Apple Music.
    root.classList.toggle('ytmls-am-paused', Boolean(video) && !playing);
    // Only when it changes: refresh() calls this every 700ms, and replacing the icon each time
    // rebuilt the SVG and made the browser recheck styles and layout of the toolbar.
    if (ui.play.dataset.playing !== String(playing)) {
      ui.play.dataset.playing = String(playing);
      ui.play.innerHTML = playing ? ICONS.pause : ICONS.play;
      ui.play.setAttribute('aria-label', playing ? '一時停止' : '再生');
      ui.play.setAttribute('aria-label', playing ? '一時停止' : '再生');
    }
    if (playing) startProgress(); else updateProgress();
  }

  function bindVideo() {
    const media = currentVideo();
    if (media === video) return;
    if (video) for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) video.removeEventListener(type, onMediaEvent);
    video = media;
    if (video) for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) video.addEventListener(type, onMediaEvent);
    if (video && !video.ytmlsSeekWatch) { video.ytmlsSeekWatch = true; video.addEventListener('seeked', () => { songChange.at = 0; }); }
    updatePlayState();
  }
  function onMediaEvent(event) {
    if (event.type === 'play' || event.type === 'pause') updatePlayState();
    else updateProgress();
  }

  // A small "now playing" banner when the song changes (not on the first song after the page opens).
  let toastTimer = 0;
  function showToast(title, subtitle, art, label = '再生中') {
    if (!shell || document.hidden) return;
    let toast = ui.toast;
    if (!toast) {
      toast = ui.toast = document.createElement('div');
      toast.className = 'ytmls-am-toast';
      toast.setAttribute('role', 'status');
      toast.innerHTML = '<img alt=""><span class="ytmls-am-toast-text"><span class="ytmls-am-toast-label">再生中</span><span class="ytmls-am-toast-title"></span><span class="ytmls-am-toast-sub"></span></span>';
      shell.append(toast);
    }
    const img = toast.querySelector('img');
    if (art) img.setAttribute('src', art); else img.removeAttribute('src');
    img.hidden = !art;
    toast.querySelector('.ytmls-am-toast-label').textContent = label;
    toast.querySelector('.ytmls-am-toast-title').textContent = title;
    toast.querySelector('.ytmls-am-toast-sub').textContent = subtitle;
    toast.classList.remove('is-shown');
    void toast.offsetWidth;
    toast.classList.add('is-shown');
    // While it shows, YouTube Music's own notifications go below it (apple-shell.css).
    root.classList.add('ytmls-am-own-toast');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.classList.remove('is-shown'); root.classList.remove('ytmls-am-own-toast'); }, 3600);
  }

  // Long titles and artist lines glide sideways under the pointer, like the Mac's now-playing
  // display (the full text, then back), instead of staying cut off with "…".
  let scrollTextGeneration = 0;
  addEventListener('resize', () => { scrollTextGeneration += 1; });
  function setScrollingText(holder, text) {
    let inner = holder.firstElementChild;
    if (!inner) { inner = document.createElement('span'); inner.className = 'ytmls-am-scroll'; holder.replaceChildren(inner); }
    // Measured again only when the text or the window changes (reading the width every refresh made
    // the browser lay the page out each time).
    if (inner.textContent === text && holder.dataset.measuredFor === String(scrollTextGeneration)) return;
    if (inner.textContent !== text) inner.textContent = text;
    holder.dataset.measuredFor = String(scrollTextGeneration);
    requestAnimationFrame(() => {
      const over = inner.scrollWidth - holder.clientWidth;
      holder.classList.toggle('is-long', over > 2);
      holder.style.setProperty('--ytmls-am-scroll', `${-Math.ceil(Math.max(0, over))}px`);
      holder.style.setProperty('--ytmls-am-scroll-time', `${Math.min(14, Math.max(4, over / 28 + 3)).toFixed(1)}s`);
    });
  }
  function updateNowPlaying() {
    if (!ui.lcd) return;
    const bar = playerBar();
    const title = bar?.querySelector('.title')?.textContent.trim() || '';
    const byline = (bar?.querySelector('.byline')?.textContent || '').split(/[•·]/).map(part => part.trim()).filter(Boolean);
    const subtitle = byline.slice(0, 2).join(' — ');
    const img = bar?.querySelector('img.image, .thumbnail-image-wrapper img, img');
    const art = img?.currentSrc || img?.src || '';
    ui.lcd.classList.toggle('is-empty', !title);
    const liked = isLiked();
    ui.star.hidden = !likeButton();
    ui.star.classList.toggle('is-on', liked);
    if (ui.star.dataset.on !== String(liked)) {
      ui.star.dataset.on = String(liked);
      ui.star.innerHTML = liked ? ICONS.starFilled : ICONS.star;
      ui.star.setAttribute('aria-pressed', String(liked));
    }
    syncVolumeControls();
    setScrollingText(ui.title, title);
    setScrollingText(ui.subtitle, subtitle);
    if (art && ui.art.getAttribute('src') !== art) ui.art.setAttribute('src', art);
    ui.art.hidden = !art || !title;
    for (const [name, selector] of [['shuffle', '.shuffle'], ['repeat', '.repeat']]) {
      const native = barButton(selector);
      // Shuffle is the extension's own: shown even without YouTube Music's button.
      ui[name].hidden = name === 'shuffle' ? false : !native;
    }
    syncShuffleRepeat();
    const avatar = q('ytmusic-nav-bar ytmusic-settings-button img');
    const avatarSrc = avatar?.currentSrc || avatar?.src || '';
    if (avatarSrc && /^https:/.test(avatarSrc)) {
      let img = ui.account.querySelector('img');
      if (!img) { img = document.createElement('img'); img.alt = ''; ui.account.replaceChildren(img); }
      if (img.getAttribute('src') !== avatarSrc) img.setAttribute('src', avatarSrc);
    } else if (!ui.account.firstElementChild) ui.account.innerHTML = ICONS.account;
    ui.account.hidden = !q('ytmusic-nav-bar ytmusic-settings-button');
  }

  function seekFromPointer(event) {
    const rect = ui.progress.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    ui.progressFill.style.transform = `scaleX(${ratio})`;
    return ratio;
  }
  // The time at the pointer, under the LCD: while the pointer is over the progress bar or drags it.
  function progressTip(event, hideAfter = 0) {
    const {duration} = playbackPosition();
    if (!Number.isFinite(duration) || duration <= 0) { hideTip(); return; }
    const rect = ui.progress.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const lcd = ui.lcd.getBoundingClientRect();
    // Beside the pointer: under it, the arrow covered the words.
    showTip(timeWithLyrics(ratio * duration), event.clientX, lcd.bottom + 6, hideAfter, ui.progress, true);
  }
  // 「1:52　君の声が聞こえる気がした」: the time and the line sung then (content.js, lyrics-at.js).
  function timeWithLyrics(seconds) {
    const line = globalThis.ytmlsLyricsAt?.lineAt(seconds) || '';
    return line ? `${formatTime(seconds)}　${line}` : formatTime(seconds);
  }
  function bindProgress() {
    ui.progress.addEventListener('pointerleave', () => { if (!seeking) hideTip(); });
    ui.progress.addEventListener('pointerdown', event => {
      const {duration} = playbackPosition();
      if (!Number.isFinite(duration) || duration <= 0) return;
      seeking = true;
      ui.progress.setPointerCapture?.(event.pointerId);
      ui.progress.classList.add('is-seeking');
      seekFromPointer(event);
      progressTip(event);
      event.preventDefault();
    });
    ui.progress.addEventListener('pointermove', event => {
      if (seeking) seekFromPointer(event);
      if (event.pointerType !== 'touch' || seeking) progressTip(event);
    });
    const finish = event => {
      if (!seeking) return;
      seeking = false;
      ui.progress.classList.remove('is-seeking');
      const ratio = seekFromPointer(event);
      const {duration} = playbackPosition();
      if (Number.isFinite(duration) && duration > 0) seekPlayback(ratio * duration);
      updateProgress();
      if (event.type === 'pointercancel' || event.pointerType === 'touch' || !ui.progress.matches(':hover')) progressTip(event, 600);
    };
    ui.progress.addEventListener('pointerup', finish);
    // Cancelled (the browser took the pointer over): the scrub is dropped, no seek.
    ui.progress.addEventListener('pointercancel', event => {
      if (!seeking) return;
      seeking = false;
      ui.progress.classList.remove('is-seeking');
      updateProgress();
      progressTip(event, 600);
    });
  }

  // Open the Now Playing page and, if asked, one of its tabs (lyrics / up next).
  function playerPageOpen() {
    return Boolean(layoutEl()?.hasAttribute('player-page-open'));
  }
  // Close the Now Playing page (YouTube Music's own ⌄ button sits in its hidden player bar).
  function closePlayerPage() {
    if (!playerPageOpen()) return false;
    // The pages behind are not drawn while it is open (content-visibility, apple-shell.css). Bring
    // them back first, while the page still covers them, and close two frames later: drawing a big
    // home page in the first frame of the closing motion made it stutter.
    markPageMoving();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (playerPageOpen()) press(barButton('.toggle-player-page-button')) || playerBar()?.click();
    }));
    return true;
  }
  // Opening and closing in other ways (YouTube Music's own buttons, Esc): mark the motion at once,
  // not at the next refresh, so the moving background rests for all of it.
  let pageObserved = null;
  function observePageOpen() {
    const layout = layoutEl();
    if (!layout || layout === pageObserved) return;
    pageObserved = layout;
    new MutationObserver(() => markPageMoving()).observe(layout, {attributes: true, attributeFilter: ['player-page-open']});
  }
  // The now-playing display opens the Now Playing page, and closes it again, like the Mac.
  function togglePlayerPage() {
    if (!closePlayerPage()) openPlayerPage();
  }
  function openPlayerPage(tab) {
    const layout = layoutEl();
    const open = layout?.hasAttribute('player-page-open');
    // As on closing: the "moving" styles (no blur while it moves) first, the press two frames later,
    // so their work is not done in the first frame of the motion.
    if (!open) {
      markPageMoving();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!layoutEl()?.hasAttribute('player-page-open')) press(barButton('.toggle-player-page-button')) || playerBar()?.click();
      }));
    }
    if (!tab) return;
    let tries = 0;
    const pick = () => {
      // Closed again by the person while waiting for the tabs: nothing more.
      // (While it is still opening, the press that opens it may not have landed yet.)
      if (tries > 0 && !playerPageOpen() && !(open === false && root.classList.contains('ytmls-am-page-moving'))) return;
      const tabs = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-tab')];
      const target = tab === 'lyrics'
        ? tabs.find(el => /歌詞|lyrics/i.test(el.textContent))
        : tabs[0];
      if (target) {
        if (target.getAttribute('aria-selected') === 'true' && open && tab === lastTab) {
          press(barButton('.toggle-player-page-button')) || playerBar()?.click();
        } else target.click();
        lastTab = tab;
        return;
      }
      if (++tries < 20) setTimeout(pick, 100);
    };
    pick();
  }
  let lastTab = '';

