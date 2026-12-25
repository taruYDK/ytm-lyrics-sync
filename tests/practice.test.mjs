import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
import {kanaToRomaji} from '../src/core/practice.mjs';
import {featureSource, settingsContext} from './sources.mjs';
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
test('romaji: digraphs, gemination, nasal boundary, long vowels and mixed text', () => {
  for (const [input, expected] of [
    ['キョウ', 'kyou'],
    ['マッチ', 'matchi'],
    ['しんよう', "shin'you"],
    ['スーパー', 'suupaa'],
    ['ﾌｧｲﾙ', 'fairu'],
    ['歌 ABC', '歌 ABC'],
    ['ニッポン', 'nippon'],
    ['チェンジ', 'chenji'],
    ['シェア', 'shea'],
    ['ジェット', 'jetto'],
    ['トゥナイト', 'tunaito'],
    ['デュエット', 'dyuetto'],
    ['フュージョン', 'fyuujon'],
    ['ツァー', 'tsaa'],
    ['イェス', 'yesu'],
    ['クァ', 'kwa'],
    ['マッチェ', 'matche'],
    ['ヂャ', 'ja'],
    ['ァ', 'a'],
    ['ャ', 'ya']
  ]) {
    assert.equal(kanaToRomaji(input), expected);
  }
});
function harness() {
  const lines = [
    {text: '同じ', time: 10},
    {text: '同じ', time: 20}
  ];
  const seeks = [];
  let id = 'one';
  let time = 0;
  let now = 2000;
  const c = settingsContext({
    STATE: {enabled: true, displayedVideoId: 'one', lines, fontSize: 32, readingJapanese: true, readingEnglish: true},
    getAuthoritativeVideoId: () => id,
    applySettings: () => {},
    refreshLyricsReadings: () => {},
    getVideoElement: () => ({}),
    getAuthoritativePlaybackTime: () => time,
    getFreshPlayerSnapshot: () => ({playerState: 1}),
    getAuthoritativeDuration: () => 100,
    playbackTimeForLyricsTime: t => t - 0.5,
    requestPlayerSeek: (...args) => seeks.push(args),
    performance: {now: () => now}
  });
  c.window = {addEventListener() {}};
  c.getVideoId = () => id;
  c.document = {documentElement: {classList: {contains: () => false}}};
  vm.runInContext(read('src/content/player-bridge.js'), c);
  vm.runInContext(featureSource('practice'), c);
  return {
    c,
    lines,
    seeks,
    run: s => vm.runInContext(s, c),
    track: value => (id = value),
    time: value => (time = value),
    clock: value => (now = value)
  };
}
test('per-track display: saved override and common settings on next song (the text size is one for every song)', () => {
  const h = harness();
  h.run(
    'practiceLocalReady=practiceSyncReady=true;practiceData={one:{settings:{fontSize:48,readingJapanese:false,readingEnglish:true}}};applyPracticePrefs()'
  );
  assert.equal(h.c.STATE.fontSize, 32, 'an old per-song size is not used');
  assert.equal(h.c.STATE.readingJapanese, false);
  h.track('two');
  h.run('applyPracticePrefs()');
  assert.equal(h.c.STATE.fontSize, 32);
  assert.equal(h.c.STATE.readingJapanese, true);
});

test('global reading OFF overrides saved per-track ON without deleting the preference', () => {
  const h = harness();
  h.run(
    'practiceLocalReady=practiceSyncReady=true;practiceData={one:{settings:{fontSize:48,readingJapanese:true,readingEnglish:true}}};practiceGlobal={fontSize:32,readingJapanese:false,readingEnglish:true};applyPracticePrefs()'
  );
  assert.equal(h.c.STATE.readingJapanese, false);
  assert.equal(h.c.STATE.readingEnglish, true);
  assert.equal(h.c.STATE.fontSize, 32);
  assert.equal(h.run('practiceData.one.settings.readingJapanese'), true);
  h.run('practiceGlobal.readingEnglish=false;applyPracticePrefs()');
  assert.equal(h.c.STATE.readingEnglish, false);
  h.run('practiceGlobal.readingJapanese=true;applyPracticePrefs()');
  assert.equal(h.c.STATE.readingJapanese, true);
  assert.equal(h.c.STATE.readingEnglish, false);
  h.run('practiceData.one.settings.readingJapanese=false;applyPracticePrefs()');
  assert.equal(h.c.STATE.readingJapanese, false);
  h.track('two');
  h.run('applyPracticePrefs()');
  assert.equal(h.c.STATE.readingJapanese, true);
  assert.equal(h.c.STATE.readingEnglish, false);
});
test('translation filtering: translation rows are removed without changing the input', () => {
  const c = vm.createContext({});
  vm.runInContext(read('src/content/language-filter.js'), c);
  const original = {
    syncLevel: 'line',
    lines: [
      {time: 10, text: 'Hello my friend'},
      {time: 10, text: 'こんにちは友達'},
      {time: 20, text: 'How are you today'},
      {time: 20, text: '今日は元気ですか'}
    ]
  };
  c.original = structuredClone(original);
  const result = vm.runInContext("filterTranslationRows(original,'en')", c);
  assert.deepEqual(
    Array.from(result.lines, x => x.text),
    ['Hello my friend', 'How are you today']
  );
  assert.deepEqual(JSON.parse(JSON.stringify(c.original)), original);
});

test('auto-save queue: order survives a failed write and reset follows pending saves', async () => {
  const h = harness();
  h.c.saved = [];
  const results = await Promise.allSettled([
    h.run("queuePracticeSettingsSave(async()=>{saved.push('first');throw Error('quota')})"),
    h.run("queuePracticeSettingsSave(async()=>{saved.push('last toggle')})"),
    h.run("queuePracticeSettingsSave(async()=>{saved.push('reset')})")
  ]);
  assert.equal(results[0].status, 'rejected');
  assert.equal(results[1].status, 'fulfilled');
  assert.equal(results[2].status, 'fulfilled');
  assert.deepEqual(Array.from(h.c.saved), ['first', 'last toggle', 'reset']);
});

test('fullscreen keys: Space toggles once, Enter seeks; repeats and stale rows cannot act', () => {
  const h = harness();
  let clicks = 0;
  let toggles = 0;
  let prevented = 0;
  let stopped = 0;
  h.c.requestPlayerToggle = id => {
    assert.equal(id, 'one');
    toggles++;
  };
  h.c.row = {click: () => clicks++};
  const event = (key, extra = {}) => ({
    key,
    preventDefault: () => prevented++,
    stopPropagation: () => stopped++,
    ...extra
  });
  h.c.event = event(' ');
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(toggles, 1);
  assert.equal(clicks, 0);
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);
  h.c.event = event('Enter');
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(clicks, 1);
  h.c.event = event(' ', {repeat: true});
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(toggles, 1);
  h.c.event = event(' ', {ctrlKey: true});
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(prevented, 3);
  h.track('two');
  h.c.event = event(' ');
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(toggles, 1);
});

test('startup preferences: wait for both storage callbacks in either order, do not apply defaults on failure', () => {
  for (const order of ['local-first', 'sync-first', 'failed-sync']) {
    const h = harness();
    let localCallback;
    let syncCallback;
    let readings = 0;
    h.c.document = {addEventListener: () => {}};
    h.c.setTimeout = () => 0;
    h.c.refreshLyricsReadings = () => readings++;
    h.c.chrome = {
      runtime: {},
      storage: {
        local: {get: (_, cb) => (localCallback = cb)},
        sync: {get: (_, cb) => (syncCallback = cb)},
        onChanged: {addListener: () => {}}
      }
    };
    h.run('refreshPracticeExtras=async()=>{};initPracticeStorage()');
    h.c.STATE.fontSize = 40;
    h.c.STATE.readingJapanese = false;
    const local = () =>
      localCallback({
        ytmlsTrackDisplayV280: {one: {settings: {fontSize: 48, readingJapanese: false, readingEnglish: false}}}
      });
    const sync = () => syncCallback({fontSize: 40, readingJapanese: false, readingEnglish: false});
    if (order === 'sync-first') {
      sync();
      assert.equal(h.c.STATE.fontSize, 40);
      local();
    } else {
      local();
      assert.equal(h.c.STATE.fontSize, 40);
      assert.equal(readings, 0);
      if (order === 'failed-sync') h.c.chrome.runtime.lastError = {message: 'storage unavailable'};
      sync();
    }
    assert.equal(h.c.STATE.fontSize, 40, 'the common size, never the old per-song one');
    assert.equal(h.c.STATE.readingJapanese, false);
  }
});

test('fullscreen Space works on root and after rows disappear, suppresses repeats and native keyup click', () => {
  const h = harness();
  let toggles = 0;
  let prevented = 0;
  let stopped = 0;
  h.c.requestPlayerToggle = id => {
    assert.equal(id, 'one');
    toggles++;
  };
  h.run('practiceFullscreen={}');
  const fire = (extra = {}) => {
    h.c.event = {
      type: 'keydown',
      key: ' ',
      target: {closest: () => null},
      preventDefault: () => prevented++,
      stopImmediatePropagation: () => stopped++,
      ...extra
    };
    h.run('handlePracticeFullscreenSpace(event)');
  };
  fire();
  assert.equal(toggles, 1);
  fire({repeat: true});
  assert.equal(toggles, 1);
  fire({type: 'keyup'});
  assert.equal(prevented, 3);
  assert.equal(stopped, 3);
  fire({target: {isContentEditable: true}});
  fire({target: {closest: () => ({})}});
  fire({ctrlKey: true});
  assert.equal(toggles, 1);
  h.c.STATE.trackingEnabled = false;
  fire();
  assert.equal(toggles, 2);
  h.c.row = {
    click: () => {
      throw Error('Space should not activate the custom row handler');
    }
  };
  h.c.event = {key: ' ', preventDefault() {}, stopPropagation() {}};
  h.run("handlePracticeLineKey(event,'one',STATE.lines,row)");
  assert.equal(toggles, 3);
  h.run('practiceFullscreen=null');
  fire();
  assert.equal(toggles, 3);
});

test('startup reads retry transient errors and allow manual recovery after bounded failures', async () => {
  for (const area of ['local', 'sync']) {
    const h = harness();
    let failures = 1;
    let calls = 0;
    const timers = [];
    h.c.setTimeout = fn => timers.push(fn);
    const get = (_, cb) => {
      calls++;
      if (failures-- > 0) {
        h.c.chrome.runtime.lastError = {message: 'unavailable'};
        cb();
        delete h.c.chrome.runtime.lastError;
      } else {
        cb(
          area === 'local'
            ? {ytmlsTrackDisplayV280: {one: {settings: {fontSize: 48, readingJapanese: false}}}}
            : {fontSize: 40, readingJapanese: false}
        );
      }
    };
    h.c.chrome = {runtime: {}, storage: {[area]: {get}}};
    h.run('refreshPracticeExtras=async()=>{}');
    const first = h.run(`loadPracticeSettings('${area}')`);
    assert.equal(calls, 1);
    assert(h.run(`practiceLoadErrors.${area}`));
    timers.shift()();
    assert.equal(await first, true);
    assert.equal(calls, 2);
    assert.equal(h.run(`practiceLoadErrors.${area}`), undefined);
    failures = 4;
    const failed = h.run(`loadPracticeSettings('${area}')`);
    while (timers.length) timers.shift()();
    assert.equal(await failed, false);
    assert(h.run(`practiceLoadErrors.${area}`).includes('ページを再読み込み'));
    failures = 0;
    assert.equal(await h.run(`loadPracticeSettings('${area}')`), true);
    assert.equal(h.run(`practiceLoadErrors.${area}`), undefined);
  }
});

test('その他 menu switch: saving romaji keeps the per-track reading preference under the global mask; reset clears it', async () => {
  const h = harness();
  h.run(
    'practiceLocalReady=practiceSyncReady=true;practiceGlobal.readingJapanese=false;practiceData={one:{settings:{readingJapanese:true}}}'
  );
  h.c.sendUserDataMutation = async ({entry}) => ({ytmlsTrackDisplayV280: entry ? {one: entry} : {}});
  h.c.refreshPracticeExtras = async () => {};
  h.run("savePracticeMenuSetting('showRomaji',true)");
  await h.run('practiceSettingsSaveQueue');
  assert.equal(h.run('practiceData.one.settings.showRomaji'), true);
  assert.equal(h.run('practiceData.one.settings.readingJapanese'), true);
  assert.equal(h.c.STATE.readingJapanese, false);
  h.run('savePracticeMenuSetting(null)');
  await h.run('practiceSettingsSaveQueue');
  assert.equal(Object.keys(h.run('practiceData.one?.settings||{}')).length, 0);
});
test('その他 menu: ON → OFF → ON pressed quickly keeps the last choice while the earlier saves finish', async () => {
  const h = harness();
  h.run('practiceLocalReady=practiceSyncReady=true;practiceData={}');
  const saves = [];
  h.c.sendUserDataMutation = ({entry}) =>
    new Promise(resolve => saves.push(() => resolve({ytmlsTrackDisplayV280: entry ? {one: entry} : {}})));
  h.c.refreshPracticeExtras = async () => {};
  for (const on of [true, false, true]) h.run(`savePracticeMenuSetting('showRomaji',${on})`);
  const pending = () => h.run('practicePendingSettings.one?.showRomaji');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  for (let i = 0; i < 2; i++) {
    saves[i]();
    await settle();
    assert.equal(pending(), true, `save ${i + 1} is not the last one`);
  }
  saves[2]();
  await h.run('practiceSettingsSaveQueue');
  await settle();
  assert.equal(h.run('practicePendingSettings.one'), undefined);
  assert.equal(h.run('practiceData.one.settings.showRomaji'), true);
});
test('Japanese songs keep their own English lines and drop only same-time translations', () => {
  const c = vm.createContext({});
  vm.runInContext(read('src/content/language-filter.js'), c);
  const lines = [
    ['静かな街に朝が来る', 1],
    ['Shizuka na machi ni asa ga kuru', 1],
    ['Hello my morning sky', 5],
    ['窓辺の光を数えてる', 9],
    ['I love you', 13],
    ['Mado no hikari', 9.02]
  ].map(([text, time]) => ({time, end: null, text, words: []}));
  c.input = {syncLevel: 'line', lines};
  const result = vm.runInContext("sanitizeCandidateForTrackLanguage(input,'ja')", c);
  assert.deepEqual(
    Array.from(result.lines, x => x.text),
    ['静かな街に朝が来る', 'Hello my morning sky', '窓辺の光を数えてる', 'I love you']
  );
});

test('Japanese songs also drop translations of kanji-only lines and slightly shifted ones', () => {
  const c = vm.createContext({});
  vm.runInContext(read('src/content/language-filter.js'), c);
  const lines = [
    ['運命', 10],
    ['unmei', 10],
    ['Destiny', 10],
    ['静かな夜', 20],
    ['Shizuka na yoru', 20.2],
    ['Hello my morning sky', 25]
  ].map(([text, time]) => ({time, end: null, text, words: []}));
  c.input = {syncLevel: 'line', lines};
  const result = vm.runInContext("sanitizeCandidateForTrackLanguage(input,'ja')", c);
  assert.deepEqual(
    Array.from(result.lines, x => x.text),
    ['運命', '静かな夜', 'Hello my morning sky']
  );
});

test('fullscreen header follows the cover on every refresh and the lyrics are left-aligned without align buttons', () => {
  const text = featureSource('practice');
  const refresh = text.slice(
    text.indexOf('function refreshPracticeFullscreen'),
    text.indexOf('function syncPracticeFullscreenTracking')
  );
  assert.match(refresh, /paintPracticeBackground\(box\);updatePracticeFullscreenHeader\(box\);/);
  assert.equal((refresh.match(/updatePracticeFullscreenHeader/g) || []).length, 1, 'not only when the lyrics change');
  assert.doesNotMatch(read('extension/styles/style.css'), /data-align/, 'no other alignment');
  assert.doesNotMatch(text, /'中央'/, 'no left / centre buttons');
});

test('小・中・大 in the menu set the text size for every song, shown at once, put back if the save fails', () => {
  const source = read('src/content/enhancements.js');
  assert.match(source, /practiceGlobal\.fontSize=size;applyPracticePrefs\(\);/);
  assert.match(
    source,
    /chrome\.storage\.sync\.set\(\{fontSize:size,uiVersion:9\}/,
    'the same setting as the settings page'
  );
  assert.match(
    source,
    /if\(practiceGlobal\.fontSize===size\)\{practiceGlobal\.fontSize=before;applyPracticePrefs\(\);\}/
  );
  assert.match(
    source,
    /if\(practiceGlobal\.fontSizePerSong\)\{saveSongFontSize\(sizes,button,size\);return;\}/,
    'per song only with 文字サイズを曲ごとに覚える'
  );
  const h = harness();
  h.run(
    'practiceLocalReady=true;practiceSyncReady=true;practiceData.one={settings:{fontSize:26}};practiceGlobal.fontSize=40;applyPracticePrefs()'
  );
  assert.equal(h.c.STATE.fontSize, 40, 'off: the common size');
  h.run('practiceGlobal.fontSizePerSong=true;applyPracticePrefs()');
  assert.equal(h.c.STATE.fontSize, 26, "on: the song's own size");
  h.run('practicePendingSettings.one={fontSize:32};applyPracticePrefs()');
  assert.equal(h.c.STATE.fontSize, 32, 'on: a choice not saved yet shows at once');
});

test('saving a track display entry keeps only the fields in use, so an old entry cannot block the save', async () => {
  const sent = [];
  const h = harness();
  h.c.sendUserDataMutation = async message => {
    sent.push(message);
    return {};
  };
  h.run('practiceLocalReady=true;practiceSyncReady=true');
  await h.c.savePracticeEntry('other', {
    title: 't',
    settings: {fontSize: 40, readingJapanese: false, fontScale: 1.2, showRomaji: 'yes'},
    translations: 'old',
    legacy: 1
  });
  const entry = sent[0].entry;
  assert.deepEqual(Object.keys(entry).sort(), ['artist', 'settings', 'title', 'updatedAt']);
  assert.deepEqual({...entry.settings}, {fontSize: 40, readingJapanese: false});
  const validation = read('extension/shared/backup-validation.js');
  const v = {};
  vm.runInNewContext(validation, v);
  assert.doesNotThrow(
    () => v.YTMLSBackupValidation.local({ytmlsTrackDisplayV280: {other: JSON.parse(JSON.stringify(entry))}}),
    'passes the storage check'
  );
});
