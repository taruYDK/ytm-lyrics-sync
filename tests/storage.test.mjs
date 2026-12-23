import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
function harness() {
  let handler;
  let fail = false;
  const store = {};
  const removals = [];
  const chrome = {
    runtime: {
      id: 'self',
      onMessage: {
        addListener: fn => {
          handler = fn;
        }
      }
    },
    storage: {
      local: {
        get(keys, cb) {
          const snapshot = Object.fromEntries(
            (keys || Object.keys(store)).filter(k => k in store).map(k => [k, structuredClone(store[k])])
          );
          setTimeout(() => cb(snapshot), 1);
        },
        getBytesInUse(keys, cb) {
          cb(keys.reduce((n, key) => n + (key in store ? JSON.stringify(store[key]).length + key.length : 0), 0));
        },
        remove(keys, cb) {
          removals.push([...keys]);
          for (const key of keys) delete store[key];
          cb();
        },
        set(data, cb) {
          setTimeout(() => {
            if (fail) {
              fail = false;
              chrome.runtime.lastError = {message: 'quota'};
              cb();
              delete chrome.runtime.lastError;
            } else {
              Object.assign(store, structuredClone(data));
              cb();
            }
          }, 1);
        }
      }
    }
  };
  const context = vm.createContext({chrome, crypto});
  vm.runInContext(readFileSync(new URL('../extension/shared/settings-schema.js', import.meta.url), 'utf8'), context);
  vm.runInContext(readFileSync(new URL('../extension/shared/backup-validation.js', import.meta.url), 'utf8'), context);
  vm.runInContext(readFileSync(new URL('../extension/background/storage-broker.js', import.meta.url), 'utf8'), context);
  return {
    chrome,
    store,
    removals,
    failNext: () => {
      fail = true;
    },
    send: payload => new Promise(resolve => handler({type: 'YTMLS_USER_DATA', ...payload}, {id: 'self'}, resolve))
  };
}
test('storage: concurrent requests preserve separate songs and last-request order', async () => {
  const h = harness();
  const key = 'ytmlsPinnedLyricsV200';
  const results = await Promise.all(
    Array.from({length: 20}, (_, i) =>
      h.send({
        action: 'entry',
        key,
        videoId: 'song' + i,
        entry: {candidateId: 'A', result: {lines: [{time: 0, text: 'a'}]}}
      })
    )
  );
  assert(results.every(r => r.ok));
  assert.equal(Object.keys(h.store[key]).length, 20);
  await Promise.all(
    ['A', 'B', 'C'].map(candidateId =>
      h.send({action: 'entry', key, videoId: 'same', entry: {candidateId, result: {lines: [{time: 0, text: 'a'}]}}})
    )
  );
  assert.equal(h.store[key].same.candidateId, 'C');
});
test('storage: failed write does not poison queue; deleting one song does not remove others', async () => {
  const h = harness();
  const key = 'ytmlsLocalLyricsV200';
  h.failNext();
  assert.equal((await h.send({action: 'entry', key, videoId: 'fail', entry: {rawLrc: '[00:00]x'}})).ok, false);
  await h.send({action: 'entry', key, videoId: 'keep', entry: {rawLrc: '[00:00]x'}});
  await h.send({action: 'entry', key, videoId: 'delete', entry: {rawLrc: '[00:00]x'}});
  await h.send({action: 'deleteTracks', videoIds: ['delete']});
  assert(h.store[key].keep);
  assert(!h.store[key].delete);
  assert(!h.store[key].fail);
});
test('storage: user corrections are not evicted by count', async () => {
  const h = harness();
  const key = 'ytmlsTrackTimingOffsetsV174';
  h.store[key] = Object.fromEntries(Array.from({length: 501}, (_, i) => ['song' + i, {offsetMs: i}]));
  await h.send({action: 'entry', key, videoId: 'new', entry: {offsetMs: 1}});
  assert.equal(Object.keys(h.store[key]).length, 502);
});

test('timing nudge: concurrent increments use committed values and preserve curve', async () => {
  const h = harness();
  const key = 'ytmlsTrackTimingOffsetsV174';
  h.store[key] = {
    song: {
      points: [
        {position: 0, offsetMs: 0},
        {position: 0.5, offsetMs: 500}
      ]
    }
  };
  const results = await Promise.all(
    Array.from({length: 10}, () => h.send({action: 'nudgeTiming', videoId: 'song', deltaMs: 100}))
  );
  assert(results.every(r => r.ok));
  assert.deepEqual(
    h.store[key].song.points.map(p => p.offsetMs),
    [1000, 1500]
  );
  await h.send({action: 'nudgeTiming', videoId: 'song', deltaMs: -100});
  assert.deepEqual(
    h.store[key].song.points.map(p => p.offsetMs),
    [900, 1400]
  );
});
test('timing nudge: limits, failed saves, other songs and reset to zero', async () => {
  const h = harness();
  const key = 'ytmlsTrackTimingOffsetsV174';
  h.store[key] = {
    limit: {
      points: [
        {position: 0, offsetMs: 19900},
        {position: 0.5, offsetMs: 20000}
      ]
    },
    keep: {offsetMs: 300}
  };
  await h.send({action: 'nudgeTiming', videoId: 'limit', deltaMs: 100});
  assert.deepEqual(
    h.store[key].limit.points.map(p => p.offsetMs),
    [19900, 20000]
  );
  h.failNext();
  assert.equal((await h.send({action: 'nudgeTiming', videoId: 'new', deltaMs: 100})).ok, false);
  assert(!h.store[key].new);
  await h.send({action: 'nudgeTiming', videoId: 'new', deltaMs: 100});
  assert.equal(h.store[key].new.offsetMs, 100);
  await h.send({action: 'nudgeTiming', videoId: 'new', deltaMs: -100});
  assert(!h.store[key].new);
  assert.equal(h.store[key].keep.offsetMs, 300);
  assert.equal((await h.send({action: 'nudgeTiming', videoId: 'keep', deltaMs: Infinity})).ok, false);
});

test('restore: valid current and legacy entries restore without mutation', async () => {
  const h = harness();
  const data = {
    ytmlsTrackTimingOffsetsV174: {
      legacy: 100,
      song: {
        points: [
          {position: 0, offsetMs: -100},
          {position: 0.5, offsetMs: 500}
        ]
      }
    },
    ytmlsManualSearchOverridesV190: {song: {title: 'title', artist: 'artist'}},
    ytmlsLyricsEditsV199: {song: {candidates: {candidate: {originalLineCount: 2, replacements: {0: 'edited', 1: ''}}}}},
    ytmlsPinnedLyricsV200: {
      song: {
        candidateId: 'candidate',
        result: {
          syncLevel: 'word',
          lines: [{time: 0, end: null, text: 'hello', words: [{time: 0, end: 1, text: 'hello'}]}]
        }
      }
    },
    ytmlsLocalLyricsV200: {song: {rawLrc: '[00:00.00]hello'}}
  };
  const before = structuredClone(data);
  assert.equal((await h.send({action: 'restore', data})).ok, true);
  for (const [key, value] of Object.entries(h.store)) assert.deepEqual(value, key in data ? data[key] : {}, key);
  assert.deepEqual(data, before);
});
test('restore: a full restore empties categories the backup does not have; a partial one keeps them', async () => {
  const full = harness();
  full.store.ytmlsManualReadingsV256 = {old: {entries: []}};
  assert.equal(
    (await full.send({action: 'restore', data: {ytmlsLocalLyricsV200: {song: {rawLrc: '[00:00.00]a'}}}})).ok,
    true
  );
  assert.deepEqual(full.store.ytmlsManualReadingsV256, {});
  const partial = harness();
  partial.store.ytmlsManualReadingsV256 = {old: {entries: []}};
  assert.equal(
    (
      await partial.send({
        action: 'restore',
        merge: true,
        data: {ytmlsLocalLyricsV200: {song: {rawLrc: '[00:00.00]a'}}}
      })
    ).ok,
    true
  );
  assert.deepEqual(partial.store.ytmlsManualReadingsV256, {old: {entries: []}});
});
test('restore: malformed entries reject the whole operation and preserve existing data', async () => {
  const h = harness();
  h.store.ytmlsLocalLyricsV200 = {keep: {rawLrc: '[00:00]keep'}};
  const before = structuredClone(h.store);
  const invalid = [
    {ytmlsTrackTimingOffsetsV174: {song: {points: [{position: 2, offsetMs: 100}]}}},
    {ytmlsTrackTimingOffsetsV174: {song: {offsetMs: 'invalid'}}},
    {ytmlsPinnedLyricsV200: {song: {candidateId: 'x', result: {lines: [null]}}}},
    {ytmlsLyricsEditsV199: {song: {candidates: {x: {originalLineCount: 1, replacements: {2: 'invalid'}}}}}},
    {ytmlsManualSearchOverridesV190: {song: {title: 123, artist: 'a'}}},
    {ytmlsLocalLyricsV200: {song: {rawLrc: 42}}},
    JSON.parse('{"ytmlsLocalLyricsV200":{"__proto__":{"rawLrc":"[00:00]bad"}}}')
  ];
  for (const bad of invalid) {
    const result = await h.send({
      action: 'restore',
      data: {ytmlsLocalLyricsV200: {new: {rawLrc: '[00:00]new'}}, ...bad}
    });
    assert.equal(result.ok, false);
    assert.deepEqual(h.store, before);
  }
  assert.equal(
    (await h.send({action: 'entry', key: 'ytmlsLocalLyricsV200', videoId: 'next', entry: {rawLrc: '[00:00]ok'}})).ok,
    true
  );
});

test('manual readings: migration, restore validation and track deletion include readings', async () => {
  const h = harness();
  const key = 'ytmlsManualReadingsV256';
  const entries = [{text: '君', start: 0, end: 1, lineIndex: 0, reading: 'きみ'}];
  h.store.ytmls_manual_readings_song = entries;
  assert.equal((await h.send({action: 'migrateReadings'})).ok, true);
  assert.deepEqual(h.store[key].song.entries, entries);
  assert.equal(h.store.ytmls_manual_readings_song, undefined);
  const backup = structuredClone(h.store[key]);
  await h.send({action: 'deleteTracks', videoIds: ['song']});
  assert(!h.store[key].song);
  assert.equal((await h.send({action: 'restore', data: {[key]: backup}})).ok, true);
  assert.deepEqual(h.store[key].song.entries, entries);
  assert.equal(
    (await h.send({action: 'restore', data: {[key]: {bad: {entries: [{text: 'x', start: 0, end: 99, reading: 'y'}]}}}}))
      .ok,
    false
  );
  assert.deepEqual(h.store[key].song.entries, entries);
});

test('manual readings: failed migration retains legacy data for retry', async () => {
  const h = harness();
  const entries = [{text: '君', start: 0, end: 1, reading: 'きみ'}];
  h.store.ytmls_manual_readings_song = entries;
  h.failNext();
  assert.equal((await h.send({action: 'migrateReadings'})).ok, false);
  assert.deepEqual(h.store.ytmls_manual_readings_song, entries);
  assert.equal((await h.send({action: 'migrateReadings'})).ok, true);
  assert.deepEqual(h.store.ytmlsManualReadingsV256.song.entries, entries);
});

test('manual readings: migration marker prevents full reads and replies contain only requested song', async () => {
  const h = harness();
  h.store.ytmlsReadingsMigratedV262 = true;
  h.store.ytmlsManualReadingsV256 = {a: {entries: [{text: 'a'}]}, b: {entries: [{text: 'b'}]}};
  Object.defineProperty(h.store, 'privateCache', {
    enumerable: true,
    get() {
      throw Error('full storage read');
    }
  });
  const r = await h.send({action: 'readReadings', videoId: 'a'});
  assert.equal(r.ok, true);
  assert.deepEqual(structuredClone(r.data), {entries: [{text: 'a'}]});
});

test('undo: lyrics edits restore prior values without affecting another song', async () => {
  const h = harness();
  const key = 'ytmlsLyricsEditsV199';
  const save = (id, text) =>
    h.send({
      action: 'edit',
      videoId: id,
      candidateId: 'a',
      entry: {originalLineCount: 1, replacements: {0: text}},
      captureUndo: true
    });
  await save('song', 'before');
  const result = await save('song', 'after');
  await save('other', 'keep');
  assert(result.undoToken);
  assert.equal((await h.send({action: 'undo', token: result.undoToken})).ok, true);
  assert.equal(h.store[key].song.candidates.a.replacements[0], 'before');
  assert.equal(h.store[key].other.candidates.a.replacements[0], 'keep');
  assert.equal((await h.send({action: 'undo', token: result.undoToken})).ok, false);
});
test('undo: rejects later saves and retains token after storage failure', async () => {
  const h = harness();
  const key = 'ytmlsTrackTimingOffsetsV174';
  const first = await h.send({action: 'entry', key, videoId: 'song', entry: {offsetMs: 100}, captureUndo: true});
  h.failNext();
  assert.equal((await h.send({action: 'undo', token: first.undoToken})).ok, false);
  assert.equal((await h.send({action: 'undo', token: first.undoToken})).ok, true);
  assert.equal(h.store[key].song, undefined);
  const second = await h.send({action: 'nudgeTiming', videoId: 'song', deltaMs: 100, captureUndo: true});
  await h.send({action: 'nudgeTiming', videoId: 'song', deltaMs: 100});
  assert.equal((await h.send({action: 'undo', token: second.undoToken})).ok, false);
  assert.equal(h.store[key].song.offsetMs, 200);
});
test('undo: manual readings can be restored after reset', async () => {
  const h = harness();
  const key = 'ytmlsManualReadingsV256';
  const entry = {entries: [{text: '今日', start: 0, end: 2, reading: 'きょう', lineIndex: 0}]};
  await h.send({action: 'entry', key, videoId: 'song', entry});
  const r = await h.send({action: 'entry', key, videoId: 'song', entry: null, captureUndo: true});
  assert.equal((await h.send({action: 'undo', token: r.undoToken})).ok, true);
  assert.deepEqual(h.store[key].song, entry);
});

test('manual readings: invalid legacy entries do not block valid songs or repeat migration', async () => {
  const h = harness();
  const valid = {text: '漢字', reading: 'かんじ', start: 0, end: 2};
  const invalid = {...valid, end: 99};
  h.store.ytmls_manual_readings_bad = [invalid, valid];
  h.store.ytmls_manual_readings_good = [valid];
  assert.equal((await h.send({action: 'migrateReadings'})).ok, true);
  assert.deepEqual(h.store.ytmlsManualReadingsV256.bad.entries, [valid]);
  assert.deepEqual(h.store.ytmlsManualReadingsV256.good.entries, [valid]);
  assert.deepEqual(h.store.ytmls_manual_readings_bad, [invalid, valid]);
  assert.equal(h.store.ytmls_manual_readings_good, undefined);
  assert.equal(h.store.ytmlsReadingsMigratedV262, true);
  assert.equal((await h.send({action: 'migrateReadings'})).ok, true);
});

test('practice data: validation, restore and track deletion include display preferences and translations', async () => {
  const h = harness();
  const key = 'ytmlsTrackDisplayV280';
  const entry = {
    settings: {fontSize: 48, readingJapanese: false, readingEnglish: true, showTranslation: true, showRomaji: false},
    translations: [{text: '原文', translation: 'translation', occurrence: 0}]
  };
  assert.equal((await h.send({action: 'entry', key, videoId: 'song', entry})).ok, true);
  assert.equal(
    (await h.send({action: 'entry', key, videoId: 'bad', entry: {settings: {fontSize: Infinity}}})).ok,
    false
  );
  assert.equal(
    (
      await h.send({
        action: 'entry',
        key,
        videoId: 'bad',
        entry: {translations: [{text: 'a', translation: 'b', occurrence: -1}]}
      })
    ).ok,
    false
  );
  const backup = structuredClone({[key]: {song: entry}});
  await h.send({action: 'deleteTracks', videoIds: ['song']});
  assert(!h.store[key].song);
  assert.equal((await h.send({action: 'restore', data: backup})).ok, true);
  assert.deepEqual(h.store[key].song, entry);
});

test('normal saves reject unrestorable pins, local lyrics, edits and timings without altering storage', async () => {
  const h = harness();
  const before = structuredClone(h.store);
  for (const [key, entry] of [
    [
      'ytmlsPinnedLyricsV200',
      {candidateId: 'a', result: {lines: [{time: 0, text: 'a', words: [{time: -1, end: 1, text: 'a'}]}]}}
    ],
    ['ytmlsLocalLyricsV200', {rawLrc: 'no timestamps'}],
    ['ytmlsTrackTimingOffsetsV174', {offsetMs: Infinity}]
  ]) {
    assert.equal((await h.send({action: 'entry', key, videoId: 'bad', entry})).ok, false);
    assert.deepEqual(h.store, before);
  }
  assert.equal(
    (
      await h.send({
        action: 'edit',
        videoId: 'bad',
        candidateId: 'a',
        entry: {originalLineCount: 1, replacements: {3: 'bad'}}
      })
    ).ok,
    false
  );
  assert.deepEqual(h.store, before);
  const good = {originalLineCount: 1, replacements: {0: 'good'}};
  assert.equal((await h.send({action: 'edit', videoId: 'good', candidateId: 'a', entry: good})).ok, true);
  const backup = structuredClone(h.store);
  assert.equal((await h.send({action: 'restore', data: backup})).ok, true);
});

test('partial restore merges accepted songs and leaves skipped existing songs intact', async () => {
  const h = harness();
  const key = 'ytmlsLocalLyricsV200';
  h.store[key] = {bad: {rawLrc: '[00:00]old'}, keep: {rawLrc: '[00:00]keep'}};
  const r = await h.send({action: 'restore', merge: true, data: {[key]: {good: {rawLrc: '[00:00]good'}}}});
  assert.equal(r.ok, true);
  assert.equal(h.store[key].bad.rawLrc, '[00:00]old');
  assert.equal(h.store[key].keep.rawLrc, '[00:00]keep');
  assert.equal(h.store[key].good.rawLrc, '[00:00]good');
});

test('startup removes only the legacy cache, leaving current cache and user songs intact', async () => {
  const h = harness();
  h.store.ytmlsLyricsCacheV198 = {old: {lines: [{text: 'old'}]}};
  h.store.ytmlsLyricsCacheV232 = {current: {lines: [{text: 'current'}]}};
  h.store.ytmlsLocalLyricsV200 = {song: {rawLrc: '[00:00]keep'}};
  await h.send({action: 'entry', key: 'ytmlsTrackTimingOffsetsV174', videoId: 'song', entry: {offsetMs: 100}});
  assert.equal(h.store.ytmlsLyricsCacheV198, undefined);
  assert(h.store.ytmlsLyricsCacheV232.current);
  assert.equal(h.store.ytmlsLocalLyricsV200.song.rawLrc, '[00:00]keep');
  await h.send({action: 'entry', key: 'ytmlsTrackTimingOffsetsV174', videoId: 'song', entry: {offsetMs: 200}});
  assert.equal(h.removals.filter(keys => keys.includes('ytmlsLyricsCacheV198')).length, 1);
  const fresh = harness();
  await fresh.send({action: 'entry', key: 'ytmlsTrackTimingOffsetsV174', videoId: 'song', entry: {offsetMs: 0}});
  assert.equal(fresh.removals.length, 0);
});
test('normal-save validation uses save wording while restore keeps backup wording', async () => {
  const h = harness();
  const result = await h.send({
    action: 'edit',
    videoId: 'song',
    candidateId: 'x',
    entry: {originalLineCount: 0, replacements: {1: 'bad'}}
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /保存する曲データ/);
  assert.doesNotMatch(result.error, /バックアップ/);
  const restored = await h.send({action: 'restore', data: {ytmlsLocalLyricsV200: {bad: {rawLrc: 4}}}});
  assert.match(restored.error, /バックアップ/);
});

test('existing bookmark data remains restorable after feature removal', async () => {
  const h = harness();
  const key = 'ytmlsBookmarksV310';
  const data = {[key]: {abcdefghijk: {title: '曲', artist: '人', entries: [{time: 12, text: '歌詞'}]}}};
  assert.equal((await h.send({action: 'restore', data})).ok, true);
  assert.equal(h.store[key].abcdefghijk.entries[0].text, '歌詞');
});

test('stale reading editor cannot overwrite a concurrent save', async () => {
  const h = harness();
  const key = 'ytmlsManualReadingsV256';
  const entry = {entries: [{text: '日', start: 0, end: 1, reading: 'ひ', lineIndex: 0}]};
  const payload = {action: 'entry', key, videoId: 'song', expectedEntries: []};
  assert.equal((await h.send({...payload, entry})).ok, true);
  assert.equal((await h.send({...payload, entry: null})).ok, false);
  assert.deepEqual(h.store[key].song, entry);
});
test('undo: a record kept in session storage still undoes after the service worker restarts', async () => {
  const store = {};
  const session = {};
  const area = bag => ({
    get(keys, cb) {
      const list = typeof keys === 'string' ? [keys] : keys || Object.keys(bag);
      setTimeout(() => cb(Object.fromEntries(list.filter(k => k in bag).map(k => [k, structuredClone(bag[k])]))), 1);
    },
    set(data, cb) {
      setTimeout(() => {
        Object.assign(bag, structuredClone(data));
        cb();
      }, 1);
    },
    getBytesInUse(k, cb) {
      cb(0);
    },
    remove(keys, cb) {
      for (const key of keys) delete bag[key];
      cb();
    }
  });
  const boot = () => {
    let handler;
    const chrome = {
      runtime: {
        id: 'self',
        onMessage: {
          addListener: fn => {
            handler = fn;
          }
        }
      },
      storage: {local: area(store), session: area(session)}
    };
    const c = vm.createContext({chrome, crypto});
    vm.runInContext(readFileSync(new URL('../extension/shared/backup-validation.js', import.meta.url), 'utf8'), c);
    vm.runInContext(readFileSync(new URL('../extension/background/storage-broker.js', import.meta.url), 'utf8'), c);
    return payload => new Promise(r => handler({type: 'YTMLS_USER_DATA', ...payload}, {id: 'self'}, r));
  };
  const key = 'ytmlsTrackTimingOffsetsV174';
  const saved = await boot()({action: 'entry', key, videoId: 'song', entry: {offsetMs: 100}, captureUndo: true});
  assert(saved.undoToken);
  // A fresh worker (the old one was stopped): the record is read back from session storage.
  assert.equal((await boot()({action: 'undo', token: saved.undoToken})).ok, true);
  assert.equal(store[key].song, undefined);
});
test('undo: a token named like a built-in (constructor, toString) finds nothing', async () => {
  const h = harness();
  for (const token of ['constructor', 'toString', '__proto__']) {
    assert.equal((await h.send({action: 'undo', token})).ok, false);
  }
});
test('undo: works when storage gives the fields back in another order', async () => {
  const h = harness();
  const key = 'ytmlsTrackTimingOffsetsV174';
  const first = await h.send({
    action: 'entry',
    key,
    videoId: 'song',
    entry: {offsetMs: 100, points: [{position: 0, offsetMs: 100}]},
    captureUndo: true
  });
  assert.equal(first.ok, true);
  // The same data with its fields in reverse order, as storage may return it.
  const saved = h.store[key].song;
  h.store[key].song = Object.fromEntries(Object.entries(saved).reverse());
  assert.notEqual(JSON.stringify(h.store[key].song), JSON.stringify(saved));
  const undone = await h.send({action: 'undo', token: first.undoToken});
  assert.equal(undone.ok, true, undone.error);
  assert.equal(h.store[key].song, undefined);
});

// chrome.storage.session and sync, as the real ones: callbacks, one key or several.
function plainArea(store, limit = Infinity) {
  return {
    store,
    get: (keys, cb) =>
      cb(
        structuredClone(
          Object.fromEntries(
            [keys]
              .flat()
              .filter(k => k in store)
              .map(k => [k, store[k]])
          )
        )
      ),
    set(data, cb) {
      if (JSON.stringify(data).length > limit) throw new Error('quota');
      Object.assign(store, structuredClone(data));
      cb();
    },
    remove(keys, cb) {
      for (const key of [keys].flat()) delete store[key];
      cb();
    }
  };
}
const lyric = text => ({rawLrc: `[00:00]${text}`});
test('backup page: a deletion can be undone, and what was changed since then is kept', async () => {
  const key = 'ytmlsLocalLyricsV200';
  const h = harness();
  h.chrome.storage.session = plainArea({});
  h.store[key] = {a: lyric('a'), b: lyric('b'), c: lyric('c')};
  assert.equal((await h.send({action: 'backupUndoInfo'})).data, null);
  await h.send({action: 'deleteTracks', videoIds: ['a', 'b']});
  assert.deepEqual(Object.keys(h.store[key]), ['c']);
  const info = (await h.send({action: 'backupUndoInfo'})).data;
  assert.deepEqual([info.kind, info.songs], ['delete', 2]);
  h.store[key].b = lyric('new b');
  h.store[key].d = lyric('d');
  const undone = await h.send({action: 'undoBackup'});
  assert.deepEqual({...undone.data}, {kind: 'delete', kept: 1});
  assert.equal(h.store[key].a.rawLrc, '[00:00]a');
  assert.equal(h.store[key].b.rawLrc, '[00:00]new b');
  assert.deepEqual(Object.keys(h.store[key]).sort(), ['a', 'b', 'c', 'd']);
  assert.equal((await h.send({action: 'undoBackup'})).ok, false, 'once');
});
test('backup page: undoing a restore brings back the songs and the settings, also the absent ones', async () => {
  const key = 'ytmlsLocalLyricsV200';
  const h = harness();
  h.chrome.storage.session = plainArea({});
  const sync = {wordGlow: true, fontSize: 40, lyricsWeight: 'bold'}; // as the restore left them, one changed since
  h.chrome.storage.sync = plainArea(sync);
  h.store[key] = {a: lyric('a'), b: lyric('b')};
  const settings = {
    before: {wordGlow: false, lyricsWeight: 'light'},
    after: {wordGlow: true, fontSize: 40, lyricsWeight: 'regular'}
  };
  await h.send({action: 'restore', data: {[key]: {b: lyric('old b'), z: lyric('z')}}, settings});
  assert.deepEqual(Object.keys(h.store[key]).sort(), ['b', 'z']);
  const undone = await h.send({action: 'undoBackup'});
  assert.deepEqual({...undone.data}, {kind: 'restore', kept: 1});
  assert.deepEqual(Object.keys(h.store[key]).sort(), ['a', 'b']);
  assert.equal(h.store[key].b.rawLrc, '[00:00]b');
  assert.deepEqual(sync, {wordGlow: false, lyricsWeight: 'bold'});
});
test('backup page: after an hour, or with too much for session storage, there is no undo and the deletion still works', async () => {
  const key = 'ytmlsLocalLyricsV200';
  const h = harness();
  const session = plainArea({});
  h.chrome.storage.session = session;
  h.store[key] = {a: lyric('a'), b: lyric('b')};
  await h.send({action: 'deleteTracks', videoIds: ['a']});
  session.store.ytmlsBackupUndoV1.at -= 61 * 60 * 1000;
  assert.equal((await h.send({action: 'undoBackup'})).ok, false);
  assert.equal('ytmlsBackupUndoV1' in session.store, false, 'the deleted song is not kept');
  h.store[key].a = lyric('a');
  await h.send({action: 'deleteTracks', videoIds: ['a']});
  h.chrome.storage.session = plainArea(session.store, 50);
  assert.equal((await h.send({action: 'deleteTracks', videoIds: ['b']})).ok, true);
  assert.equal((await h.send({action: 'backupUndoInfo'})).data, null, 'and not the undo of the deletion before it');
});

test('backup page: a restore puts the settings of the screen back too, undo as well; a file without them leaves them', async () => {
  const h = harness();
  h.chrome.storage.session = plainArea({});
  h.store.appleShellEnabled = false;
  await h.send({action: 'restore', data: {}, device: {appleShellEnabled: true, musicGlassHideScrollbar: true}});
  assert.equal(h.store.appleShellEnabled, true);
  assert.equal(h.store.musicGlassHideScrollbar, true);
  await h.send({action: 'undoBackup'});
  assert.equal(h.store.appleShellEnabled, false);
  assert.equal('musicGlassHideScrollbar' in h.store, false, 'never set before: gone again');
  await h.send({action: 'restore', data: {}});
  assert.equal(h.store.appleShellEnabled, false, 'an older file has none');
  for (const device of [{appleShellEnabled: 'off'}, {ytmlsLocalLyricsV200: true}]) {
    assert.equal((await h.send({action: 'restore', data: {}, device})).ok, false);
  }
});
