const exportButton = document.getElementById('exportButton');
const importButton = document.getElementById('importButton');
const importFile = document.getElementById('importFile');
const statusEl = document.getElementById('status');
// The list's own messages show in the bar at the bottom, which stays in view (statusEl is far above it).
const listStatusEl = document.getElementById('listStatus');

const BACKUP_FORMAT = 'ytm-lyrics-sync-backup';
const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
// Settings that are saved and restored. Removed settings (読むモード, 追跡アニメーション, the backup
// reminder count) are left out: an old backup that has them still imports, without them (settings-schema.js).
const SYNC_KEYS = YTMLSSettings.backupKeys;
const LOCAL_KEYS = [
  'ytmlsTrackTimingOffsetsV174',
  'ytmlsManualSearchOverridesV190',
  'ytmlsLyricsEditsV199',
  'ytmlsPinnedLyricsV200',
  'ytmlsLocalLyricsV200',
  'ytmlsManualReadingsV256',
  'ytmlsTrackDisplayV280',
  'ytmlsBookmarksV310'
];

function storageGet(area, keys) {
  return new Promise((resolve, reject) => {
    area.get(keys, data => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(data || {});
    });
  });
}

function storageSet(area, data) {
  return new Promise((resolve, reject) => {
    area.set(data, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

// Complete the sync write before touching local data. If local restore fails,
// restore only the sync keys changed by this import, including absent keys.
async function restoreBackupData(syncData, localData, partial = false) {
  const keys = Object.keys(syncData);
  const before = keys.length ? await storageGet(chrome.storage.sync, keys) : {};
  if (keys.length) await storageSet(chrome.storage.sync, syncData);
  try {
    // Always sent, also without songs: a full restore clears the categories missing from the backup, and
    // what was changed (the settings too) is remembered there for 元に戻す.
    await mutateData({
      action: 'restore',
      data: localData,
      merge: partial,
      settings: {before: selectKeys(before, keys), after: syncData}
    });
  } catch (error) {
    if (keys.length) {
      try {
        const saved = selectKeys(before, keys);
        if (Object.keys(saved).length) await storageSet(chrome.storage.sync, saved);
        const absent = keys.filter(key => !Object.prototype.hasOwnProperty.call(before, key));
        if (absent.length) {
          await new Promise((resolve, reject) =>
            chrome.storage.sync.remove(absent, () => {
              const failure = chrome.runtime.lastError;
              if (failure) reject(new Error(failure.message));
              else resolve();
            })
          );
        }
      } catch (rollbackError) {
        throw new Error(
          error.message +
            '。設定の巻き戻しにも失敗しました：' +
            rollbackError.message +
            '。バックアップから再度復元してください。'
        );
      }
    }
    throw error;
  }
}

function selectKeys(value, allowedKeys) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(
    allowedKeys.filter(key => Object.prototype.hasOwnProperty.call(source, key)).map(key => [key, source[key]])
  );
}

// What the chosen file holds, before it replaces anything: an old file chosen by mistake shows.
async function backupContents(exportedAt, localData) {
  const songs = data => new Set(LOCAL_KEYS.flatMap(key => Object.keys(data[key] || {}))).size;
  const date = new Date(exportedAt);
  const written = Number.isNaN(date.getTime())
    ? ''
    : `${date.toLocaleString('ja-JP', {year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})}に書き出したファイル\n`;
  return `${written}曲のデータ：${songs(localData)}曲（今は${songs(await storageGet(chrome.storage.local, LOCAL_KEYS))}曲）\n\n`;
}

// For the settings around this page (popup/backup-view.js).
let restoredHere = false;
globalThis.ytmlsBackupPage = {busy: () => managerBusy, restored: () => restoredHere};

function showStatus(message, type = '', el = statusEl) {
  el.textContent = message;
  el.className = `status ${type}`.trim();
}

// Every setting, also the ones never changed (they are not in storage): without them, restoring left a
// setting changed after the export as it was.
function settingsForBackup(syncData) {
  const names = SYNC_KEYS.filter(key => YTMLSSettings.spec(key).kind !== 'internal');
  return {...YTMLSSettings.defaults(...names), ...selectKeys(syncData, SYNC_KEYS)};
}

function setBusy(busy) {
  managerBusy = busy;
  exportButton.disabled = busy;
  importButton.disabled = busy;
  document.getElementById('deleteTracks').disabled = busy || selectedTracks.size === 0;
  document.getElementById('refreshTracks').disabled = busy;
  document.getElementById('trackFilter').disabled = busy;
  document.querySelectorAll('#savedTracks input').forEach(input => {
    input.disabled = busy;
  });
  document.getElementById('selectAllTracks').disabled = busy;
  if (!busy) globalThis.dispatchEvent?.(new Event('ytmls-backup-idle')); // for backup-view.js
}

exportButton.addEventListener('click', async () => {
  const exportStartedAt = Date.now();
  setBusy(true);
  showStatus('バックアップを作成しています…');
  try {
    await mutateData({action: 'migrateReadings'});
    const [syncData, localData] = await Promise.all([
      storageGet(chrome.storage.sync, SYNC_KEYS),
      storageGet(chrome.storage.local, LOCAL_KEYS)
    ]);
    const backup = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      extensionVersion: chrome.runtime.getManifest().version,
      sync: settingsForBackup(syncData),
      local: selectKeys(localData, LOCAL_KEYS)
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    // A short name with the local date (toISOString gave the UTC date: the day before, in Japan, until 9am).
    // The content still carries its format name, so any file name restores.
    const now = new Date();
    const two = n => String(n).padStart(2, '0');
    link.href = url;
    link.download = `歌詞シンクロ-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    // Download initiation is not proof that the user retained the file. Asked in the page, not with a
    // dialog: a dialog right after the download blocked the browser's own "save as" window, so it asked
    // whether the file was saved before it could be.
    showStatus(
      'バックアップのダウンロードを開始しました。保存できたら「保存できました」を押してください（お知らせの件数が0に戻ります）。',
      'success'
    );
    const saved = document.createElement('button');
    saved.type = 'button';
    saved.className = 'button';
    saved.textContent = '保存できました';
    saved.addEventListener('click', async () => {
      saved.disabled = true;
      try {
        await storageSet(chrome.storage.local, {ytmlsBackupExportStartedAt: exportStartedAt});
        showStatus('保存を確認しました。お知らせの件数を0に戻しました。', 'success');
      } catch (error) {
        saved.disabled = false;
        showStatus(`記録できませんでした: ${error.message}`, 'error');
      }
    });
    const actions = document.createElement('span');
    actions.className = 'status-actions';
    actions.append(saved);
    statusEl.append(actions);
  } catch (error) {
    showStatus(`書き出しに失敗しました: ${error.message}`, 'error');
  } finally {
    setBusy(false);
  }
});

importButton.addEventListener('click', () => {
  if (document.documentElement.classList.contains('is-in-popup')) {
    chrome.tabs.create({url: chrome.runtime.getURL('backup/backup.html')});
    return;
  }
  importFile.value = '';
  importFile.click();
});

importFile.addEventListener('change', async () => {
  const file = importFile.files && importFile.files[0];
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) {
    showStatus('バックアップファイルが大きすぎます。', 'error');
    return;
  }

  setBusy(true);
  showStatus('バックアップを確認しています…');
  try {
    const backup = JSON.parse(await file.text());
    if (!backup || backup.format !== BACKUP_FORMAT || backup.formatVersion !== BACKUP_VERSION) {
      throw new Error('この拡張機能のバックアップファイルではありません');
    }
    const syncData = selectKeys(backup.sync, SYNC_KEYS);
    const recovered = YTMLSBackupValidation.recoverLocal(selectKeys(backup.local, LOCAL_KEYS));
    const localData = recovered.data;
    const warning = recovered.skipped.length ? `不正な保存データ${recovered.skipped.length}件を除外します。` : '';
    YTMLSBackupValidation.sync(syncData);
    YTMLSBackupValidation.local(localData);
    if (!Object.keys(syncData).length && !Object.keys(localData).length) {
      throw new Error(
        '復元できる設定が含まれていません' +
          (recovered.skipped.length ? `（不正な${recovered.skipped.length}件を除外）` : '')
      );
    }
    const confirmation = recovered.skipped.length
      ? '設定と正常な曲のデータを復元します。除外した曲と、バックアップにない曲は、今のまま残します。'
      : '今の設定と曲のデータを、バックアップの内容で置き換えます。';
    const contents = await backupContents(backup.exportedAt ?? NaN, localData);
    if (
      !(await askConfirm({
        title: 'バックアップから復元しますか？',
        text: contents + warning + confirmation,
        action: '復元'
      }))
    ) {
      showStatus('復元をキャンセルしました。');
      return;
    }
    await restoreBackupData(syncData, localData, recovered.skipped.length > 0);
    restoredHere = true;
    await refreshSavedTracks();
    await showChanged(
      recovered.skipped.length
        ? `正常なデータを復元しました。不正な${recovered.skipped.length}件は除外し、既存データを保持しました。`
        : '復元しました。',
      statusEl
    );
  } catch (error) {
    showStatus(`復元に失敗しました: ${error.message}`, 'error');
  } finally {
    setBusy(false);
  }
});
