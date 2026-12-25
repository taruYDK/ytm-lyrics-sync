// What follows a deletion or a restore: 元に戻す (storage-broker.js keeps what it changed for an hour)
// and, after a restore, the reload of YouTube Music (songs deleted or brought back show there by
// themselves: lyrics-show.js followSavedData), next to the message that says what was done.
async function musicTabs() {
  try {
    return await chrome.tabs.query({url: 'https://music.youtube.com/*'});
  } catch {
    return [];
  }
}
function actionButton(textContent, className, run) {
  const button = element('button', {type: 'button', className: `button ${className}`, textContent});
  button.addEventListener('click', () => run(button));
  return button;
}
async function showChanged(message, el, {type = 'success', restored = false} = {}) {
  // Only the last change can be undone: the message of an older one goes.
  for (const old of document.querySelectorAll('.undo-change, .reload-music')) {
    const status = old.closest('.status');
    if (status) showStatus('', '', status);
  }
  const [undo, tabs] = await Promise.all([
    mutateData({action: 'backupUndoInfo'}).catch(() => null),
    restored ? musicTabs() : []
  ]);
  showStatus(message, type, el);
  const actions = element('span', {className: 'status-actions'});
  if (undo) actions.append(actionButton('元に戻す', 'undo-change', () => undoLastChange(el)));
  if (tabs.length) actions.append(actionButton('YouTube Musicを再読み込み', 'reload-music', reloadMusic));
  if (actions.childNodes.length) el.append(actions);
  updateSelectionCount();
}
async function reloadMusic(button) {
  button.disabled = true;
  button.textContent = '再読み込みしました';
  // All at once: the settings may be open in one of these tabs, and go with it.
  // The page itself reloads, without YouTube Music's "reload this site?"; one that does not answer
  // (open since before the extension was updated) is reloaded from here.
  for (const tab of await musicTabs()) {
    chrome.tabs.sendMessage(tab.id, {type: 'YTMLS_RELOAD_PAGE'}).catch(() => chrome.tabs.reload(tab.id));
  }
}
async function undoLastChange(el) {
  if (managerBusy) return;
  setBusy(true);
  try {
    const {kind, kept} = await mutateData({action: 'undoBackup'});
    if (kind === 'restore') restoredHere = true;
    selectedTracks.clear();
    await refreshSavedTracks();
    await showChanged(
      (kind === 'restore' ? '復元する前の状態に戻しました。' : '削除した曲のデータを戻しました。') +
        (kept ? `そのあとに変えた${kept}件は、今のまま残しました。` : ''),
      el,
      {restored: kind === 'restore'}
    );
  } catch (error) {
    showStatus(`元に戻せませんでした: ${error.message}`, 'error', el);
    updateSelectionCount();
  } finally {
    setBusy(false);
  }
}
// Opened again soon after (YouTube Music was reloaded, say): the change can still be undone.
mutateData({action: 'backupUndoInfo'})
  .then(undo => {
    if (!undo || managerBusy || statusEl.textContent || listStatusEl.textContent) return;
    const time = new Date(undo.at).toLocaleTimeString('ja-JP', {hour: 'numeric', minute: '2-digit'});
    const done =
      undo.kind === 'restore' ? 'バックアップから復元しました。' : `${undo.songs}曲の保存データを削除しました。`;
    return showChanged(`${time}に${done}`, statusEl, {type: '', restored: undo.kind === 'restore'});
  })
  .catch(() => {});
