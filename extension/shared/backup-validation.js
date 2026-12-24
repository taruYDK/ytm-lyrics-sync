// Shared by the backup page and the service worker. Validation never changes input.
globalThis.YTMLSBackupValidation = (() => {
  const map = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const fail = path => {
    throw new Error(`バックアップの形式が不正です: ${path}`);
  };
  const requireValue = (valid, path) => {
    if (!valid) fail(path);
  };
  function safeTree(value, path, depth = 0) {
    requireValue(depth <= 40, path);
    if (typeof value === 'number') requireValue(finite(value), path);
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      requireValue(!['__proto__', 'constructor', 'prototype'].includes(key), path + '.' + key);
      safeTree(child, path + '.' + key, depth + 1);
    }
  }
  function metadata(entry, path) {
    for (const key of ['title', 'artist', 'source']) {
      if (key in entry) requireValue(typeof entry[key] === 'string', path + '.' + key);
    }
    if ('updatedAt' in entry) requireValue(finite(entry.updatedAt) && entry.updatedAt >= 0, path + '.updatedAt');
  }
  function timing(value, path) {
    const offset = v => finite(v) && Math.abs(v) <= 20000;
    if (finite(value)) {
      requireValue(offset(value), path);
      return;
    } // Legacy scalar offsets.
    requireValue(map(value), path);
    metadata(value, path);
    for (const key of ['offsetMs', 'endOffsetMs']) if (key in value) requireValue(offset(value[key]), path + '.' + key);
    if ('points' in value) {
      requireValue(Array.isArray(value.points) && value.points.length > 0, path + '.points');
      for (const point of value.points) {
        requireValue(
          map(point) &&
            finite(point.position ?? point.progress ?? point.ratio) &&
            (point.position ?? point.progress ?? point.ratio) >= 0 &&
            (point.position ?? point.progress ?? point.ratio) <= 1 &&
            offset(point.offsetMs),
          path + '.points'
        );
      }
    } else {
      requireValue('offsetMs' in value, path + '.offsetMs');
    }
  }
  function result(value, path) {
    requireValue(map(value) && Array.isArray(value.lines) && value.lines.length > 0, path);
    const time = v => v == null || (finite(v) && v >= 0);
    for (const line of value.lines) {
      requireValue(map(line) && time(line.time) && time(line.end) && typeof line.text === 'string', path + '.lines');
      if ('words' in line) {
        requireValue(Array.isArray(line.words), path + '.words');
        for (const word of line.words) {
          requireValue(
            map(word) && typeof word.text === 'string' && finite(word.time) && word.time >= 0 && time(word.end),
            path + '.words'
          );
        }
      }
    }
    requireValue(
      value.lines.some(line => finite(line.time)),
      path + '.lines.time'
    );
    if ('syncLevel' in value) {
      requireValue(['none', 'line', 'word', 'syllable'].includes(value.syncLevel), path + '.syncLevel');
    }
  }
  const nonEmpty = value => typeof value === 'string' && value.length > 0;
  const textUpTo = (value, length) => typeof value === 'string' && value.length <= length;
  const count = value => Number.isInteger(value) && value >= 0;
  const listUpTo = (value, length, path) => requireValue(Array.isArray(value) && value.length <= length, path);
  function display(entry, path) {
    if ('settings' in entry) {
      requireValue(map(entry.settings), path + '.settings');
      for (const [field, value] of Object.entries(entry.settings)) {
        const known = ['fontSize', 'readingJapanese', 'readingEnglish', 'showTranslation', 'showRomaji'].includes(
          field
        );
        requireValue(
          known && (field === 'fontSize' ? finite(value) && value >= 10 && value <= 100 : typeof value === 'boolean'),
          path + '.settings.' + field
        );
      }
    }
    // Older v2.8.0 betas stored translations. Accept backups without rendering them.
    if ('translations' in entry) {
      listUpTo(entry.translations, 2000, path + '.translations');
      for (const row of entry.translations) {
        requireValue(
          map(row) &&
            textUpTo(row.text, 4000) &&
            textUpTo(row.translation, 4000) &&
            (!('occurrence' in row) || count(row.occurrence)),
          path + '.translations'
        );
      }
    }
  }
  function readings(entry, path) {
    listUpTo(entry.entries, 2000, path + '.entries');
    for (const r of entry.entries) {
      requireValue(
        map(r) &&
          textUpTo(r.text, 4000) &&
          textUpTo(r.reading, 1000) &&
          count(r.start) &&
          Number.isInteger(r.end) &&
          r.end > r.start &&
          r.end <= r.text.length,
        path + '.entries'
      );
      for (const field of ['lineIndex', 'occurrence']) {
        if (field in r) requireValue(count(r[field]), path + '.' + field);
      }
    }
  }
  function edits(entry, path) {
    requireValue(map(entry.candidates), path + '.candidates');
    for (const [id, edit] of Object.entries(entry.candidates)) {
      requireValue(
        id.length > 0 && map(edit) && map(edit.replacements) && count(edit.originalLineCount),
        path + '.candidates'
      );
      metadata(edit, path + '.candidates.' + id);
      for (const [index, text] of Object.entries(edit.replacements)) {
        requireValue(
          /^(0|[1-9]\d*)$/.test(index) && Number(index) < edit.originalLineCount && typeof text === 'string',
          path + '.replacements'
        );
      }
    }
  }
  function bookmarks(entry, path) {
    listUpTo(entry.entries, 500, path + '.entries');
    for (const mark of entry.entries) {
      requireValue(
        map(mark) && finite(mark.time) && mark.time >= 0 && mark.time <= 86400 && textUpTo(mark.text, 4000),
        path + '.entries'
      );
    }
  }
  function pinned(entry, path) {
    requireValue(nonEmpty(entry.candidateId), path + '.candidateId');
    result(entry.result, path + '.result');
  }
  // What one song's entry looks like, for each kind of saved data.
  const ENTRY_CHECKS = new Map(
    Object.entries({
      ytmlsManualSearchOverridesV190: (entry, path) =>
        requireValue(typeof entry.title === 'string' && typeof entry.artist === 'string', path),
      ytmlsLocalLyricsV200: (entry, path) =>
        requireValue(
          textUpTo(entry.rawLrc, 500000) && /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(entry.rawLrc),
          path + '.rawLrc'
        ),
      ytmlsBookmarksV310: bookmarks,
      ytmlsTrackDisplayV280: display,
      ytmlsManualReadingsV256: readings,
      ytmlsPinnedLyricsV200: pinned,
      ytmlsLyricsEditsV199: edits
    })
  );
  function local(data) {
    requireValue(map(data), 'local');
    safeTree(data, 'local');
    for (const [key, tracks] of Object.entries(data)) {
      requireValue(map(tracks), key);
      for (const [id, entry] of Object.entries(tracks)) {
        const path = key + '.' + id;
        requireValue(id.length > 0, path);
        if (key === 'ytmlsTrackTimingOffsetsV174') {
          timing(entry, path);
          continue;
        }
        requireValue(map(entry), path);
        metadata(entry, path);
        (ENTRY_CHECKS.get(key) || (() => fail(key)))(entry, path);
      }
    }
  }
  function sync(data) {
    requireValue(map(data), 'sync');
    safeTree(data, 'sync');
    // Every setting it holds must be a value this version could have saved (settings-schema.js); a name
    // it does not know is left out by the restore.
    for (const [key, value] of Object.entries(data)) requireValue(YTMLSSettings.valid(key, value) !== false, key);
  }
  // The settings of the screen (YTMLSSettings.DEVICE): each on or off.
  function device(data) {
    requireValue(map(data), 'device');
    for (const [key, value] of Object.entries(data)) {
      requireValue(
        (Object.hasOwn(YTMLSSettings.DEVICE, key) || YTMLSSettings.OLD_DEVICE.includes(key)) &&
          typeof value === 'boolean',
        'device.' + key
      );
    }
  }
  function recoverLocal(data) {
    requireValue(map(data), 'local');
    const clean = {};
    const skipped = [];
    for (const [key, tracks] of Object.entries(data)) {
      if (!map(tracks) || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        skipped.push(key);
        continue;
      }
      const accepted = {};
      for (const [id, entry] of Object.entries(tracks)) {
        try {
          local({[key]: {[id]: entry}});
          Object.defineProperty(accepted, id, {value: entry, enumerable: true, writable: true, configurable: true});
        } catch {
          skipped.push(key + '.' + id);
        }
      }
      // Keep explicitly empty valid maps for the usual complete restore.
      if (Object.keys(accepted).length || Object.keys(tracks).length === 0) clean[key] = accepted;
    }
    return {data: clean, skipped};
  }
  return {local, sync, device, recoverLocal};
})();
