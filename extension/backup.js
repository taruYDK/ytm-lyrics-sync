const exportButton = document.getElementById("exportButton");
const importButton = document.getElementById("importButton");
const importFile = document.getElementById("importFile");
const statusEl = document.getElementById("status");

const BACKUP_FORMAT = "ytm-lyrics-sync-backup";
const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
const SYNC_KEYS = [
  "enabled",
  "fontSize",
  "readingJapanese",
  "readingEnglish",
  "focusFade",
  "trackingEnabled",
  "trackingPosition",
  "manualScrollReturnMs",
  "autoLyricsOnIdle",
  "wordTrackingStyle",
  "wordGlow",
  "prefetchNextLyrics",
  "providerOrder",
  "providerEnabled",
  "uiVersion",
  "backupReminderThreshold",
  "fullscreenAlign",
  "englishReadingOverrides",
];
const LOCAL_KEYS = [
  "ytmlsTrackTimingOffsetsV174",
  "ytmlsManualSearchOverridesV190",
  "ytmlsLyricsEditsV199",
  "ytmlsPinnedLyricsV200",
  "ytmlsLocalLyricsV200", "ytmlsManualReadingsV256", "ytmlsTrackDisplayV280", "ytmlsBookmarksV310",
];

function storageGet(area, keys) {
  return new Promise((resolve, reject) => {
    area.get(keys, (data) => {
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
    // A full restore always runs, so categories missing from the backup are cleared too.
    if (Object.keys(localData).length || !partial) await mutateData({action:"restore",data:localData,merge:partial});
  } catch (error) {
    // The answer was lost but the songs' data did arrive (the service worker stopped after writing):
    // nothing is undone, and it counts as restored.
    if (await localRestoreLanded(localData, partial)) return;
    if (keys.length) {
      try {
        // Only settings that still hold what this restore wrote are put back (one changed meanwhile, on
        // another screen or device, is left as it is now).
        const now = await storageGet(chrome.storage.sync, keys);
        const untouched = keys.filter(key => JSON.stringify(now[key]) === JSON.stringify(syncData[key]));
        const saved = selectKeys(before, untouched);
        if (Object.keys(saved).length) await storageSet(chrome.storage.sync, saved);
        const absent = untouched.filter(key => !Object.prototype.hasOwnProperty.call(before, key));
        if (absent.length) await new Promise((resolve,reject) => chrome.storage.sync.remove(absent, () => {
          const failure = chrome.runtime.lastError;
          if (failure) reject(new Error(failure.message)); else resolve();
        }));
      } catch (rollbackError) {
        throw new Error(error.message + "。設定の巻き戻しにも失敗しました：" + rollbackError.message + "。バックアップから再度復元してください。");
      }
    }
    throw error;
  }
}

async function localRestoreLanded(localData, partial) {
  try {
    const keys = Object.keys(localData || {});
    if (!keys.length) return false;
    const now = await storageGet(chrome.storage.local, keys);
    // Every key holds at least what the backup had (a merge may hold more).
    return keys.every(key => {
      const wanted = localData[key] || {}, have = now[key] || {};
      return Object.keys(wanted).every(id => JSON.stringify(have[id]) === JSON.stringify(wanted[id])) && (partial || Object.keys(have).length === Object.keys(wanted).length);
    });
  } catch (_) { return false; }
}

function selectKeys(value, allowedKeys) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(
    allowedKeys
      .filter((key) => Object.prototype.hasOwnProperty.call(source, key))
      .map((key) => [key, source[key]])
  );
}

function showStatus(message, type = "") {
  statusEl.textContent = message;
  statusEl.className = type;
}

function setBusy(busy) {
  managerBusy = busy;
  exportButton.disabled = busy;
  importButton.disabled = busy;
  document.getElementById("deleteTracks").disabled = busy || selectedTracks.size === 0;
  document.getElementById("refreshTracks").disabled = busy;
  document.getElementById("trackFilter").disabled = busy;
  document.querySelectorAll("#savedTracks input").forEach(input => { input.disabled = busy; });
  document.getElementById("selectAllTracks").disabled = busy;
}

exportButton.addEventListener("click", async () => {
  const exportStartedAt = Date.now();
  setBusy(true);
  showStatus("バックアップを作成しています…");
  try {
    try { await mutateData({action:"migrateReadings"}); } catch (_) {} // (a failed move must not stop the export)
    const [syncData, localData] = await Promise.all([
      storageGet(chrome.storage.sync, SYNC_KEYS),
      storageGet(chrome.storage.local, LOCAL_KEYS),
    ]);
    const backup = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      extensionVersion: chrome.runtime.getManifest().version,
      sync: selectKeys(syncData, SYNC_KEYS),
      local: selectKeys(localData, LOCAL_KEYS),
    };
    // Pretty-printed when it fits, compact otherwise; past the size a restore accepts, the person is
    // told before a file that could not be restored is made.
    let text = JSON.stringify(backup, null, 2);
    if (text.length > MAX_BACKUP_BYTES) text = JSON.stringify(backup);
    const blob = new Blob([text], { type: "application/json" });
    if (blob.size > MAX_BACKUP_BYTES && !window.confirm("保存データが大きすぎるため、このバックアップは復元できない大きさになります（64MB超）。保存データの管理で不要な曲を消してから書き出すことをおすすめします。このまま書き出しますか？")) { showStatus("書き出しを取りやめました。"); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `ytm-lyrics-sync-backup-${day}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    // Download initiation is not proof that the user retained the file.
    if (window.confirm("バックアップファイルが保存されたことを確認できましたか？\n確認できた場合、バックアップ通知の件数をリセットします。")) {
      await storageSet(chrome.storage.local, { ytmlsBackupExportStartedAt: exportStartedAt });
    }
    showStatus("バックアップのダウンロードを開始しました。保存先をご確認ください。", "success");
  } catch (error) {
    showStatus(`書き出しに失敗しました: ${error.message}`, "error");
  } finally {
    setBusy(false);
  }
});

importButton.addEventListener("click", () => {
  importFile.value = "";
  importFile.click();
});

importFile.addEventListener("change", async () => {
  const file = importFile.files && importFile.files[0];
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) {
    showStatus("バックアップファイルが大きすぎます。", "error");
    return;
  }

  setBusy(true);
  showStatus("バックアップを確認しています…");
  try {
    const backup = JSON.parse(await file.text());
    if (!backup || backup.format !== BACKUP_FORMAT || backup.formatVersion !== BACKUP_VERSION) {
      throw new Error("この拡張機能のバックアップファイルではありません");
    }
    const syncData = selectKeys(backup.sync, SYNC_KEYS);
    const recovered = YTMLSBackupValidation.recoverLocal(selectKeys(backup.local, LOCAL_KEYS));
    const localData = recovered.data;
    // Which ones (the first few), so the user can tell what was left out.
    const skippedNames = recovered.skipped.slice(0, 5).join("、") + (recovered.skipped.length > 5 ? " ほか" : "");
    const warning = recovered.skipped.length ? `不正な保存データ${recovered.skipped.length}件を除外します（${skippedNames}）。既存の曲データは保持します。\n` : "";
    YTMLSBackupValidation.sync(syncData);
    YTMLSBackupValidation.local(localData);
    if (!Object.keys(syncData).length && !Object.keys(localData).length) {
      throw new Error("復元できる設定が含まれていません" + (recovered.skipped.length ? `（不正な${recovered.skipped.length}件を除外）` : ""));
    }
    const confirmation = recovered.skipped.length
      ? "共通設定と正常な曲データを復元します。同じ曲の正常データは更新し、除外された曲やバックアップにない曲は残します。続けますか？"
      : "現在の設定と保存済み歌詞データをバックアップの内容で上書きします。復元しますか？";
    if (!window.confirm(warning + confirmation)) {
      showStatus("復元をキャンセルしました。");
      return;
    }
    await restoreBackupData(syncData, localData, recovered.skipped.length > 0);
    await refreshSavedTracks();
    showStatus((recovered.skipped.length ? `正常なデータを復元しました。不正な${recovered.skipped.length}件は除外し、既存データを保持しました。` : "復元しました。") + "YouTube Musicのタブを再読み込みしてください。", "success");
  } catch (error) {
    showStatus(`復元に失敗しました: ${error.message}`, "error");
  } finally {
    setBusy(false);
  }
});
