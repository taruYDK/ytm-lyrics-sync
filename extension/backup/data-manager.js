let managerBusy = false;
let savedTracks = [];
// The list starts short; each press of the button under it brings 50 more.
const FIRST_TRACKS = 10;
const MORE_TRACKS = 50;
let displayedLimit = FIRST_TRACKS;
const selectedTracks = new Set();
const TYPE_LABELS = [
  '補正',
  '手動検索',
  '歌詞編集',
  '固定歌詞',
  'ローカル歌詞',
  '手動ふりがな',
  '曲別表示設定',
  '旧版のしおり'
];
async function mutateData(payload) {
  const response = await chrome.runtime.sendMessage({type: 'YTMLS_USER_DATA', ...payload});
  if (!response?.ok) throw new Error(response?.error || '保存処理に失敗しました。');
  return response.data;
}
function formatBytes(bytes) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
async function refreshSavedTracks() {
  await mutateData({action: 'migrateReadings'});
  const data = await storageGet(chrome.storage.local, LOCAL_KEYS);
  const tracks = new Map();
  LOCAL_KEYS.forEach((key, index) => {
    const map = data[key];
    if (!map || typeof map !== 'object' || Array.isArray(map)) return;
    for (const [id, entry] of Object.entries(map)) {
      if (!entry) continue;
      const record = tracks.get(id) || {id, title: '', artist: '', types: [], bytes: 0, updatedAt: 0, pinned: false};
      const metadata = entry.title ? entry : Object.values(entry.candidates || {}).find(value => value?.title) || entry;
      record.title ||= metadata.title || '';
      record.artist ||= metadata.artist || '';
      record.updatedAt = Math.max(record.updatedAt, Number(entry.updatedAt || metadata.updatedAt || 0));
      record.pinned ||= key === 'ytmlsPinnedLyricsV200';
      record.types.push(TYPE_LABELS[index]);
      record.bytes += new Blob([JSON.stringify({[id]: entry})]).size;
      tracks.set(id, record);
    }
  });
  savedTracks = [...tracks.values()].sort((a, b) => (a.title || a.id).localeCompare(b.title || b.id, 'ja'));
  for (const id of selectedTracks) if (!tracks.has(id)) selectedTracks.delete(id);
  const sizes = await Promise.all(
    [LOCAL_KEYS, null].map(
      keys =>
        new Promise((resolve, reject) => {
          chrome.storage.local.getBytesInUse(keys, bytes => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve(bytes);
          });
        })
    )
  );
  // Summary at the top: the number of songs, their data, and how much of all local storage it is.
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('savedCount', String(savedTracks.length));
  setText('savedBytes', formatBytes(sizes[0]));
  setText(
    'storageUsage',
    `青い部分が曲のデータです。拡張機能が使っている量は全体で ${formatBytes(sizes[1])}（歌詞のキャッシュなどを含む）。`
  );
  document
    .getElementById('storageMeter')
    ?.style.setProperty('--fill', `${sizes[1] ? Math.max(2, Math.min(100, (sizes[0] / sizes[1]) * 100)) : 0}%`);
  renderSavedTracks();
}
function updateSelectionCount() {
  const text = `${selectedTracks.size}曲選択`;
  document.getElementById('selectionCount').textContent = text;
  document.getElementById('listSelectionCount').textContent = selectedTracks.size ? `${text}中` : '';
  document.getElementById('deleteTracks').disabled = managerBusy || selectedTracks.size === 0;
  // The bar comes with the first song chosen, and stays for the list's messages (without its button).
  const chosen = selectedTracks.size > 0;
  document.getElementById('deleteBar').hidden = !chosen && !listStatusEl.textContent;
  document.getElementById('deleteText').hidden = !chosen;
  document.getElementById('deleteTracks').hidden = !chosen;
  const all = document.getElementById('selectAllTracks');
  const selected = matchingTrackIds.filter(id => selectedTracks.has(id)).length;
  all.checked = matchingTrackIds.length > 0 && selected === matchingTrackIds.length;
  all.indeterminate = selected > 0 && selected < matchingTrackIds.length;
  all.disabled = managerBusy || matchingTrackIds.length === 0;
}
// Every song of the view and search, also those still behind さらに表示: すべて選択 means all of them.
let matchingTrackIds = [];
// The list's messages, in the bar at the bottom.
function showListStatus(message, type = '') {
  showStatus(message, type, listStatusEl);
  updateSelectionCount();
}
function shortDate(time) {
  const date = new Date(time);
  return date.getFullYear() === new Date().getFullYear()
    ? `${date.getMonth() + 1}/${date.getDate()}`
    : date.toLocaleDateString('ja-JP');
}
function element(tag, props, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

// The whole row is the checkbox label, so clicking anywhere on it selects the track.
function savedTrackRow(track) {
  const name = track.title || track.id;
  const checkbox = element('input', {
    type: 'checkbox',
    checked: selectedTracks.has(track.id),
    disabled: managerBusy
  });
  checkbox.setAttribute('aria-label', `${name}を削除対象に選択`);
  const tags = element('span', {className: 'track-tags'});
  if (track.pinned) tags.append(element('span', {className: 'track-tag favorite', textContent: '★ お気に入り'}));
  for (const type of track.types) {
    if (type !== '固定歌詞') tags.append(element('span', {className: 'track-tag', textContent: type}));
  }
  const main = element(
    'span',
    {className: 'track-main'},
    element('span', {className: 'track-title', textContent: track.title || '曲名未保存'}),
    element('span', {className: 'track-artist', textContent: track.artist || track.id}),
    tags
  );
  const side = element('span', {className: 'track-side'});
  // A restored backup may hold a time outside the Date range; toISOString would throw.
  const updated = new Date(track.updatedAt);
  if (track.updatedAt && Number.isFinite(updated.getTime())) {
    side.append(
      element('time', {
        className: 'track-date',
        dateTime: updated.toISOString(),
        textContent: shortDate(track.updatedAt),
        title: `更新 ${updated.toLocaleString('ja-JP')}`
      })
    );
  }
  const open = element('a', {
    className: 'track-open',
    href: `https://music.youtube.com/watch?v=${encodeURIComponent(track.id)}`,
    target: '_blank',
    rel: 'noopener',
    textContent: '開く'
  });
  open.setAttribute('aria-label', `${name}をYouTube Musicで開く`);
  side.append(open);
  const row = element(
    'label',
    {className: 'saved-track', title: `曲ID：${track.id}／約${formatBytes(track.bytes)}`},
    checkbox,
    main,
    side
  );
  row.dataset.selected = String(checkbox.checked);
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) selectedTracks.add(track.id);
    else selectedTracks.delete(track.id);
    row.dataset.selected = String(checkbox.checked);
    showStatus('', '', listStatusEl);
    updateSelectionCount();
  });
  return row;
}

function renderSavedTracks() {
  const query = document.getElementById('trackFilter').value.trim().toLocaleLowerCase();
  const mode = document.getElementById('trackView').value;
  const visible = savedTracks.filter(
    track =>
      (mode !== 'pinned' || track.pinned) &&
      `${track.title} ${track.artist} ${track.id}`.toLocaleLowerCase().includes(query)
  );
  if (mode !== 'name') visible.sort((a, b) => b.updatedAt - a.updatedAt);
  const shown = visible.slice(0, displayedLimit);
  matchingTrackIds = visible.map(track => track.id);
  const rows = shown.map(savedTrackRow);
  if (!visible.length) {
    const textContent = query
      ? '検索に一致する曲はありません。'
      : mode === 'pinned' && savedTracks.length
        ? 'お気に入り（固定した歌詞）の曲はまだありません。'
        : '保存した曲はまだありません。';
    rows.push(element('p', {className: 'saved-empty', textContent}));
  }
  document.getElementById('savedTracks').replaceChildren(...rows);
  document.getElementById('visibleTrackCount').textContent =
    visible.length > shown.length ? `${shown.length} / ${visible.length}曲を表示` : `${visible.length}曲`;
  // The last row of the list, saying how many more it brings and how many are left.
  const more = document.getElementById('loadMoreTracks');
  const left = visible.length - shown.length;
  more.hidden = left === 0;
  more.textContent = left > MORE_TRACKS ? `さらに${MORE_TRACKS}曲を表示（残り${left}曲）` : `残りの${left}曲を表示`;
  updateSelectionCount();
}
document.getElementById('selectAllTracks').addEventListener('change', event => {
  showStatus('', '', listStatusEl);
  for (const id of matchingTrackIds) {
    if (event.target.checked) selectedTracks.add(id);
    else selectedTracks.delete(id);
  }
  renderSavedTracks();
});
document.getElementById('trackFilter').addEventListener('input', () => {
  selectedTracks.clear();
  showStatus('', '', listStatusEl);
  displayedLimit = FIRST_TRACKS;
  renderSavedTracks();
});
document.getElementById('trackView').addEventListener('change', () => {
  selectedTracks.clear();
  showStatus('', '', listStatusEl);
  displayedLimit = FIRST_TRACKS;
  renderSavedTracks();
});
// 最近 / お気に入り / 曲名順: a segmented control in front of the (hidden) select.
for (const button of document.querySelectorAll('.segmented [data-view]')) {
  button.addEventListener('click', () => {
    const select = document.getElementById('trackView');
    if (select.value === button.dataset.view) return;
    select.value = button.dataset.view;
    for (const other of document.querySelectorAll('.segmented [data-view]')) {
      other.setAttribute('aria-checked', String(other === button));
    }
    select.dispatchEvent(new Event('change'));
  });
  // As in any group of radio buttons: the arrow keys go to the next one.
  button.addEventListener('keydown', event => {
    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...document.querySelectorAll('.segmented [data-view]')];
    const next = all[(all.indexOf(button) + step + all.length) % all.length];
    next.focus();
    next.click();
  });
}
document.getElementById('loadMoreTracks').addEventListener('click', () => {
  displayedLimit += MORE_TRACKS;
  renderSavedTracks();
});
document.getElementById('refreshTracks').addEventListener('click', async () => {
  setBusy(true);
  try {
    await refreshSavedTracks();
  } catch (error) {
    showListStatus(error.message, 'error');
  } finally {
    setBusy(false);
  }
});
document.getElementById('deleteTracks').addEventListener('click', async () => {
  if (managerBusy || !selectedTracks.size) return;
  const ids = [...selectedTracks];
  const names = savedTracks
    .filter(track => selectedTracks.has(track.id))
    .slice(0, 5)
    .map(track => track.title || track.id);
  const agreed = await askConfirm({
    title: `${ids.length}曲の保存データを削除しますか？`,
    text: `${names.join('\n')}${ids.length > names.length ? `\nほか${ids.length - names.length}曲` : ''}\n\n補正・編集・固定した歌詞・自分で入れた歌詞・手動検索の条件・ふりがな・曲ごとの表示を、すべて削除します。元に戻すにはバックアップが必要です。`,
    action: '削除',
    destructive: true
  });
  if (!agreed || managerBusy) return;
  setBusy(true);
  try {
    await mutateData({action: 'deleteTracks', videoIds: ids});
    selectedTracks.clear();
    await refreshSavedTracks();
    showListStatus(
      `${ids.length}曲の保存データを削除しました。YouTube Musicを再読み込みしてください。バックアップがあれば復元できます。`,
      'success'
    );
  } catch (error) {
    showListStatus(`削除処理を確認できませんでした: ${error.message} 一覧を更新して確認してください。`, 'error');
  } finally {
    setBusy(false);
  }
});
refreshSavedTracks()
  .then(() => {
    // Opened at the list (お気に入り・編集履歴を見る): the list was still empty when the browser went there.
    if (location.hash === '#dataManager') document.getElementById('dataManager').scrollIntoView();
  })
  .catch(error => showListStatus(`一覧を取得できませんでした: ${error.message}`, 'error'));
