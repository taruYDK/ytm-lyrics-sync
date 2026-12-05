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
    queueDrag = { row, startY: y, startTop: row.offsetTop, y };
    row.classList.add('ytmls-queue-grabbed');
    row.style.setProperty('--ytmls-queue-dy', '0px');
  }

  function moveQueueDrag(y) {
    if (!queueDrag || !Number.isFinite(y) || y <= 0) return;
    const { row } = queueDrag;
    if (!row.isConnected) { endQueueDrag(); return; }
    queueDrag.y = y;
    const dy = (y - queueDrag.startY) - (row.offsetTop - queueDrag.startTop);
    row.style.setProperty('--ytmls-queue-dy', `${Math.round(dy)}px`);
  }

  function endQueueDrag() {
    if (!queueDrag) return;
    const { row } = queueDrag;
    queueDrag = null;
    row.classList.remove('ytmls-queue-grabbed');
    row.classList.add('ytmls-queue-dropping');
    row.style.setProperty('--ytmls-queue-dy', '0px');
    setTimeout(() => {
      if (!row.classList.contains('ytmls-queue-grabbed')) {
        row.classList.remove('ytmls-queue-dropping');
        row.style.removeProperty('--ytmls-queue-dy');
      }
    }, 260);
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
