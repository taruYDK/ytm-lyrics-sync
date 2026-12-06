  // ---------- "Up Next" panel on the right (the Mac's queue sidebar) ----------
  // Reads YouTube Music's own queue (the 次のコンテンツ tab's items, there even while the Now Playing
  // page is closed) and plays an item by pressing it.
  let queuePanel = null;
  let queueSignature = '';
  function queueItems() {
    // The same list, in the same order, as the bridge's queue-info.
    return [...document.querySelectorAll('ytmusic-player-queue-item')];
  }
  // Pictures from the bridge (index → {videoId, thumb}); asked for again when the list changes.
  let queueThumbs = [];
  let queueThumbsFor = '';
  bridge?.listen?.(message => {
    if (message?.type !== 'queue-info' || !Array.isArray(message.payload)) return;
    queueThumbs = message.payload;
    queueSignature = '';
    renderQueuePanel();
  });
  function queueThumbAt(index) {
    const info = queueThumbs[index];
    if (!info) return '';
    if (/^https:\/\//.test(info.thumb)) return info.thumb;
    return /^[\w-]{6,20}$/.test(info.videoId) ? `https://i.ytimg.com/vi/${info.videoId}/default.jpg` : '';
  }
  function queueItemInfo(item, index) {
    const text = selector => item.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || '';
    const img = item.querySelector('img');
    const state = item.getAttribute('play-button-state') || '';
    return {
      title: text('.song-title') || text('.title'),
      byline: text('.byline'),
      duration: text('.duration'),
      art: [img?.currentSrc, img?.src].find(src => /^https:\/\//.test(src || '')) || queueThumbAt(index),
      selected: item.hasAttribute('selected'),
      playingState: state === 'playing' || state === 'paused',
      current: false,
    };
  }
  // A queue row plays on its own "tap" (YouTube Music's Polymer rows answer to that, not to a plain
  // click from a script): sent at once. Only if the song has not changed 1.2 s later, a click.
  // (It was the other way round: the click did nothing, and the song changed only with the tap 1.5 s
  // later, so a first press of 次へ seemed to do nothing.)
  function playQueueItem(item) {
    const before = trackState();
    const index = queueItems().indexOf(item);
    // Through the page: YouTube Music's own "play this row" (player-bridge.js, play-queue-item).
    if (bridge && index >= 0) bridge.send({type: 'play-queue-item', payload: {index}});
    else try { item.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {}
    // Not changed 1.5 s later: the row's own parts are pressed (its tap on the inner parts, then a click).
    setTimeout(() => {
      if (trackState() !== before) return;
      for (const part of [item.querySelector('.song-info'), item.querySelector('ytmusic-play-button-renderer'), item]) {
        if (!part) continue;
        try { part.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {}
        if (trackState() !== before) return;
      }
      (item.querySelector('.song-info, .left-items, .song-title') || item).click();
    }, 1500);
  }
  // 次に再生 (the playing song and what follows) or 履歴 (the songs before it, latest at the bottom).
  let queueView = 'next';
  // YouTube Music's 自動再生 switch above its queue (adds similar songs at the end).
  function autoplayToggle() {
    const toggles = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-toggle-button, ytmusic-player-page [role="switch"]')];
    return toggles.find(toggle => /自動再生|autoplay/i.test(toggle.closest('#automix-container, .autoplay, #autoplay, ytmusic-tab-renderer > *, div')?.textContent || '') || /自動再生|autoplay/i.test(toggle.getAttribute('aria-label') || '')) || null;
  }
  function autoplayOn(toggle = autoplayToggle()) {
    if (!toggle) return false;
    return toggle.hasAttribute('checked') || toggle.hasAttribute('active') || toggle.getAttribute('aria-pressed') === 'true' || toggle.getAttribute('aria-checked') === 'true';
  }
  function pressAutoplay() {
    const toggle = autoplayToggle();
    if (!toggle) return;
    const before = autoplayOn(toggle);
    toggle.click();
    setTimeout(() => {
      if (autoplayOn(toggle) === before) { try { toggle.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {} }
      queueSignature = '';
      renderQueuePanel();
    }, 400);
  }
  function queueSectionHead(text, withAutoplay) {
    const head = document.createElement('div');
    head.className = 'ytmls-queue-section';
    const label = document.createElement('span');
    label.textContent = text;
    head.append(label);
    const toggle = withAutoplay ? autoplayToggle() : null;
    if (toggle) {
      const on = autoplayOn(toggle);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ytmls-queue-autoplay';
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', on ? '自動再生：オン（似た曲を最後に追加）' : '自動再生：オフ');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12c-2-2.6-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.4 5.5-4Zm0 0c2 2.6 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.4-5.5 4Z"/></svg><span>自動再生</span>';
      button.addEventListener('click', event => { event.stopPropagation(); pressAutoplay(); });
      head.append(button);
    }
    return head;
  }
  function buildQueuePanel() {
    if (queuePanel) return queuePanel;
    queuePanel = document.createElement('aside');
    queuePanel.id = 'ytmls-side-queue';
    queuePanel.className = 'ytmls-side-panel';
    queuePanel.setAttribute('aria-label', '次に再生');
    queuePanel.hidden = true;
    queuePanel.innerHTML = '<div class="ytmls-side-head"><span class="ytmls-side-title">次に再生</span><button type="button" class="ytmls-side-close" aria-label="閉じる"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div><div class="ytmls-queue-tabs" role="tablist" aria-label="表示"><button type="button" role="tab" data-view="next" aria-selected="true">次に再生</button><button type="button" role="tab" data-view="history" aria-selected="false">履歴</button></div><p class="ytmls-side-message"></p><div class="ytmls-queue-list" role="list"></div>';
    queuePanel.querySelector('.ytmls-side-close').addEventListener('click', () => toggleQueuePanel(false));
    for (const tab of queuePanel.querySelectorAll('.ytmls-queue-tabs [data-view]')) {
      tab.addEventListener('click', () => {
        if (queueView === tab.dataset.view) return;
        queueView = tab.dataset.view;
        for (const other of queuePanel.querySelectorAll('.ytmls-queue-tabs [data-view]')) other.setAttribute('aria-selected', String(other === tab));
        queueSignature = '';
        delete queuePanel.dataset.scrolled;
        renderQueuePanel();
      });
    }
    queuePanel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); toggleQueuePanel(false); } });
    document.body.append(queuePanel);
    return queuePanel;
  }
  function renderQueuePanel() {
    if (!queuePanel || queuePanel.hidden) return;
    const items = queueItems();
    const infos = items.map((item, index) => queueItemInfo(item, index));
    // Exactly one song is the current one: the one whose video id is playing (the queue can hold a
    // second marked item, e.g. in the automix part); without ids, the first marked item.
    const playingId = lastSnapshot.videoId;
    let currentIndex = playingId && queueThumbs.length === items.length ? queueThumbs.findIndex(info => info?.videoId === playingId) : -1;
    if (currentIndex < 0) currentIndex = infos.findIndex(info => info.selected);
    if (currentIndex < 0) currentIndex = infos.findIndex(info => info.playingState);
    if (currentIndex >= 0) infos[currentIndex].current = true;
    // A new or changed list: ask the player for its pictures.
    const listKey = infos.map(info => info.title).join('\n');
    if (listKey !== queueThumbsFor && bridge) { queueThumbsFor = listKey; bridge.send({type: 'queue-info'}); }
    const autoplay = autoplayToggle();
    const signature = JSON.stringify([queueView, Boolean(autoplay), autoplayOn(autoplay), infos.map(info => [info.title, info.byline, info.duration, info.current, info.art]), items.map(item => shuffleRowBox(item).style.order || '')]);
    if (signature === queueSignature) return;
    queueSignature = signature;
    // Which songs this view shows: history is everything before the playing song.
    const start = currentIndex >= 0 ? currentIndex : 0;
    const shown = queueView === 'history'
      ? items.map((item, index) => index).filter(index => currentIndex >= 0 && index < currentIndex)
      : items.map((item, index) => index).filter(index => index >= start)
        // Shuffle on: in the shuffled order, as 次のコンテンツ shows it (the rows' CSS order).
        .sort((a, b) => root.classList.contains('ytmls-shuffle-on') ? (Number(shuffleRowBox(items[a]).style.order) || 0) - (Number(shuffleRowBox(items[b]).style.order) || 0) : a - b);
    const message = queuePanel.querySelector('.ytmls-side-message');
    message.textContent = shown.length ? '' : queueView === 'history' ? 'このキューで、まだ前に再生した曲はありません。' : '再生待ちの曲はありません。曲を再生すると、ここに並びます。';
    message.hidden = Boolean(shown.length);
    const list = queuePanel.querySelector('.ytmls-queue-list');
    const scroll = list.scrollTop;
    list.replaceChildren();
    if (queueView === 'next' && shown.length) {
      if (currentIndex >= 0) list.append(queueSectionHead('再生中', false));
    }
    shown.forEach((index, position) => {
      const item = items[index];
      const info = infos[index];
      if (queueView === 'next' && (currentIndex < 0 ? position === 0 : index === currentIndex + 1)) list.append(queueSectionHead('次に再生', true));
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ytmls-queue-row';
      row.setAttribute('role', 'listitem');
      if (info.current) { row.classList.add('is-current'); row.setAttribute('aria-current', 'true'); }
      const art = document.createElement('img');
      art.className = 'ytmls-queue-art';
      art.alt = '';
      art.loading = 'lazy';
      if (/^https:/.test(info.art)) art.src = info.art;
      const textBox = document.createElement('span');
      textBox.className = 'ytmls-queue-text';
      const title = document.createElement('span');
      title.className = 'ytmls-queue-title';
      title.textContent = info.title || '—';
      const byline = document.createElement('span');
      byline.className = 'ytmls-queue-byline';
      byline.textContent = info.byline;
      textBox.append(title, byline);
      const duration = document.createElement('span');
      duration.className = 'ytmls-queue-duration';
      duration.textContent = info.current ? '' : info.duration;
      if (info.current) duration.innerHTML = '<span class="ytmls-queue-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
      row.append(art, textBox, duration);
      row.setAttribute('aria-label', [info.title, info.byline].filter(Boolean).join(' — '));
      // YouTube Music may have drawn its queue again with the same songs: then the row at the same
      // place (same title) is looked up again (the old one is no longer on the page).
      row.addEventListener('click', () => {
        let target = item;
        if (!target.isConnected) {
          const fresh = queueItems();
          // The same title, artist and length (several songs can share a title).
          const same = (other, i) => { const o = queueItemInfo(other, i); return o.title === info.title && o.byline === info.byline && o.duration === info.duration; };
          target = (fresh[index] && same(fresh[index], index) ? fresh[index] : null) || fresh.find(same) || null;
          if (!target) return; // that song is no longer in the queue
        }
        playQueueItem(target);
      });
      list.append(row);
    });
    // The 次に再生 head (with 自動再生) even when nothing follows the playing song.
    if (queueView === 'next' && currentIndex >= 0 && currentIndex === items.length - 1) list.append(queueSectionHead('次に再生', true));
    list.scrollTop = scroll;
    if (!queuePanel.dataset.scrolled) {
      queuePanel.dataset.scrolled = '1';
      list.scrollTop = queueView === 'history' ? list.scrollHeight : 0;
    }
  }
  // Focus follows the panel: opening it moves to its selected tab, closing it (button, Esc) goes
  // back to what opened it, as the lyrics tools pane does.
  let queueReturnFocus = null;
  function toggleQueuePanel(force) {
    const panel = buildQueuePanel();
    const wasOpen = !panel.hidden;
    const open = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !open;
    root.classList.toggle('ytmls-side-queue-open', open);
    if (open) {
      globalThis.ytmlsSideLyrics?.toggle(false);
      queueSignature = '';
      delete panel.dataset.scrolled;
      renderQueuePanel();
      if (!wasOpen) {
        queueReturnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
        const first = panel.querySelector('[role="tab"][aria-selected="true"], [role="tab"], button');
        try { first?.focus({preventScroll: true}); } catch (_) {}
      }
    } else if (wasOpen) {
      const back = queueReturnFocus;
      queueReturnFocus = null;
      if (panel.contains(document.activeElement) || document.activeElement === document.body) {
        try { if (back?.isConnected) back.focus({preventScroll: true}); } catch (_) {}
      }
    }
    syncViewButtons();
    return open;
  }
  function toggleQueueView() {
    if (layoutEl()?.hasAttribute('player-page-open')) { toggleQueuePanel(false); openPlayerPage('queue'); return; }
    toggleQueuePanel();
  }
  function toggleMiniPlayer() {
    const mini = globalThis.ytmlsMiniPlayer;
    if (!mini?.supported()) { showToast('ミニプレーヤーを使えません', 'Chrome 116 以降で使えます', '', 'ミニプレーヤー'); return; }
    Promise.resolve(mini.toggle()).finally(syncViewButtons);
  }
  function syncViewButtons() {
    const side = globalThis.ytmlsSideLyrics, mini = globalThis.ytmlsMiniPlayer;
    if (ui.lyrics) ui.lyrics.classList.toggle('is-on', Boolean(side?.isOpen()));
    if (ui.queue) ui.queue.classList.toggle('is-on', Boolean(queuePanel && !queuePanel.hidden));
    if (ui.miniplayer) {
      ui.miniplayer.classList.toggle('is-on', Boolean(mini?.isOpen()));
      ui.miniplayer.hidden = mini ? !mini.supported() : true;
    }
  }

