  // ---------- 次のコンテンツ: a held row lifts and follows the pointer ----------
  // YouTube Music reorders the queue itself; this only shows it. Holding a row's drag handle (the ≡
  // left of the artwork) lifts the row (a little larger, with a shadow), and while it is dragged the
  // row moves with the pointer. The move is measured from the row's place in the list (offsetTop,
  // which a transform does not change), so it stays under the pointer even when YouTube Music moves
  // the row in the list during the drag. Works for both pointer drags and the browser's own drag.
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

  function startQueueDrag(row, y) {
    if (queueDrag) endQueueDrag();
    queueDrag = { row, startY: y, startTop: row.offsetTop, y, frame: 0, dy: NaN };
    row.classList.remove('ytmls-queue-dropping');
    row.classList.add('ytmls-queue-grabbed');
    row.style.setProperty('--ytmls-queue-dy', '0px');
    queueDragFrame();
  }

  // Placed once a frame, not on each pointer event: the row's place in the list (offsetTop) is read
  // again every frame, so when YouTube Music moves the row up or down a slot the offset is corrected
  // in that same frame instead of jumping a slot until the next pointer move.
  function queueDragFrame() {
    const drag = queueDrag;
    if (!drag) return;
    const { row } = drag;
    if (!row.isConnected) { endQueueDrag(); return; }
    const dy = Math.round((drag.y - drag.startY) - (row.offsetTop - drag.startTop));
    if (dy !== drag.dy) { drag.dy = dy; row.style.setProperty('--ytmls-queue-dy', `${dy}px`); }
    slideQueueNeighbours(drag);
    drag.frame = requestAnimationFrame(queueDragFrame);
  }

  // The other rows glide into their new slot when YouTube Music moves the held row past them,
  // instead of jumping a whole row at once.
  function slideQueueNeighbours(drag) {
    const list = drag.row.parentElement;
    if (!list) return;
    const tops = drag.tops || (drag.tops = new Map());
    for (const el of list.children) {
      if (el === drag.row || el.localName !== QUEUE_ROW) continue;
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

  function endQueueDrag() {
    if (!queueDrag) return;
    const { row, frame } = queueDrag;
    queueDrag = null;
    cancelAnimationFrame(frame);
    row.classList.remove('ytmls-queue-grabbed');
    row.classList.add('ytmls-queue-dropping');
    // The next frame, so the settle back to 0 runs as a transition from where the row was let go.
    requestAnimationFrame(() => { if (!row.classList.contains('ytmls-queue-grabbed')) row.style.setProperty('--ytmls-queue-dy', '0px'); });
    setTimeout(() => {
      if (!row.classList.contains('ytmls-queue-grabbed')) {
        row.classList.remove('ytmls-queue-dropping');
        row.style.removeProperty('--ytmls-queue-dy');
      }
    }, 320);
  }

  // An empty picture for the browser's own drag: the lifted row is the picture.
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
      setTimeout(() => { if (drag && queueDrag === drag && !drag.native) endQueueDrag(); }, 120);
    }, true);
    window.addEventListener('blur', () => endQueueDrag());
  }
