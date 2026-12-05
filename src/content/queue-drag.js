  // ---------- 次のコンテンツ: a held row lifts and follows the pointer ----------
  // YouTube Music reorders the queue itself; this only shows it. The real row is never moved: an
  // earlier version moved it under the pointer, and YouTube Music then found that same row under the
  // pointer at the drop and put it back where it was. Now, dragging a row's handle (the ≡ left of the
  // artwork) leaves the real row in place, faded, and a copy of it (artwork, title, artist: a picture
  // that takes no clicks) lifts and follows the pointer, with a line where it will go.
  // - Nothing lifts until the pointer has moved 6px (14px for touch): a plain click shows nothing.
  // - The copy eases toward the pointer each frame (about 45ms), so the coarse steps of the
  //   browser's dragover events do not show.
  // - Rows are measured once, then again only when the list scrolls or YouTube Music reorders it
  //   (MutationObserver); a reorder slides the other rows once (FLIP), not on every frame.
  // - Each drag has an id: clean-up left over from the last drag never touches a new one.
  const QUEUE_ROW = 'ytmusic-player-queue-item';
  const QUEUE_HANDLE = ':is([id*="drag" i], [class*="drag" i])';
  let queueDrag = null;
  let queuePending = null;
  let queueDragSerial = 0;
  let queueDragBound = false;
  let queueOrderObserver = null;
  const queueSlideAnimations = new WeakMap();

  function queueHandleRow(target) {
    if (!(target instanceof Element)) return null;
    const row = target.closest(QUEUE_ROW);
    if (!row) return null;
    const handle = target.closest(`.ytmls-queue-handle, ${QUEUE_HANDLE}`);
    return handle && row.contains(handle) && handle !== row ? row : null;
  }

  // The ≡ handle is found by where it is, not by its name (YouTube Music's names for it are not
  // known): an icon left of the artwork. Its outermost box inside the row that does not hold the
  // artwork gets .ytmls-queue-handle, and style.css lays that over the row's left edge, unseen, so
  // the artwork no longer moves when it appears. Checked when the pointer comes over a row (the
  // handle shows only on hover); done once per row.
  let queueHandleName = 'not found yet';
  function markQueueHandle(row) {
    if (!row || row.querySelector('.ytmls-queue-handle')) return;
    const art = row.querySelector('img');
    const artLeft = art?.getBoundingClientRect().left;
    if (!Number.isFinite(artLeft) || !artLeft) return;
    for (const icon of row.querySelectorAll(`yt-icon, tp-yt-iron-icon, iron-icon, svg, ${QUEUE_HANDLE}`)) {
      if (art && icon.contains(art)) continue;
      const r = icon.getBoundingClientRect();
      if (!r.width || !r.height || r.right > artLeft + 2) continue;
      let box = icon;
      while (box.parentElement && box.parentElement !== row && !box.parentElement.contains(art)) box = box.parentElement;
      box.classList.add('ytmls-queue-handle');
      queueHandleName = `${box.localName}${box.id ? `#${box.id}` : ''}${typeof box.className === 'string' && box.className.trim() ? `.${box.className.trim().split(/\s+/).filter(c => c !== 'ytmls-queue-handle').slice(0, 3).join('.')}` : ''}`;
      return;
    }
  }
  function queueDragDiagnostics() {
    return `handle ${queueHandleName}`;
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

  function measureQueueRows(drag) {
    const list = drag.row.parentElement;
    if (!list) { drag.rowsCache = []; return; }
    drag.rowsCache = [...list.children]
      .filter(el => el.localName === QUEUE_ROW && el.offsetParent !== null)
      .map(el => { const r = el.getBoundingClientRect(); return { el, top: r.top, bottom: r.bottom, left: r.left, width: r.width }; });
    drag.listScrollTop = list.scrollTop;
  }

  // The other rows slide from where they were into their new slot, once per reorder.
  function flipQueueNeighbours(drag, beforeTops) {
    for (const { el, top } of drag.rowsCache) {
      if (el === drag.row) continue;
      const was = beforeTops.get(el);
      if (was === undefined) continue;
      const shift = was - top;
      if (!shift || Math.abs(shift) > 400 || typeof el.animate !== 'function') continue;
      try {
        // Never stack them; only this file's own slide is cancelled, never an animation of YouTube Music's.
        queueSlideAnimations.get(el)?.cancel();
        queueSlideAnimations.set(el, el.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' }));
      } catch (_) {}
    }
  }

  function onQueueOrderChanged() {
    const drag = queueDrag;
    if (!drag) return;
    const before = new Map((drag.rowsCache || []).map(r => [r.el, r.top]));
    measureQueueRows(drag);
    flipQueueNeighbours(drag, before);
    drag.shownY = NaN; // the line is placed again on the next frame
  }

  function startQueueDrag(row, y) {
    if (queueDrag) endQueueDrag(true);
    const { ghost, rect } = buildQueueGhost(row);
    const line = document.createElement('div');
    line.className = 'ytmls-queue-drop-line';
    line.hidden = true;
    document.body.append(line);
    const id = ++queueDragSerial;
    queueDrag = { id, row, ghost, line, startY: y, targetY: y, ghostY: y, top: rect.top, frame: 0, lastFrame: 0, shownY: NaN, rowsCache: [], listScrollTop: 0, dropTop: null };
    measureQueueRows(queueDrag);
    queueDrag.startIndex = row.parentElement ? [...row.parentElement.children].indexOf(row) : -1;
    if (typeof MutationObserver === 'function' && row.parentElement) {
      queueOrderObserver = queueOrderObserver || new MutationObserver(onQueueOrderChanged);
      queueOrderObserver.observe(row.parentElement, { childList: true });
    }
    row.classList.add('ytmls-queue-held');
    requestAnimationFrame(() => { if (queueDrag?.id === id) ghost.classList.add('is-lifted'); });
    queueDrag.frame = requestAnimationFrame(queueDragFrame);
  }

  function queueDragFrame(now) {
    const drag = queueDrag;
    if (!drag) return;
    if (!drag.row.isConnected) { endQueueDrag(true); return; }
    const list = drag.row.parentElement;
    // Measured again when the list scrolled: its own scrollTop, or any scroll on the page (the real
    // scroller may be an ancestor, for example when the list scrolls itself at an edge during a drag).
    if (drag.scrolled || (list && list.scrollTop !== drag.listScrollTop)) { drag.scrolled = false; measureQueueRows(drag); drag.shownY = NaN; }
    const dt = Math.min(50, now - (drag.lastFrame || now));
    drag.lastFrame = now;
    // Eases toward the pointer in about 45ms: at 60 frames a second, a third of the way each frame.
    const k = 1 - Math.exp(-dt / 45);
    drag.ghostY += (drag.targetY - drag.ghostY) * k;
    if (Math.abs(drag.targetY - drag.ghostY) < 0.5) drag.ghostY = drag.targetY;
    const y = Math.round(drag.ghostY);
    if (y !== drag.shownY) {
      drag.shownY = y;
      drag.ghost.style.transform = `translate3d(0, ${y - drag.startY}px, 0)`;
      placeQueueDropLine(drag);
    }
    drag.frame = requestAnimationFrame(queueDragFrame);
  }

  // A thin line in the gap the pointer is nearest to: where the row will go. Uses the measured rows
  // only (no reading of the page here).
  function placeQueueDropLine(drag) {
    const rows = drag.rowsCache || [];
    const own = rows.find(r => r.el === drag.row);
    if (!own) { drag.line.hidden = true; drag.dropTop = null; return; }
    let gapY = null, gapIndex = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (drag.targetY < (r.top + r.bottom) / 2) { gapY = r.top; gapIndex = i; break; }
      gapY = r.bottom;
    }
    const ownIndex = rows.indexOf(own);
    // Next to its own place the row would not move: no line.
    if (gapY === null || gapIndex === ownIndex || gapIndex === ownIndex + 1) { drag.line.hidden = true; drag.dropTop = null; return; }
    // Where the copy lands on release: the slot the row will take (just above the line when it goes
    // down the list, just below it when it goes up).
    drag.dropTop = gapIndex > ownIndex ? gapY - (own.bottom - own.top) : gapY;
    drag.line.hidden = false;
    drag.line.style.left = `${own.left + 8}px`;
    drag.line.style.width = `${Math.max(0, own.width - 16)}px`;
    drag.line.style.top = `${Math.round(gapY - 1)}px`;
  }

  function moveQueueDrag(y) {
    if (!queueDrag || !Number.isFinite(y) || y <= 0) return;
    queueDrag.targetY = y;
  }

  // Let go: land, signal, fade, in that order. The copy reaches the row's new place still solid and
  // settles a little (scale 1.02 → 1 → .98, like being set down), and only then does the real row
  // come back. When the row really moved, it flashes once and the line pulses away; when it went back
  // to where it was, nothing flashes, so a drop that did nothing looks different from one that worked.
  function endQueueDrag(now = false) {
    queuePending = null;
    if (!queueDrag) return;
    const drag = queueDrag;
    queueDrag = null;
    cancelAnimationFrame(drag.frame);
    queueOrderObserver?.disconnect();
    const { row, ghost, line, top } = drag;
    const cleanUp = () => { line.remove(); ghost.remove(); };
    if (now || !row.isConnected) { cleanUp(); row.classList.remove('ytmls-queue-held'); return; }
    // The copy lands where the person put it: the slot at the line, or its own place when there was
    // no line. The real row's position is not read here: right after the drop YouTube Music may not
    // have moved it yet (or it carries YouTube Music's own animation), and the copy then flew back
    // to the top of the list.
    const to = `translate3d(0, ${Math.round((drag.dropTop ?? top) - top)}px, 0)`;
    let land = null;
    try {
      land = ghost.animate([
        { transform: ghost.style.transform || 'none', scale: '1.02', opacity: 1 },
        { transform: to, scale: '1', opacity: 1, offset: 0.85 },
        { transform: to, scale: '0.98', opacity: 1 },
      ], { duration: 140, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
    } catch (_) {}
    const fadeOut = (el, keyframes, duration) => {
      let anim = null;
      try { anim = el.animate(keyframes, { duration, easing: 'ease-out', fill: 'forwards' }); } catch (_) {}
      if (anim?.finished) anim.finished.then(() => el.remove(), () => el.remove()); else el.remove();
    };
    const finish = () => {
      // Grabbed again in the meantime: the new drag owns the row.
      const mine = drag.id === queueDragSerial && !queueDrag;
      if (mine) row.classList.remove('ytmls-queue-held');
      // Read once the landing is over: YouTube Music has moved the row by then.
      const moved = !!row.parentElement && [...row.parentElement.children].indexOf(row) !== drag.startIndex;
      if (moved && !line.hidden) {
        fadeOut(line, [{ opacity: 1, transform: 'scaleY(1)' }, { opacity: 0, transform: 'scaleY(2.5)' }], 180);
      } else line.remove();
      if (moved && mine) {
        row.classList.remove('ytmls-queue-landed');
        void row.offsetWidth; // restart the flash if it is still running
        row.classList.add('ytmls-queue-landed');
        setTimeout(() => row.classList.remove('ytmls-queue-landed'), 380);
      }
      fadeOut(ghost, [{ opacity: 1 }, { opacity: 0 }], 90);
    };
    if (land?.finished) land.finished.then(finish, finish); else setTimeout(finish, 160);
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
    document.addEventListener('pointerover', event => {
      const row = event.target instanceof Element ? event.target.closest(QUEUE_ROW) : null;
      if (row && !row.querySelector('.ytmls-queue-handle')) markQueueHandle(row);
    }, true);
    document.addEventListener('pointerdown', event => {
      if (!event.isTrusted || event.button !== 0) return;
      const row = queueHandleRow(event.target);
      queuePending = row ? { row, startX: event.clientX, startY: event.clientY, touch: event.pointerType === 'touch' } : null;
    }, true);
    document.addEventListener('pointermove', event => {
      if (queueDrag) { moveQueueDrag(event.clientY); return; }
      const pending = queuePending;
      if (!pending) return;
      // The button must still be down (a touch that became a scroll leaves no press behind).
      if (!pending.touch && !(event.buttons & 1)) { queuePending = null; return; }
      // Touch needs more: a scroll that starts on the handle should not lift the row for a moment.
      const threshold = pending.touch ? 14 : 6;
      if (Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) < threshold) return;
      queuePending = null;
      startQueueDrag(pending.row, pending.startY);
      moveQueueDrag(event.clientY);
    }, true);
    // The browser's own drag starts only past its own threshold: lift at once.
    document.addEventListener('dragstart', event => {
      if (!event.isTrusted) return;
      const pending = queuePending;
      // Only a drag from the handle (or the row itself, as YouTube Music makes it draggable): dragging
      // the artwork or selected text out of a row keeps the browser's own drag picture.
      const row = queueDrag?.row || pending?.row || queueHandleRow(event.target) ||
        (event.target instanceof Element && event.target.localName === QUEUE_ROW ? event.target : null);
      if (!row) return;
      if (!queueDrag) {
        queuePending = null;
        startQueueDrag(row, pending?.row === row ? pending.startY : event.clientY);
        moveQueueDrag(event.clientY);
      }
      queueDrag.native = true;
      try { event.dataTransfer?.setDragImage(emptyDragImage(), 0, 0); } catch (_) {}
    }, true);
    document.addEventListener('drag', event => { if (queueDrag) moveQueueDrag(event.clientY); }, true);
    document.addEventListener('dragover', event => { if (queueDrag) moveQueueDrag(event.clientY); }, true);
    for (const type of ['pointerup', 'dragend', 'drop']) document.addEventListener(type, () => endQueueDrag(), true);
    // pointercancel ends it only when no native drag follows: the browser sends it when the press
    // becomes its own drag (which ends with dragend), and also when a touch turns into a scroll.
    document.addEventListener('pointercancel', () => {
      queuePending = null;
      const drag = queueDrag;
      setTimeout(() => {
        if (drag ? (queueDrag === drag && !drag.native) : !queueDrag) endQueueDrag(true);
      }, 120);
    }, true);
    window.addEventListener('blur', () => endQueueDrag(true));
    document.addEventListener('scroll', () => { if (queueDrag) queueDrag.scrolled = true; }, { capture: true, passive: true });
  }
