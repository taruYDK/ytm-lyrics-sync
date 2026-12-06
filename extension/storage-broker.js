// All user-data mutations run in one service-worker queue, including other tabs.
const USER_DATA_KEYS = [
  'ytmlsTrackTimingOffsetsV174', 'ytmlsManualSearchOverridesV190',
  'ytmlsLyricsEditsV199', 'ytmlsPinnedLyricsV200', 'ytmlsLocalLyricsV200', 'ytmlsManualReadingsV256', 'ytmlsTrackDisplayV280', 'ytmlsBookmarksV310',
];
let userDataQueue = Promise.resolve();
const userUndo = new Map();
let undoSequence = 0;
const isMap = value => value && typeof value === 'object' && !Array.isArray(value);
function localDataCall(method, value) {
  return new Promise((resolve, reject) => {
    chrome.storage.local[method](value, result => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
  });
}
// Storage can return an object's fields in a different order after a write.
function readingSnapshot(entries) {
  return JSON.stringify(entries, (_, value) => isMap(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value);
}
const UNDO_SESSION_PREFIX = 'ytmlsUndo:';
function sessionArea() { try { return chrome.storage.session || null; } catch (_) { return null; } }
// Written before the answer goes back (the token is then really kept), and the old ones cleared.
function rememberUndoInSession(token, item) {
  const area = sessionArea();
  if (!area) return Promise.resolve();
  return new Promise(resolve => {
    try {
      area.get(null, all => {
        if (chrome.runtime.lastError) { resolve(); return; }
        // Expired ones go; at most 30 kept, like the ones in memory: the ones ending soonest go first.
        const entries = Object.entries(all || {}).filter(([k]) => k.startsWith(UNDO_SESSION_PREFIX));
        const stale = entries.filter(([, v]) => !v || Date.now() > v.expires).map(([k]) => k);
        const live = entries.filter(([k]) => !stale.includes(k)).sort((a, b) => (a[1].expires || 0) - (b[1].expires || 0)).map(([k]) => k);
        if (live.length >= 30) stale.push(...live.slice(0, live.length - 29));
        if (stale.length) area.remove(stale, () => void chrome.runtime.lastError);
        area.set({[UNDO_SESSION_PREFIX + token]: item}, () => { void chrome.runtime.lastError; resolve(); });
      });
    } catch (_) { resolve(); }
  });
}
function readUndoFromSession(token) {
  const area = sessionArea();
  if (!area || typeof token !== 'string') return Promise.resolve(null);
  return new Promise(resolve => {
    try { area.get(UNDO_SESSION_PREFIX + token, data => resolve(chrome.runtime.lastError ? null : data?.[UNDO_SESSION_PREFIX + token] || null)); }
    catch (_) { resolve(null); }
  });
}
function forgetUndoInSession(token) {
  const area = sessionArea();
  if (!area || typeof token !== 'string') return;
  try { area.remove(UNDO_SESSION_PREFIX + token, () => void chrome.runtime.lastError); } catch (_) {}
}
async function mutateUserData(message) {
  if (message.action === 'undo') {
    // The service worker may have been restarted since (it stops when idle): the token is kept in
    // session storage too, so the 60 seconds shown are the real limit.
    const item = userUndo.get(message.token) || await readUndoFromSession(message.token);
    if (!item || Date.now() > item.expires) throw new Error('取り消しの有効期限が切れました。');
    const data = await localDataCall('get', [item.key]);
    const map = {...(data[item.key] || {})};
    // Compared with the fields in a fixed order (storage can return them in another order).
    if (readingSnapshot(map[item.id] ?? null) !== readingSnapshot(JSON.parse(item.after))) throw new Error('保存後に変更されています。上書きを防ぐため取り消せません。');
    if (item.before == null) delete map[item.id]; else map[item.id] = item.before;
    await localDataCall('set', {[item.key]:map});
    userUndo.delete(message.token);
    forgetUndoInSession(message.token);
    return {ok:true,data:{[item.key]:map}};
  }
  if (message.action === 'readReadings') {
    try { await mutateUserData({action:'migrateReadings'}); } catch (_) {} // (readings are still read if the move fails)
    const data = await localDataCall('get', ['ytmlsManualReadingsV256']);
    return {ok:true,data:{entries:data.ytmlsManualReadingsV256?.[String(message.videoId || '')]?.entries || []}};
  }
  if (message.action === 'migrateReadings') {
    const marker = await localDataCall('get', ['ytmlsReadingsMigratedV262']);
    if (marker.ytmlsReadingsMigratedV262 === true) return {ok:true,data:{}};
    const all = await localDataCall('get', null);
    const key = 'ytmlsManualReadingsV256', map = {...(all[key] || {})};
    const oldKeys = Object.keys(all).filter(k => k.startsWith('ytmls_manual_readings_') && Array.isArray(all[k]));
    const migratedKeys = [];
    for (const old of oldKeys) {
      const id = old.slice('ytmls_manual_readings_'.length);
      if (!id || ['__proto__','constructor','prototype'].includes(id)) continue;
      const entries = [];
      let rejected = false;
      for (const entry of all[old]) {
        try {
          YTMLSBackupValidation.local({[key]:{[id]:{entries:[entry]}}});
          if (entries.length >= 2000) { rejected = true; continue; }
          entries.push(entry);
        } catch { rejected = true; }
      }
      if (!Object.prototype.hasOwnProperty.call(map,id) && entries.length) map[id] = {entries,updatedAt:Date.now()};
      // Preserve the original key when anything was rejected or newer data won.
      if (!rejected && JSON.stringify(map[id]?.entries || []) === JSON.stringify(all[old])) migratedKeys.push(old);
    }
    if (oldKeys.length) {
      // Each song checked on its own: one bad stored entry (of another song) used to fail the whole
      // move, every time. A song whose readings do not pass is left out of the new map (its old key
      // is kept).
      for (const id of Object.keys(map)) {
        try { YTMLSBackupValidation.local({[key]:{[id]:map[id]}}); }
        catch { delete map[id]; const old = 'ytmls_manual_readings_' + id; const at = migratedKeys.indexOf(old); if (at >= 0) migratedKeys.splice(at, 1); }
      }
      await localDataCall('set', {[key]:map});
      if (migratedKeys.length) await localDataCall('remove', migratedKeys);
    }
    await localDataCall('set', {ytmlsReadingsMigratedV262:true});
    return {ok:true,data:{}};
  }
  const keys = message.action === 'entry'
    ? (message.key === 'ytmlsLocalLyricsV200' ? [message.key, 'ytmlsLyricsEditsV199'] : USER_DATA_KEYS.filter(key => key === message.key))
    : message.action === 'nudgeTiming' ? ['ytmlsTrackTimingOffsetsV174']
    : message.action === 'edit' ? ['ytmlsLyricsEditsV199']
    : message.action === 'deleteLocal' ? USER_DATA_KEYS.slice(2)
    : message.action === 'restore' ? [] : USER_DATA_KEYS;
  const data = keys.length ? await localDataCall('get', keys) : {};
  const next = Object.fromEntries(USER_DATA_KEYS.map(key => [key, isMap(data[key]) ? { ...data[key] } : {}]));
  const changed = {};
  const undoKey = message.action === 'edit' ? 'ytmlsLyricsEditsV199'
    : message.action === 'nudgeTiming' ? 'ytmlsTrackTimingOffsetsV174'
    : message.action === 'entry' && ['ytmlsTrackTimingOffsetsV174','ytmlsManualReadingsV256'].includes(message.key) ? message.key : null;
  const before = undoKey ? JSON.parse(JSON.stringify(data[undoKey]?.[String(message.videoId || '')] ?? null)) : null;
  const id = String(message.videoId || '');
  const safeId = id && !['__proto__', 'prototype', 'constructor'].includes(id);
  if (message.action === 'nudgeTiming' && safeId) {
    if (![100, -100].includes(message.deltaMs)) throw new Error('補正量が不正です。');
    const key = 'ytmlsTrackTimingOffsetsV174';
    const entry = next[key][id];
    const clamp = value => Math.max(-20000, Math.min(20000, Math.round((Number(value) || 0) / 100) * 100));
    const byPosition = new Map();
    for (const point of (Array.isArray(entry?.points) ? entry.points : [])) {
      const raw = Number(point && (point.position ?? point.progress ?? point.ratio));
      if (!Number.isFinite(raw)) continue;
      const position = Math.max(0, Math.min(1, raw));
      if (position >= 1) continue;
      byPosition.set(Math.round(position * 1000000), { position, offsetMs: clamp(point?.offsetMs) });
    }
    const points = [...byPosition.values()].sort((a,b) => a.position - b.position);
    if (!points.length) points.push({ position: 0, offsetMs: clamp(isMap(entry) ? entry.offsetMs : entry) });
    if (points[0].position > 0) points.unshift({ position: 0, offsetMs: points[0].offsetMs });
    const offsets = points.map(point => point.offsetMs);
    const delta = Math.max(-20000 - Math.min(...offsets), Math.min(20000 - Math.max(...offsets), message.deltaMs));
    if (!delta) return { ok: true, data: { [key]: next[key] } };
    for (const point of points) point.offsetMs += delta;
    if (points.length === 1 && points[0].offsetMs === 0) delete next[key][id];
    else next[key][id] = {
      ...(isMap(entry) ? entry : {}), points, offsetMs: points[0].offsetMs,
      endOffsetMs: points[points.length - 1].offsetMs,
      title: String(message.title || entry?.title || ''), artist: String(message.artist || entry?.artist || ''), updatedAt: Date.now(),
    };
    if (Object.prototype.hasOwnProperty.call(next[key],id)) YTMLSBackupValidation.local({[key]:{[id]:next[key][id]}});
    changed[key] = next[key];
  } else if (message.action === 'restore') {
    YTMLSBackupValidation.local(message.data);
    for (const key of USER_DATA_KEYS) {
      if (Object.prototype.hasOwnProperty.call(message.data || {}, key)) {
        if (!isMap(message.data[key])) throw new Error('保存データの形式が不正です。');
        // Merging: a stored value that is not a map is not spread in (it would add index keys).
        const stored = message.merge === true ? (await localDataCall('get', [key]))[key] : null;
        changed[key] = message.merge === true ? {...(isMap(stored) ? stored : {}), ...message.data[key]} : message.data[key];
      } else if (message.merge !== true) {
        // A full restore replaces everything: a category the backup does not have becomes empty.
        changed[key] = {};
      }
    }
  } else if (message.action === 'deleteTracks') {
    if (!Array.isArray(message.videoIds) || !message.videoIds.every(v => typeof v === 'string' && v && !['__proto__', 'prototype', 'constructor'].includes(v))) throw new Error('曲IDが不正です。');
    for (const key of USER_DATA_KEYS) {
      for (const trackId of message.videoIds) delete next[key][trackId];
      changed[key] = next[key];
    }
  } else if (message.action === 'deleteLocal' && safeId) {
    delete next.ytmlsLocalLyricsV200[id];
    if (next.ytmlsPinnedLyricsV200[id]?.candidateId === `local::${id}`) delete next.ytmlsPinnedLyricsV200[id];
    const track = next.ytmlsLyricsEditsV199[id];
    if (track?.candidates) {
      delete track.candidates[`local::${id}`];
      if (!Object.keys(track.candidates).length) delete next.ytmlsLyricsEditsV199[id];
    }
    for (const key of USER_DATA_KEYS.slice(2)) changed[key] = next[key];
  } else if (message.action === 'entry' && safeId && USER_DATA_KEYS.includes(message.key)) {
    if (message.key === 'ytmlsManualReadingsV256' && 'expectedEntries' in message &&
        readingSnapshot(next[message.key][id]?.entries || []) !== readingSnapshot(message.expectedEntries)) {
      throw new Error('ほかの画面で読み仮名が更新されました。編集画面を開き直してください。');
    }
    if (message.entry != null) YTMLSBackupValidation.local({[message.key]:{[id]:message.entry}});
    if (message.entry == null) delete next[message.key][id];
    else {
      if (!isMap(message.entry)) throw new Error('保存データの形式が不正です。');
      next[message.key][id] = message.entry;
    }
    changed[message.key] = next[message.key];
    if (message.key === 'ytmlsLocalLyricsV200' && message.entry != null) {
      const track = next.ytmlsLyricsEditsV199[id];
      if (track?.candidates) {
        delete track.candidates[`local::${id}`];
        if (!Object.keys(track.candidates).length) delete next.ytmlsLyricsEditsV199[id];
        changed.ytmlsLyricsEditsV199 = next.ytmlsLyricsEditsV199;
      }
    }
  } else if (message.action === 'edit' && safeId) {
    const candidateId = String(message.candidateId || '');
    if (!candidateId || ['__proto__', 'prototype', 'constructor'].includes(candidateId)) throw new Error('候補IDが不正です。');
    const track = next.ytmlsLyricsEditsV199[id] || { candidates: {} };
    track.candidates = isMap(track.candidates) ? { ...track.candidates } : {};
    if (message.entry == null) delete track.candidates[candidateId];
    else track.candidates[candidateId] = message.entry;
    track.updatedAt = Date.now();
    if (Object.keys(track.candidates).length) next.ytmlsLyricsEditsV199[id] = track;
    else delete next.ytmlsLyricsEditsV199[id];
    if (message.entry != null) YTMLSBackupValidation.local({ytmlsLyricsEditsV199:{[id]:track}});
    changed.ytmlsLyricsEditsV199 = next.ytmlsLyricsEditsV199;
  } else throw new Error('未対応の保存操作です。');
  await localDataCall('set', changed);
  let undoToken;
  if (undoKey && message.captureUndo && JSON.stringify(before) !== JSON.stringify(changed[undoKey]?.[id] ?? null)) {
    for (const [token,item] of userUndo) if (Date.now() > item.expires) userUndo.delete(token);
    while (userUndo.size >= 30) userUndo.delete(userUndo.keys().next().value);
    undoToken = String(++undoSequence) + ':' + Date.now();
    const undoItem = {key:undoKey,id,before,after:JSON.stringify(changed[undoKey]?.[id] ?? null),expires:Date.now()+60000};
    userUndo.set(undoToken, undoItem);
    await rememberUndoInSession(undoToken, undoItem);
  }
  return { ok: true, data: changed, undoToken };
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'YTMLS_USER_DATA') return;
  if (sender.id !== chrome.runtime.id) { respond({ ok: false, error: '許可されていない送信元です。' }); return; }
  const operation = userDataQueue.then(() => mutateUserData(message));
  // One failed operation must not poison subsequent saves.
  userDataQueue = operation.catch(() => {});
  operation.then(respond, error => respond({ ok: false, error: message.action === 'restore' ? error.message : String(error.message).replace('バックアップの形式が不正です:', '保存する曲データの形式が不正です:') }));
  return true;
});

// Run once per worker startup; after removal, later startups only read this key.
userDataQueue = userDataQueue.then(async () => {
  const bytes = await localDataCall('getBytesInUse', ['ytmlsLyricsCacheV198']);
  if (bytes > 0) await localDataCall('remove', ['ytmlsLyricsCacheV198']);
}).catch(() => {});
