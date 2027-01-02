// ---------- 次のコンテンツ：消した曲を「元に戻す」 ----------
// YouTube Music takes a song out of the queue at once, without a word. For a few seconds a small note at the foot
// of the list offers to put it back where it was (player-bridge.js undoRemoval). Several removed one after
// another come back together.
const QUEUE_UNDO_MS = 7000;
let queueUndo = null; // {note, timer, count}

function offerQueueUndo(title) {
  if (!STATE.enabled) return;
  const count = (queueUndo?.count || 0) + 1;
  clearQueueUndo();
  const note = document.createElement('div');
  note.className = 'ytmls-queue-undo';
  note.setAttribute('role', 'status');
  const words = document.createElement('span');
  words.textContent = count > 1 ? `${count}曲を削除しました` : title ? `「${title}」を削除しました` : '削除しました';
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.textContent = '元に戻す';
  undo.addEventListener('click', () => {
    clearQueueUndo();
    watchQueue(moveEditedRows);
    ytmlsBridge.send({type: 'queue-undo', payload: {}});
  });
  note.append(words, undo);
  const place = document.querySelector('ytmusic-player-page ytmusic-player-queue')?.getBoundingClientRect();
  if (place?.width) note.style.left = `${Math.round(place.left + place.width / 2)}px`;
  document.body.append(note);
  document.documentElement.classList.add('ytmls-queue-undo-on');
  queueUndo = {note, count, timer: 0};
  const wait = () => {
    clearTimeout(queueUndo?.timer);
    if (queueUndo?.note === note) queueUndo.timer = setTimeout(forgetQueueUndo, QUEUE_UNDO_MS);
  };
  // Not taken away from under the pointer.
  note.addEventListener('pointerenter', () => clearTimeout(queueUndo?.timer));
  note.addEventListener('pointerleave', wait);
  wait();
}
function clearQueueUndo() {
  clearTimeout(queueUndo?.timer);
  queueUndo?.note.remove();
  queueUndo = null;
  document.documentElement.classList.remove('ytmls-queue-undo-on');
}
function forgetQueueUndo() {
  if (!queueUndo) return;
  clearQueueUndo();
  ytmlsBridge.send({type: 'queue-undo', payload: {forget: true}});
}
ytmlsBridge.listen(message => {
  if (message?.type === 'queue-removed') offerQueueUndo(String(message.payload?.title || ''));
});
