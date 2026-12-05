  // ---------- 次のコンテンツ: a held row lifts and follows the pointer ----------
  // YouTube Music reorders the queue itself; this only shows it. The real row is never moved: an
  // earlier version moved it under the pointer, and YouTube Music then found that same row under the
  // pointer at the drop and put it back where it was. Now, holding a row's drag handle (the ≡ left of
  // the artwork) leaves the real row in place, faded, and a copy of it (artwork, title, artist: a
  // picture that takes no clicks) lifts and follows the pointer, with a line where it will go. Works
  // for both pointer drags and the browser's own drag.
  const QUEUE_ROW = 'ytmusic-player-queue-item';
  const QUEUE_HANDLE = ':is([id*="drag" i], [class*="drag" i])';
  let queueDrag = null;
  let queueDragBound = false;

  function queueHandleRow(target) {
    if (!(target instanceof Element)) return null;
    const row = target.closest(QUEUE_ROW);
    if (!row) return null;
    const handle = target.closest(QUEUE_HANDLE);
    return handle && row.contains(handle) && handle !== row ? row : null;
  }

  function queueRowText(row, selectors) {
    for (const selector of selectors) {
      const text = row.querySelector(selector)?.textContent?.trim();
      if (text) return text;
    }
    return '';
  }

  // The lifted copy: built from the row's artwork and texts (a deep clone of YouTube Music's own
  // elements could start them up a second time).
  function buildQueueGhost(row) {
    const rect = row.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'ytmls-queue-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    const img = row.querySelector('img');
    const art = document.createElement('span');
    art.className = 'ytmls-queue-ghost-art';
    const src = img?.currentSrc || img?.src || '';
    if (/^https:/i.test(src)) art.style.backgroundImage = `url("${src.replace(/["\\]/g, '')}")`;
    const text = document.createElement('span');
    text.className = 'ytmls-queue-ghost-text';
    const title = document.createElement('span');
    title.className = 'ytmls-queue-ghost-title';
    title.textContent = queueRowText(row, ['.song-title', '.title', 'yt-formatted-string']);
    const byline = document.createElement('span');
    byline.className = 'ytmls-queue-ghost-byline';
    byline.textContent = queueRowText(row, ['.byline', '.subtitle', '.secondary-flex-columns']);
    text.append(title, byline);
    ghost.append(art, text);
    document.body.append(ghost);
    return { ghost, rect };
  }

  function startQueueDrag(row, y) {
    if (queueDrag) endQueueDrag(true);
    const { ghost, rect } = buildQueueGhost(row);
    const line = document.createElement('div');
    line.className = 'ytmls-queue-drop-line';
    line.hidden = true;
    document.body.append(line);
    queueDrag = { row, ghost, line, startY: y, top: rect.top, y, frame: 0, shownY: NaN, tops: null };
    row.classList.add('ytmls-queue-held');
    requestAnimationFrame(() => ghost.classList.add('is-lifted'));
    queueDragFrame();
  }

  // Placed once a frame (not on each pointer event), so it moves as smoothly as the screen draws.
  function queueDragFrame() {
    const drag = queueDrag;
    if (!drag) return;
    if (!drag.row.isConnected) { endQueueDrag(true); return; }
    const y = Math.round(drag.top + drag.y - drag.startY);
    if (y !== drag.shownY) {
      drag.shownY = y;
      drag.ghost.style.transform = `translate3d(0, ${y - drag.top}px, 0)`;
      placeQueueDropLine(drag);
    }
    slideQueueNeighbours(drag);
    drag.frame = requestAnimationFrame(queueDragFrame);
  }

  // A thin line in the gap the pointer is nearest to: where the row will go.
  function placeQueueDropLine(drag) {
    const list = drag.row.parentElement;
    if (!list) return;
    const rows = [...list.children].filter(el => el.localName === QUEUE_ROW && el.offsetParent !== null);
    let gap = null;
    for (const el of rows) {
      const r = el.getBoundingClientRect();
      if (drag.y < r.top + r.height / 2) { gap = { y: r.top, el }; break; }
      gap = { y: r.bottom, el: null };
    }
    const own = drag.row.getBoundingClientRect();
    // Next to its own place the row would not move: no line.
    const stays = !gap || gap.el === drag.row || gap.el === drag.row.nextElementSibling ||
      (!gap.el && rows[rows.length - 1] === drag.row);
    if (stays) { drag.line.hidden = true; return; }
    drag.line.hidden = false;
    drag.line.style.left = `${own.left + 8}px`;
    drag.line.style.width = `${Math.max(0, own.width - 16)}px`;
    drag.line.style.top = `${Math.round(gap.y - 1)}px`;
  }

  // The other rows glide into their new slot when YouTube Music moves rows during the drag,
  // instead of jumping a whole row at once.
  function slideQueueNeighbours(drag) {
    const list = drag.row.parentElement;
    if (!list) return;
    const tops = drag.tops || (drag.tops = new Map());
    for (const el of list.children) {
      if (el.localName !== QUEUE_ROW) continue;
      const top = el.offsetTop, was = tops.get(el);
      tops.set(el, top);
      const shift = was === undefined ? 0 : was - top;
      if (!shift || Math.abs(shift) > 400 || typeof el.animate !== 'function') continue;
      try {
        el.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      } catch (_) {}
    }
  }

  function moveQueueDrag(y) {
    if (!queueDrag || !Number.isFinite(y) || y <= 0) return;
    queueDrag.y = y;
  }

  // Let go: the copy glides to where the real row now is (YouTube Music has moved it, or not) and
  // fades as the real row comes back.
  function endQueueDrag(now = false) {
    if (!queueDrag) return;
    const { row, ghost, line, frame, top } = queueDrag;
    queueDrag = null;
    cancelAnimationFrame(frame);
    line.remove();
    const finish = () => { ghost.remove(); row.classList.remove('ytmls-queue-held'); };
    if (now || !row.isConnected) { finish(); return; }
    // Two frames: YouTube Music moves the row on the drop, then the copy heads for the new place.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = row.getBoundingClientRect();
      ghost.classList.add('is-dropping');
      ghost.classList.remove('is-lifted');
      ghost.style.transform = `translate3d(0, ${Math.round(target.top - top)}px, 0)`;
      setTimeout(finish, 240);
    }));
  }

  // An empty picture for the browser's own drag: the lifted copy is the picture.
  let queueEmptyDragImage = null;
  function emptyDragImage() {
    if (!queueEmptyDragImage) {
      queueEmptyDragImage = document.createElement('canvas');
      queueEmptyDragImage.width = queueEmptyDragImage.height = 1;
    }
    return queueEmptyDragImage;
  }

  function bindQueueDrag() {
    if (queueDragBound) return;
    queueDragBound = true;
    document.addEventListener('pointerdown', event => {
      if (!event.isTrusted || event.button !== 0) return;
      const row = queueHandleRow(event.target);
      if (row) startQueueDrag(row, event.clientY);
    }, true);
    document.addEventListener('pointermove', event => { if (queueDrag) moveQueueDrag(event.clientY); }, true);
    document.addEventListener('dragstart', event => {
      if (!event.isTrusted) return;
      const row = queueDrag?.row || queueHandleRow(event.target) || (event.target instanceof Element && event.target.closest?.(QUEUE_ROW));
      if (!row) return;
      if (!queueDrag) startQueueDrag(row, event.clientY);
      queueDrag.native = true;
      try { event.dataTransfer?.setDragImage(emptyDragImage(), 0, 0); } catch (_) {}
    }, true);
    document.addEventListener('drag', event => { if (queueDrag) moveQueueDrag(event.clientY); }, true);
    document.addEventListener('dragover', event => { if (queueDrag) moveQueueDrag(event.clientY); }, true);
    for (const type of ['pointerup', 'dragend', 'drop']) document.addEventListener(type, () => endQueueDrag(), true);
    // pointercancel ends it only when no native drag follows: the browser sends it when the press
    // becomes its own drag (which ends with dragend), and also when a touch turns into a scroll.
    document.addEventListener('pointercancel', () => {
      const drag = queueDrag;
      setTimeout(() => { if (drag && queueDrag === drag && !drag.native) endQueueDrag(true); }, 120);
    }, true);
    window.addEventListener('blur', () => endQueueDrag(true));
  }
