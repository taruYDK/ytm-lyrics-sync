  let helpfulTimer = null;
  // 「今の歌詞に戻る」: a small ring that empties over the time left before the lyrics follow the
  // song again by themselves (it starts full again with every scroll).
  function createReturnRing() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('ytmls-return-ring');
    const track = document.createElementNS(ns, 'circle'), arc = document.createElementNS(ns, 'circle');
    for (const circle of [track, arc]) { circle.setAttribute('cx', '8'); circle.setAttribute('cy', '8'); circle.setAttribute('r', '6'); }
    track.setAttribute('class', 'ytmls-return-ring-track'); arc.setAttribute('class', 'ytmls-return-ring-arc');
    arc.setAttribute('pathLength', '100');
    svg.append(track, arc);
    return svg;
  }
  function restartReturnCountdown(ring, ms) {
    const arc = ring?.querySelector('.ytmls-return-ring-arc');
    if (!arc || typeof arc.animate !== 'function') return;
    const duration = Math.max(300, Number(ms) || 3500);
    const running = ring.ytmlsCountdown;
    // Scrolling fires many events: the running countdown is only wound back to the start.
    if (running && running.effect?.getTiming().duration === duration && running.playState !== 'finished') { running.currentTime = 0; return; }
    running?.cancel();
    ring.ytmlsCountdown = arc.animate([{strokeDashoffset: 0}, {strokeDashoffset: 100}], {duration, easing: 'linear', fill: 'forwards'});
  }
  function helpfulStatus() {
    if (STATE.contextInvalidated) return 'ページの再読み込みが必要です';
    if (!STATE.enabled) return '拡張機能はOFFです';
    if (STATE.isSearching) return STATE.hasLyricsResult ? '取得済み・ほかの候補を検索中' + (STATE.source ? ' · ' + STATE.source : '') : '歌詞を検索中…';
    // While lyrics play normally the source badge says enough; only exceptions get text.
    if (STATE.hasLyricsResult) return (STATE.hasSync ? '' : '同期時刻のない歌詞') + (STATE.source ? ' · ' + STATE.source : '');
    return STATE.lastTrackKey ? '同期歌詞が見つかりません' : '曲の読み込み待ち';
  }
  function fitMoreMenu(more, menu) {
    if (!more.open || !panelEl) return;
    const panelBottom = panelEl.getBoundingClientRect().bottom;
    const menuTop = more.getBoundingClientRect().top + menu.offsetTop;
    const available = Math.max(0, Math.floor(Math.min(window.innerHeight, panelBottom) - menuTop - 8));
    const maxHeight = available + 'px';
    if (menu.style.maxHeight !== maxHeight) menu.style.maxHeight = maxHeight;
    packMoreMenu(menu);
  }

  // The whole menu without scrolling (a scroll bar there was hard to use):
  //   1. Two or more rows waiting for the lyrics: one note at the top instead of the same line under
  //      each of them (those lines took the most room).
  //   2. Still taller than the room: slightly lower rows (ytmls-menu-compact).
  // The scroll bar stays only as a last resort on a very short window.
  const COMMON_MENU_HINT = '曲と歌詞の読み込み後に使用できます';
  function packMoreMenu(menu) {
    const body = menu.querySelector?.('.ytmls-more-body');
    if (!body) return;
    const waiting = [...body.querySelectorAll('.ytmls-menu-hint[data-common]')].filter(hint => !hint.hidden).length;
    const merge = waiting >= 2;
    let note = body.querySelector(':scope > .ytmls-menu-note');
    if (merge && !note) {
      note = document.createElement('p'); note.className = 'ytmls-menu-note';
      note.textContent = '薄い字の項目は、曲と歌詞を読み込んだあとに使えます';
      body.prepend(note);
    }
    if (note && note.hidden !== !merge) note.hidden = !merge;
    menu.classList.toggle('ytmls-hints-merged', merge);
    // Measured without the compact rows first, so it goes back to normal rows when there is room.
    menu.classList.remove('ytmls-menu-compact');
    if (body.scrollHeight > body.clientHeight + 1) menu.classList.add('ytmls-menu-compact');
  }

  function updateHelpfulUi() {
    if (!panelEl || !lyricsToolsEl) return;
    let bar = panelEl.querySelector('#ytmls-helpful');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'ytmls-helpful';
      const status = document.createElement('span'); status.className = 'ytmls-fetch-status'; status.setAttribute('role','status');
      const statusText = document.createElement('span');
      statusText.className = 'ytmls-fetch-status-text';
      // While searching, a small activity indicator before the text, like Apple's.
      const busy = createActivitySpinner(true);
      busy.hidden = true;
      status.append(busy, statusText);
      const back = document.createElement('button'); back.type = 'button'; back.className = 'ytmls-tool-button ytmls-return-button';
      back.append(createReturnRing(), '今の歌詞に戻る');
      back.addEventListener('click', () => {
        if (!STATE.enabled || !STATE.hasSync) return;
        resumeTrackingAfterLyricsSeek();
        updateHighlight(getAuthoritativePlaybackTime(getVideoElement()) || 0, true);
        updateHelpfulUi();
      });
      const source = document.createElement('span'); source.className = 'ytmls-source-badge';
      // Source first: it is the one label shown while lyrics play normally.
      bar.append(source, status, back); lyricsToolsEl.prepend(bar);
    }
    const text = helpfulStatus();
    const badge = bar.querySelector('.ytmls-source-badge');
    const source = STATE.enabled && !STATE.contextInvalidated && STATE.hasLyricsResult ? STATE.source || '' : '';
    if (badge.hidden !== !source) badge.hidden = !source;
    if (badge.textContent !== source) badge.textContent = source;
    const badgeTitle = source && STATE.hasSync ? `${source}・${syncLevelShortLabel(STATE.syncLevel)}ごとに同期` : source;
    if (badge.getAttribute('aria-description') !== badgeTitle) badge.setAttribute('aria-description', badgeTitle);
    const summary = (source ? text.replace(' · ' + source, '') : text).replace(/^ · /, '');
    const statusText = bar.querySelector('.ytmls-fetch-status-text');
    const busy = bar.querySelector('.ytmls-spinner-small');
    const searching = Boolean(STATE.enabled && STATE.isSearching && !STATE.contextInvalidated && summary);
    if (busy && busy.hidden !== !searching) busy.hidden = !searching;
    if (statusText.textContent !== summary) { statusText.textContent = summary; statusText.setAttribute('aria-description', summary); }
    const browsing = isManualScrollPaused();
    // Reading by manual scroll: other lines are shown unblurred.
    if (panelEl.dataset.browsing !== String(browsing)) panelEl.dataset.browsing = String(browsing);
    const backHidden = !(STATE.enabled && STATE.hasSync && browsing);
    if (bar.lastChild.hidden !== backHidden) bar.lastChild.hidden = backHidden;
    const more = lyricsToolsEl.querySelector('#ytmls-more');
    const menu = more?.querySelector('.ytmls-more-menu');
    if (menu) fitMoreMenu(more, menu);
    // The hints matter only while the menu is open (it runs twice a second).
    if (menu && more.open) { for (const button of menu.querySelectorAll('button')) updateHelpfulMenuHint(button); packMoreMenu(menu); }
    if (helpfulTimer === null) helpfulTimer = setTimeout(() => { helpfulTimer = null; updateHelpfulUi(); }, 500);
  }

  function updateHelpfulMenuHint(button) {
    let hint = button.nextElementSibling;
    // Presets share a flex row: per-button hints would become extra columns.
    if (button.closest?.('.ytmls-size-presets')) {
      if (hint?.classList.contains('ytmls-menu-hint')) hint.remove();
      return;
    }
    if (!hint?.classList.contains('ytmls-menu-hint')) {
      hint = document.createElement('small'); hint.className = 'ytmls-menu-hint'; button.after(hint);
    }
    // A hidden button (この曲の表示を共通設定に戻す while nothing is set for this song) keeps its hint
    // hidden too: it showed a second "曲と歌詞の読み込み後に使用できます" under 和訳.
    const show = button.disabled && !button.hidden;
    if (hint.hidden !== !show) hint.hidden = !show;
    const reason = show ? button.title || COMMON_MENU_HINT : '';
    if (hint.textContent !== reason) hint.textContent = reason;
    const common = reason === COMMON_MENU_HINT;
    if (typeof hint.toggleAttribute === 'function' && hint.hasAttribute('data-common') !== common) hint.toggleAttribute('data-common', common);
  }
