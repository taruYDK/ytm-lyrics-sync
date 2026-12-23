// All user-data mutations run in one service-worker queue, including other tabs.
const USER_DATA_KEYS = [
  'ytmlsTrackTimingOffsetsV174',
  'ytmlsManualSearchOverridesV190',
  'ytmlsLyricsEditsV199',
  'ytmlsPinnedLyricsV200',
  'ytmlsLocalLyricsV200',
  'ytmlsManualReadingsV256',
  'ytmlsTrackDisplayV280',
  'ytmlsBookmarksV310'
];
let userDataQueue = Promise.resolve();
// Undo records live in chrome.storage.session: the service worker is stopped after about 30 seconds
// idle, and a Map in memory lost them before their 60 seconds were up. (In memory only where there
// is no session storage.)
const UNDO_KEY = 'ytmlsUndoV1';
const undoMemory = {};
function undoRead() {
  const area = chrome.storage?.session;
  if (!area) return Promise.resolve({...undoMemory});
  return new Promise(resolve =>
    area.get(UNDO_KEY, data => resolve(chrome.runtime.lastError ? {} : {...(data?.[UNDO_KEY] || {})}))
  );
}
function undoWrite(records) {
  const area = chrome.storage?.session;
  if (!area) {
    for (const key of Object.keys(undoMemory)) delete undoMemory[key];
    Object.assign(undoMemory, records);
    return Promise.resolve();
  }
  return new Promise(resolve =>
    area.set({[UNDO_KEY]: records}, () => {
      void chrome.runtime.lastError;
      resolve();
    })
  );
}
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
  return JSON.stringify(entries, (_, value) =>
    isMap(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, value[key]])
        )
      : value
  );
}
const TIMING_KEY = 'ytmlsTrackTimingOffsetsV174';
const EDITS_KEY = 'ytmlsLyricsEditsV199';
const PINNED_KEY = 'ytmlsPinnedLyricsV200';
const LOCAL_KEY = 'ytmlsLocalLyricsV200';
const READINGS_KEY = 'ytmlsManualReadingsV256';
const READINGS_MIGRATED_KEY = 'ytmlsReadingsMigratedV262';
const UNSAFE_NAMES = ['__proto__', 'prototype', 'constructor'];
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
// The song a message is about, or null (a name that would reach an object's built-ins is no song).
const songId = message => {
  const id = String(message.videoId || '');
  return id && !UNSAFE_NAMES.includes(id) ? id : null;
};
const badAction = () => new Error('未対応の保存操作です。');
// The saved maps by key, copied one level deep so a song can be put in or taken out; a map that is
// missing or damaged counts as empty.
async function readMaps(keys) {
  const data = keys.length ? await localDataCall('get', keys) : {};
  return Object.fromEntries(keys.map(key => [key, isMap(data[key]) ? {...data[key]} : {}]));
}
// Saves the changed maps. With undo ({key, id, before}: what one song had) the reply holds a token
// that puts it back within a minute, if anything really changed.
async function saveMaps(changed, undo = null) {
  await localDataCall('set', changed);
  return {
    ok: true,
    data: changed,
    undoToken: undo ? await rememberUndo({...undo, after: changed[undo.key]?.[undo.id] ?? null}) : undefined
  };
}
const songCopy = (map, id) => JSON.parse(JSON.stringify(map[id] ?? null));
async function rememberUndo({key, id, before, after}) {
  if (JSON.stringify(before) === JSON.stringify(after)) return undefined;
  const records = await undoRead();
  for (const [token, item] of Object.entries(records)) if (Date.now() > item.expires) delete records[token];
  const tokens = Object.keys(records).sort((a, b) => records[a].expires - records[b].expires);
  while (tokens.length >= 30) delete records[tokens.shift()];
  // Unique without a counter (a counter in memory restarts with the service worker).
  const undoToken = `${Date.now()}:${crypto.randomUUID()}`;
  records[undoToken] = {key, id, before, after: readingSnapshot(after), expires: Date.now() + 60000};
  await undoWrite(records);
  return undoToken;
}

async function undoChange(message) {
  const records = await undoRead();
  // Only a record of its own (a name such as "constructor" must not find the object's built-ins).
  const token = String(message.token || '');
  const item = Object.hasOwn(records, token) ? records[token] : null;
  if (!item || Date.now() > item.expires) throw new Error('取り消しの有効期限が切れました。');
  const data = await localDataCall('get', [item.key]);
  const map = {...(data[item.key] || {})};
  // Compared field order aside (readingSnapshot): storage can give the fields back in another
  // order, and the same data then read as "changed since", and the undo was refused.
  if (readingSnapshot(map[item.id] ?? null) !== item.after) {
    throw new Error('保存後に変更されています。上書きを防ぐため取り消せません。');
  }
  if (item.before == null) delete map[item.id];
  else map[item.id] = item.before;
  await localDataCall('set', {[item.key]: map});
  delete records[token];
  await undoWrite(records);
  return {ok: true, data: {[item.key]: map}};
}

async function readReadings(message) {
  await migrateReadings();
  const data = await localDataCall('get', [READINGS_KEY]);
  return {ok: true, data: {entries: data[READINGS_KEY]?.[String(message.videoId || '')]?.entries || []}};
}

// Readings once had a storage key for each song; they move into the one map, once.
async function migrateReadings() {
  const done = {ok: true, data: {}};
  const marker = await localDataCall('get', [READINGS_MIGRATED_KEY]);
  if (marker[READINGS_MIGRATED_KEY] === true) return done;
  const all = await localDataCall('get', null);
  const map = {...(all[READINGS_KEY] || {})};
  const oldKeys = Object.keys(all).filter(key => key.startsWith('ytmls_manual_readings_') && Array.isArray(all[key]));
  const migratedKeys = [];
  for (const old of oldKeys) {
    const id = old.slice('ytmls_manual_readings_'.length);
    if (!id || UNSAFE_NAMES.includes(id)) continue;
    const {entries, rejected} = usableReadings(id, all[old]);
    if (!hasOwn(map, id) && entries.length) map[id] = {entries, updatedAt: Date.now()};
    // Preserve the original key when anything was rejected or newer data won.
    if (!rejected && JSON.stringify(map[id]?.entries || []) === JSON.stringify(all[old])) migratedKeys.push(old);
  }
  if (oldKeys.length) {
    YTMLSBackupValidation.local({[READINGS_KEY]: map});
    await localDataCall('set', {[READINGS_KEY]: map});
    if (migratedKeys.length) await localDataCall('remove', migratedKeys);
  }
  await localDataCall('set', {[READINGS_MIGRATED_KEY]: true});
  return done;
}
function usableReadings(id, saved) {
  const entries = [];
  let rejected = false;
  for (const entry of saved) {
    try {
      YTMLSBackupValidation.local({[READINGS_KEY]: {[id]: {entries: [entry]}}});
      if (entries.length >= 2000) rejected = true;
      else entries.push(entry);
    } catch {
      rejected = true;
    }
  }
  return {entries, rejected};
}

// 歌詞を早く・遅く: every point of the song's timing moves by 0.1 s, as far as all of them can (±20 s).
async function nudgeTiming(message) {
  const id = songId(message);
  if (!id) throw badAction();
  if (![100, -100].includes(message.deltaMs)) throw new Error('補正量が不正です。');
  const {[TIMING_KEY]: map} = await readMaps([TIMING_KEY]);
  const entry = map[id];
  const before = songCopy(map, id);
  const points = timingPoints(entry);
  const offsets = points.map(point => point.offsetMs);
  const delta = Math.max(-20000 - Math.min(...offsets), Math.min(20000 - Math.max(...offsets), message.deltaMs));
  if (!delta) return {ok: true, data: {[TIMING_KEY]: map}};
  for (const point of points) point.offsetMs += delta;
  if (points.length === 1 && points[0].offsetMs === 0) {
    delete map[id];
  } else {
    map[id] = {
      ...(isMap(entry) ? entry : {}),
      points,
      offsetMs: points[0].offsetMs,
      endOffsetMs: points[points.length - 1].offsetMs,
      title: String(message.title || entry?.title || ''),
      artist: String(message.artist || entry?.artist || ''),
      updatedAt: Date.now()
    };
    YTMLSBackupValidation.local({[TIMING_KEY]: {[id]: map[id]}});
  }
  return saveMaps({[TIMING_KEY]: map}, message.captureUndo ? {key: TIMING_KEY, id, before} : null);
}
// A saved timing (any version's shape) as points in order, the first at the start of the song.
function timingPoints(entry) {
  const clamp = value => Math.max(-20000, Math.min(20000, Math.round((Number(value) || 0) / 100) * 100));
  const byPosition = new Map();
  for (const point of Array.isArray(entry?.points) ? entry.points : []) {
    const raw = Number(point && (point.position ?? point.progress ?? point.ratio));
    if (!Number.isFinite(raw)) continue;
    const position = Math.max(0, Math.min(1, raw));
    if (position < 1) byPosition.set(Math.round(position * 1000000), {position, offsetMs: clamp(point?.offsetMs)});
  }
  const points = [...byPosition.values()].sort((a, b) => a.position - b.position);
  if (!points.length) points.push({position: 0, offsetMs: clamp(isMap(entry) ? entry.offsetMs : entry)});
  if (points[0].position > 0) points.unshift({position: 0, offsetMs: points[0].offsetMs});
  return points;
}

// What the backup page's last deletion or restore changed, so it can be undone within an hour: for each
// song's data and each setting, what it was and what it became. In session storage only (a deleted song
// is not kept on disk); one too big for it (10 MB) cannot be undone.
const BACKUP_UNDO_KEY = 'ytmlsBackupUndoV1';
const BACKUP_UNDO_MS = 60 * 60 * 1000;
function areaCall(area, method, value) {
  return new Promise((resolve, reject) => {
    chrome.storage[area][method](value, result => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
  });
}
const sameData = (a, b) => readingSnapshot(a ?? null) === readingSnapshot(b ?? null);
async function rememberBackupUndo(kind, before, after, settings, screen) {
  if (!chrome.storage.session) return;
  await areaCall('session', 'remove', BACKUP_UNDO_KEY);
  const local = [];
  for (const key of Object.keys(after)) {
    for (const id of new Set([...Object.keys(before[key]), ...Object.keys(after[key])])) {
      const change = {key, id, before: before[key][id] ?? null, after: after[key][id] ?? null};
      if (!sameData(change.before, change.after)) local.push(change);
    }
  }
  const changes = values =>
    Object.keys(values?.after || {})
      .map(key => ({key, before: values.before?.[key] ?? null, after: values.after[key]}))
      .filter(change => !sameData(change.before, change.after));
  const sync = changes(settings);
  const device = changes(screen);
  if (!local.length && !sync.length && !device.length) return;
  await areaCall('session', 'set', {[BACKUP_UNDO_KEY]: {kind, at: Date.now(), local, sync, device}});
}
async function readBackupUndo() {
  if (!chrome.storage.session) return null;
  const record = (await areaCall('session', 'get', BACKUP_UNDO_KEY))?.[BACKUP_UNDO_KEY];
  if (record && Date.now() - record.at > BACKUP_UNDO_MS) {
    await areaCall('session', 'remove', BACKUP_UNDO_KEY);
    return null;
  }
  return record || null;
}
async function backupUndoInfo() {
  const record = await readBackupUndo();
  return {
    ok: true,
    data: record && {kind: record.kind, at: record.at, songs: new Set(record.local.map(change => change.id)).size}
  };
}
// Only what is still as the deletion or the restore left it goes back: a song or setting changed since
// then keeps the newer one (kept: how many).
async function undoBackup() {
  const record = await readBackupUndo();
  if (!record) throw new Error('元に戻せる時間が過ぎました。');
  let kept = 0;
  const goesBack = (now, change) => {
    if (sameData(now, change.after)) return true;
    if (!sameData(now, change.before)) kept++;
    return false;
  };
  const maps = await readMaps([...new Set(record.local.map(change => change.key))]);
  for (const change of record.local) {
    if (!goesBack(maps[change.key][change.id], change)) continue;
    if (change.before === null) delete maps[change.key][change.id];
    else maps[change.key][change.id] = change.before;
  }
  if (record.local.length) await localDataCall('set', maps);
  // The settings: those kept in sync, and those of the screen, kept in local.
  for (const [area, changes] of [
    ['sync', record.sync],
    ['local', record.device || []]
  ]) {
    if (!changes.length) continue;
    const now = await areaCall(
      area,
      'get',
      changes.map(change => change.key)
    );
    const back = changes.filter(change => goesBack(now[change.key], change));
    const values = back.filter(change => change.before !== null).map(change => [change.key, change.before]);
    const absent = back.filter(change => change.before === null).map(change => change.key);
    if (values.length) await areaCall(area, 'set', Object.fromEntries(values));
    if (absent.length) await areaCall(area, 'remove', absent);
  }
  await areaCall('session', 'remove', BACKUP_UNDO_KEY);
  return {ok: true, data: {kind: record.kind, kept}};
}

async function restoreBackup(message) {
  YTMLSBackupValidation.local(message.data);
  const device = message.device || {};
  YTMLSBackupValidation.device(device);
  const before = await readMaps(USER_DATA_KEYS);
  const deviceKeys = Object.keys(device);
  const deviceBefore = deviceKeys.length ? await localDataCall('get', deviceKeys) : {};
  const changed = {};
  for (const key of USER_DATA_KEYS) {
    if (hasOwn(message.data || {}, key)) {
      if (!isMap(message.data[key])) throw new Error('保存データの形式が不正です。');
      changed[key] =
        message.merge === true
          ? {...(await localDataCall('get', [key]))[key], ...message.data[key]}
          : message.data[key];
    } else if (message.merge !== true) {
      // A full restore replaces everything: a category the backup does not have becomes empty.
      changed[key] = {};
    }
  }
  // The settings of the screen go in the same write as the songs: all of it is saved, or none.
  const saved = await saveMaps({...changed, ...device});
  const screen = {before: deviceBefore, after: device};
  await rememberBackupUndo('restore', before, changed, message.settings, screen).catch(() => {});
  return saved;
}

async function deleteTracks(message) {
  if (!Array.isArray(message.videoIds) || !message.videoIds.every(id => typeof id === 'string')) {
    throw new Error('曲IDが不正です。');
  }
  const maps = await readMaps(USER_DATA_KEYS);
  const before = Object.fromEntries(Object.entries(maps).map(([key, map]) => [key, {...map}]));
  for (const map of Object.values(maps)) for (const id of message.videoIds) delete map[id];
  const saved = await saveMaps(maps);
  await rememberBackupUndo('delete', before, maps).catch(() => {});
  return saved;
}

// Edits are kept by candidate; those of the user's own lyrics end with them. True when the song had edits.
function dropLocalEdits(edits, id) {
  const track = edits[id];
  if (!track?.candidates) return false;
  delete track.candidates[`local::${id}`];
  if (!Object.keys(track.candidates).length) delete edits[id];
  return true;
}

async function deleteLocalLyrics(message) {
  const id = songId(message);
  if (!id) throw badAction();
  const maps = await readMaps(USER_DATA_KEYS.slice(2));
  delete maps[LOCAL_KEY][id];
  if (maps[PINNED_KEY][id]?.candidateId === `local::${id}`) delete maps[PINNED_KEY][id];
  dropLocalEdits(maps[EDITS_KEY], id);
  return saveMaps(maps);
}

// One song's data under one key: put in its place, or taken away (entry null).
async function saveEntry(message) {
  const {key, entry} = message;
  const id = songId(message);
  if (!id || !USER_DATA_KEYS.includes(key)) throw badAction();
  const maps = await readMaps(key === LOCAL_KEY ? [key, EDITS_KEY] : [key]);
  const map = maps[key];
  const before = songCopy(map, id);
  if (
    key === READINGS_KEY &&
    'expectedEntries' in message &&
    readingSnapshot(map[id]?.entries || []) !== readingSnapshot(message.expectedEntries)
  ) {
    throw new Error('ほかの画面で読み仮名が更新されました。編集画面を開き直してください。');
  }
  if (entry == null) {
    delete map[id];
  } else {
    YTMLSBackupValidation.local({[key]: {[id]: entry}});
    if (!isMap(entry)) throw new Error('保存データの形式が不正です。');
    map[id] = entry;
  }
  const changed = {[key]: map};
  // New own lyrics: edits made to the old ones no longer fit.
  if (key === LOCAL_KEY && entry != null && dropLocalEdits(maps[EDITS_KEY], id)) changed[EDITS_KEY] = maps[EDITS_KEY];
  return saveMaps(changed, message.captureUndo && [TIMING_KEY, READINGS_KEY].includes(key) ? {key, id, before} : null);
}

// The user's changes to one candidate's lines (entry null: back to the lyrics as they came).
async function saveLyricsEdit(message) {
  const id = songId(message);
  const candidateId = String(message.candidateId || '');
  if (!id) throw badAction();
  if (!candidateId || UNSAFE_NAMES.includes(candidateId)) throw new Error('候補IDが不正です。');
  const {[EDITS_KEY]: map} = await readMaps([EDITS_KEY]);
  const before = songCopy(map, id);
  const track = map[id] || {candidates: {}};
  track.candidates = isMap(track.candidates) ? {...track.candidates} : {};
  if (message.entry == null) delete track.candidates[candidateId];
  else track.candidates[candidateId] = message.entry;
  track.updatedAt = Date.now();
  if (Object.keys(track.candidates).length) map[id] = track;
  else delete map[id];
  if (message.entry != null) YTMLSBackupValidation.local({[EDITS_KEY]: {[id]: track}});
  return saveMaps({[EDITS_KEY]: map}, message.captureUndo ? {key: EDITS_KEY, id, before} : null);
}

const USER_DATA_ACTIONS = new Map(
  Object.entries({
    undo: undoChange,
    backupUndoInfo,
    undoBackup,
    readReadings,
    migrateReadings,
    nudgeTiming,
    restore: restoreBackup,
    deleteTracks,
    deleteLocal: deleteLocalLyrics,
    entry: saveEntry,
    edit: saveLyricsEdit
  })
);
async function mutateUserData(message) {
  const action = USER_DATA_ACTIONS.get(message.action);
  if (!action) throw badAction();
  return action(message);
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'YTMLS_USER_DATA') return;
  if (sender.id !== chrome.runtime.id) {
    respond({ok: false, error: '許可されていない送信元です。'});
    return;
  }
  const operation = userDataQueue.then(() => mutateUserData(message));
  // One failed operation must not poison subsequent saves.
  userDataQueue = operation.catch(() => {});
  operation.then(respond, error =>
    respond({
      ok: false,
      error:
        message.action === 'restore'
          ? error.message
          : String(error.message).replace('バックアップの形式が不正です:', '保存する曲データの形式が不正です:')
    })
  );
  return true;
});

// Run once per worker startup; after removal, later startups only read this key.
userDataQueue = userDataQueue
  .then(async () => {
    const bytes = await localDataCall('getBytesInUse', ['ytmlsLyricsCacheV198']);
    if (bytes > 0) await localDataCall('remove', ['ytmlsLyricsCacheV198']);
  })
  .catch(() => {});
