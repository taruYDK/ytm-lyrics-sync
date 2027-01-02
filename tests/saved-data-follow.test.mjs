import test from 'node:test';
import vm from 'node:vm';
import assert from './assert.mjs';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const KEYS = {
  LOCAL_LYRICS_STORAGE_KEY: 'local',
  PINNED_LYRICS_STORAGE_KEY: 'pinned',
  MANUAL_SEARCH_STORAGE_KEY: 'words',
  MANUAL_READINGS_STORAGE_KEY: 'readings'
};

function follower({local = null, pinned = null, saving = false, unsaved = null} = {}) {
  const calls = [];
  const c = {
    ...KEYS,
    YTMLSSettings: {SHARED_READINGS_ID: 'ytmls-all-songs'},
    STATE: {
      enabled: true,
      lastTrackKey: 'key',
      searchGeneration: 3,
      lyricCandidates: [{id: 'local::SONG'}, {id: 'other'}],
      activeSearchInfo: {videoId: 'SONG'}
    },
    lyricsToolsPaneUnsaved: unsaved,
    savingHere: () => saving,
    getAuthoritativeVideoId: () => 'SONG',
    getLocalLyricsEntry: () => local,
    getPinnedLyricsEntry: () => pinned,
    localLyricsCandidateId: id => `local::${id}`,
    refreshLyricsReadings: () => calls.push('readings'),
    showSavedLyrics: () => calls.push('saved'),
    deleteLyricsCacheForVideoId: id => calls.push('cache ' + id),
    restartLyricsSearch: () => calls.push('search')
  };
  vm.createContext(c);
  vm.runInContext(read('src/content/lyrics-show.js'), c);
  // Only what this test looks at: the file's own functions stay as they are.
  return {c, calls, follow: changes => c.followSavedData(changes)};
}
const gone = {oldValue: {SONG: {rawLrc: 'a'}}, newValue: {}};
const back = {oldValue: {}, newValue: {SONG: {rawLrc: 'a'}}};

test('backup page: the playing song follows its own lyrics being deleted and brought back, without a reload', () => {
  const deleted = follower();
  assert.equal(deleted.follow({local: gone}), true);
  assert.deepEqual(deleted.calls, ['cache SONG', 'search']);

  const restored = follower({local: {rawLrc: 'a'}});
  assert.equal(restored.follow({local: back}), true);
  assert.deepEqual(restored.calls, ['saved']);
  assert.equal(restored.c.STATE.searchGeneration, 4, 'a search under way does not replace them');
  assert.deepEqual(
    [...restored.c.STATE.lyricCandidates].map(x => x.id),
    ['other'],
    'not the old text'
  );

  const unpinned = follower();
  assert.equal(unpinned.follow({pinned: gone}), true);
  const readings = follower();
  assert.equal(readings.follow({readings: gone}), false);
  assert.deepEqual(readings.calls, ['readings']);
});

test('backup page: another song, the same data, this page’s own saves and text being typed change nothing', () => {
  const other = {oldValue: {OTHER: {rawLrc: 'a'}}, newValue: {}};
  const same = {oldValue: {SONG: {rawLrc: 'a'}, OTHER: {}}, newValue: {SONG: {rawLrc: 'a'}}};
  for (const [options, changes] of [
    [{}, {local: other, readings: other}],
    [{}, {local: same, pinned: same}],
    [{saving: true}, {local: gone}],
    [{unsaved: () => true}, {local: gone}]
  ]) {
    const {calls, follow} = follower(options);
    assert.equal(follow(changes), false);
    assert.deepEqual(calls, []);
  }
});

test('backup page: 再読み込み is offered only after a restore (settings), not after deleting songs or bringing them back', () => {
  const js = read('extension/backup/after-change.js');
  assert.match(js, /restored \? musicTabs\(\) : \[\]/);
  assert.match(js, /\{restored: kind === 'restore'\}/);
  assert.match(js, /restored: undo\.kind === 'restore'/);
  assert.match(read('extension/backup/backup.js'), /statusEl,\s*\{restored: true\}/);
  assert.match(read('extension/backup/data-manager.js'), /保存データを削除しました。`, listStatusEl\);/);
});

test('fullscreen: A−／A+ is kept for the next time', () => {
  const js = read('src/content/practice-fullscreen.js');
  assert.match(js, /let scale = Number\(STATE\.fullscreenFontScale\) \|\| 90;/);
  const saved = [];
  let run;
  const c = {
    STATE: {},
    clearTimeout() {},
    setTimeout: fn => (run = fn),
    chrome: {runtime: {}, storage: {sync: {set: (value, done) => (saved.push(value), done())}}}
  };
  vm.createContext(c);
  const start = js.indexOf('let fullscreenScaleSave');
  vm.runInContext(js.slice(start, js.indexOf('\n}\n', start) + 3), c);
  c.keepFullscreenScale(100);
  c.keepFullscreenScale(110);
  assert.equal(c.STATE.fullscreenFontScale, 110);
  run();
  assert.equal(JSON.stringify(saved), '[{"fullscreenFontScale":110}]', 'once the presses stop');
});

test('「カード」の形: the next song is said once, in its own row, with 歌詞あり and the time left', () => {
  const js = read('src/content/outro-next.js');
  assert.match(js, /dataset\?\.ytmlsLookNext !== 'on'\) return null;/);
  assert.match(js, /row \? null : panel,/);
  assert.match(js, /\.ytmls-am-upnext\.is-outro\) \.ytmls-outro-next-bar/);
  // Set where that row shows (not on small windows, nor in the other forms).
  assert.match(
    read('src/apple-shell/player-looks.js'),
    /setLookData\('ytmlsLookNext', lookPlaces\.next \? 'on' : ''\)/
  );
});

test('ふりがな: a reading for every song saved in another tab is shown here too', () => {
  const t = follower();
  const every = reading => ({'ytmls-all-songs': {entries: [{text: '宇宙', reading}]}});
  t.follow({readings: {oldValue: every('うちゅう'), newValue: every('そら')}});
  assert.deepEqual(t.calls, ['readings']);
  t.follow({readings: {oldValue: every('そら'), newValue: {...every('そら'), OTHER: {}}}});
  assert.deepEqual(t.calls, ['readings'], 'another song’s own: not this one’s');
});
