import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {settingsContext, SETTINGS, featureSource} from './sources.mjs';
const source = name => fs.readFileSync(new URL('../src/content/' + name, import.meta.url), 'utf8');
function tracking() {
  let now = 100;
  let resize;
  const frames = [];
  const scrolls = [];
  const line = {isConnected: true, getBoundingClientRect: () => ({top: 400, height: 40})};
  const list = {
    isConnected: true,
    clientHeight: 500,
    scrollHeight: 2000,
    scrollTop: 100,
    children: [line],
    style: {
      getPropertyValue() {
        return '';
      },
      setProperty() {}
    },
    getBoundingClientRect: () => ({top: 0}),
    scrollTo: arg => scrolls.push(arg),
    addEventListener() {}
  };
  const c = vm.createContext({
    STATE: {
      enabled: true,
      hasSync: true,
      trackingEnabled: true,
      trackingPosition: 42,
      manualScrollReturnMs: 5000,
      currentIndex: 0
    },
    listEl: list,
    manualScrollUntil: 0,
    pendingReturnToCurrent: false,
    autoScrollUntil: 0,
    scrollInteractionBound: false,
    performance: {now: () => now},
    requestAnimationFrame: fn => {
      frames.push(fn);
      return frames.length;
    },
    cancelAnimationFrame() {
      frames.length = 0;
    },
    document: {documentElement: {classList: {contains: () => false}}},
    ResizeObserver: class {
      constructor(fn) {
        resize = fn;
      }
      observe() {}
    },
    window: {addEventListener() {}},
    canTrackCurrentPlayback: () => true,
    getVideoElement: () => ({})
  });
  vm.runInContext(source('tracking.js'), c);
  return {c, line, list, frames, scrolls, setNow: n => (now = n), resize: () => resize()};
}
test('a line taller than the list: the row being sung stays in view, without going back when the list is placed again', () => {
  const {c, line, list, scrolls} = tracking();
  list.scrollTo = arg => {
    scrolls.push(arg.top);
    list.scrollTop = arg.top;
  };
  list.scrollTop = 0;
  // Five rows of 200px, two words in each.
  const at = top => ({top: 100 + top - list.scrollTop, bottom: 250 + top - list.scrollTop, height: 150});
  const words = Array.from({length: 10}, (_, i) => ({getBoundingClientRect: () => at(12 + 200 * Math.floor(i / 2))}));
  line.getBoundingClientRect = () => ({top: 100 - list.scrollTop, bottom: 1124 - list.scrollTop, height: 1024});
  line.querySelectorAll = () => words;
  c.STATE.lines = [{time: 0, words: words.map((_, i) => ({time: i}))}];
  c.scrollCurrentLineIntoView(line, 'auto');
  const seen = [list.scrollTop];
  for (let i = 1; i < words.length; i++) {
    const before = scrolls.length;
    c.followTallLine(0, line, i);
    for (let frame = 0; frame < 3; frame++) c.followTallLine(0, line, i);
    assert.equal(scrolls.length - before <= 1, true, 'moved once, and only for a new row');
    // As after a resize, or a jump inside the line.
    c.scrollCurrentLineIntoView(line, 'auto');
    seen.push(list.scrollTop);
    const row = words[i].getBoundingClientRect();
    assert.ok(row.top >= 44 && row.bottom <= 500 - 44, `word ${i} between the fades: ${row.top}..${row.bottom}`);
  }
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    seen,
    'never back up'
  );
  assert.equal(new Set(seen).size, 5);
  // Someone reading elsewhere is left alone.
  const kept = scrolls.length;
  c.pauseAutoScrollFromUser();
  c.followTallLine(0, line, 0);
  assert.equal(scrolls.length, kept);
});
test('tracking: the list moved by itself is not taken for someone scrolling, also when its event comes late', () => {
  const {c, line, list, setNow} = tracking();
  const on = {};
  list.addEventListener = (type, fn) => (on[type] = fn);
  list.scrollTo = arg => (list.scrollTop = arg.top);
  c.bindScrollInteraction();
  c.scrollCurrentLineIntoView(line, 'auto');
  setNow(2000); // the computer was busy
  on.scroll();
  assert.equal(c.isManualScrollPaused(), false);
  list.scrollTop += 60; // the scrollbar dragged
  on.scroll();
  assert.equal(c.isManualScrollPaused(), true);
});
test('tracking: configurable focus and original start position', () => {
  const {c, line, scrolls} = tracking();
  c.scrollCurrentLineIntoView(line, 'auto');
  assert.equal(scrolls.at(-1).top, 310);
  c.STATE.trackingPosition = 50;
  c.scrollCurrentLineIntoView(line, 'auto');
  assert.equal(scrolls.at(-1).top, 270);
  line.getBoundingClientRect = () => ({top: -76, height: 40});
  c.scrollCurrentLineIntoView(line, 'auto');
  assert.equal(scrolls.at(-1).top, 0);
});

test('tracking animation bounces slightly, settles on the line, cancels for manual input and honors reduced motion', () => {
  const h = tracking();
  h.c.scrollCurrentLineIntoView(h.line);
  assert.equal(h.scrolls.length, 0);
  h.setNow(200);
  h.frames.shift()(200);
  assert(h.scrolls.at(-1).top > 240);
  h.setNow(350);
  h.frames.shift()(350);
  assert(h.scrolls.at(-1).top > 310, 'overshoots past the target');
  h.setNow(700);
  h.frames.shift()(700);
  assert.equal(h.scrolls.at(-1).top, 310);
  assert.equal(h.scrolls.at(-1).left, 0);
  assert.equal(h.frames.length, 0);
  h.c.document.documentElement.classList.contains = name => name === 'ytmls-extra-motion-disabled';
  h.c.scrollCurrentLineIntoView(h.line);
  h.setNow(1000);
  h.frames.shift()(1000);
  assert.equal(h.scrolls.at(-1).top, 310);
  h.c.document.documentElement.classList.contains = () => false;
  h.c.scrollCurrentLineIntoView(h.line);
  h.c.pauseAutoScrollFromUser();
  assert.equal(h.frames.length, 0);
  h.c.manualScrollUntil = 0;
  h.c.matchMedia = () => ({matches: true});
  h.c.scrollCurrentLineIntoView(h.line);
  assert.equal(h.frames.length, 0);
  assert.equal(h.scrolls.at(-1).top, 310);
});
test('resize: events coalesce and respect manual reading', () => {
  const h = tracking();
  h.c.bindScrollInteraction();
  h.c.pauseAutoScrollFromUser();
  assert.equal(h.c.manualScrollUntil, 5100);
  h.resize();
  h.resize();
  assert.equal(h.frames.length, 1);
  h.frames.shift()();
  assert.equal(h.scrolls.length, 0);
  assert.equal(h.c.pendingReturnToCurrent, true);
  h.setNow(5200);
  h.list.clientHeight = 600;
  h.resize();
  h.frames.shift()();
  assert.equal(h.scrolls.at(-1).top, 268);
});
test('the line being sung stands in the middle at first, and the settings screen says so', () => {
  assert.equal(SETTINGS.defaults('trackingPosition').trackingPosition, 50);
  const popup = fs.readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  assert.match(popup, /標準は50%（真ん中）です/);
  assert.match(popup, /id="trackingPosition" type="range" min="25" max="65" step="1" value="50"/);
  // In fullscreen the last lines too: enough room under them.
  const full = source('practice-fullscreen-lyrics.js');
  assert.match(full, /const tail = Math\.round\(height - focusHeight\) \+ 'px';/);
  const css = fs.readFileSync(new URL('../extension/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.ytmls-full-list::after \{[^}]*height: max\(0px, var\(--ytmls-full-tail, 0px\) - 14vh\);/);
});
test('tracking settings: bounds and invalid backup values use defaults', () => {
  for (const invalid of [undefined, null, '42', NaN, Infinity, {}]) {
    assert.equal(SETTINGS.read('trackingPosition', invalid), 50);
  }
  assert.equal(SETTINGS.read('trackingPosition', 0), 25);
  assert.equal(SETTINGS.read('trackingPosition', 90), 65);
  assert.equal(SETTINGS.read('manualScrollReturnMs', 5000), 5000);
});

test('settings: saved values load and sync updates apply without local-key interference', () => {
  let loaded;
  let changed;
  let aligned = 0;
  let highlighted = 0;
  const c = settingsContext({
    STATE: {hasSync: true, enabled: true},
    PAGE_SETTINGS: ['enabled', 'trackingPosition', 'manualScrollReturnMs'],
    chrome: {
      storage: {
        sync: {
          get: (defaults, cb) =>
            (loaded = () => cb({...defaults, uiVersion: 9, trackingPosition: 35, manualScrollReturnMs: 5000})),
          remove() {}
        },
        onChanged: {addListener: cb => (changed = cb)}
      }
    },
    applySettings() {},
    tick() {},
    scheduleTrackingRealignment() {
      aligned++;
    },
    isManualScrollPaused: () => false,
    TRACK_TIMING_OFFSETS_STORAGE_KEY: 'timing',
    LYRICS_EDITS_STORAGE_KEY: 'edits',
    MANUAL_SEARCH_STORAGE_KEY: 'manual',
    PINNED_LYRICS_STORAGE_KEY: 'pinned',
    LOCAL_LYRICS_STORAGE_KEY: 'local',
    updateTrackTimingControl() {},
    followSavedData: () => false,
    takeSavedTrackTiming: value => (c.STATE.trackTimingOffsets = value || {}),
    getVideoElement: () => ({}),
    canTrackCurrentPlayback: () => true,
    getAuthoritativePlaybackTime: () => 20,
    updateHighlight: () => highlighted++
  });
  vm.runInContext(source('settings.js'), c);
  c.loadSettings();
  loaded();
  assert.equal(c.STATE.trackingPosition, 35);
  assert.equal(c.STATE.manualScrollReturnMs, 5000);
  changed({trackingPosition: {newValue: 60}}, 'sync');
  assert.equal(c.STATE.trackingPosition, 60);
  assert.equal(aligned, 1);
  changed({trackingPosition: {newValue: 25}}, 'local');
  assert.equal(c.STATE.trackingPosition, 60);
  changed({manualScrollReturnMs: {}}, 'sync');
  assert.equal(c.STATE.manualScrollReturnMs, 3500);
  changed({timing: {newValue: {song: {offsetMs: 100}}}}, 'local');
  assert.equal(c.STATE.trackTimingOffsets.song.offsetMs, 100);
  assert.equal(highlighted, 1);
});

test('initial layout: hidden lyrics defer positioning and become aligned immediately on visibility', () => {
  const h = tracking();
  h.list.clientHeight = 0;
  assert.equal(h.c.scrollCurrentLineIntoView(h.line, 'auto'), false);
  assert.equal(h.c.pendingReturnToCurrent, true);
  assert.equal(h.scrolls.length, 0);
  h.list.clientHeight = 500;
  h.c.scheduleTrackingRealignment();
  h.frames.shift()();
  assert.equal(h.scrolls.at(-1).behavior, 'instant');
  assert.equal(h.c.pendingReturnToCurrent, false);
});

test('lyrics seek resumes immediately instead of retaining manual pause or startup guard', () => {
  const h = tracking();
  let cleared = 0;
  h.c.clearTrackStartGuard = () => cleared++;
  h.c.manualScrollUntil = 9999;
  h.c.STATE.currentWordIndex = 3;
  h.c.resumeTrackingAfterLyricsSeek();
  assert.equal(cleared, 1);
  assert.equal(h.c.manualScrollUntil, 0);
  assert.equal(h.c.pendingReturnToCurrent, true);
  assert.equal(h.c.STATE.currentIndex, -1);
  assert.equal(h.c.STATE.currentWordIndex, -1);
  assert.equal(h.frames.length, 1);
});

test('user data save failures from runtime messaging are shown in Japanese', async () => {
  const c = vm.createContext({
    STATE: {contextInvalidated: false},
    setStatus() {},
    document: {},
    chrome: {
      runtime: {
        id: 'ext',
        sendMessage: async () => {
          throw new Error('Could not establish connection. Receiving end does not exist.');
        }
      }
    }
  });
  vm.runInContext(fs.readFileSync(new URL('../src/content/remote-fetch.js', import.meta.url), 'utf8'), c);
  await assert.rejects(c.sendUserDataMutation({action: 'entry'}), {
    message: '保存できませんでした。もう一度お試しください。'
  });
  c.chrome.runtime.sendMessage = async () => ({ok: false, error: 'ほかの画面で読み仮名が更新されました。'});
  await assert.rejects(c.sendUserDataMutation({action: 'entry'}), {message: 'ほかの画面で読み仮名が更新されました。'});
});

test('a candidate chosen during the search is not reported as missing when the search ends', async () => {
  let statuses = [];
  const STATE = {
    manualSearchOverridesLoaded: true,
    pinnedLyricsLoaded: true,
    localLyricsLoaded: true,
    trackCandidateKey: '',
    trackCandidateSince: 0,
    lastTrackKey: null,
    searchGeneration: 0,
    lyricCandidates: [],
    providerEnabled: {
      youtubeMusic: true,
      betterLyrics: false,
      lrclib: false,
      unison: false,
      binilyrics: false,
      karalyr: false
    },
    lyricsCache: new Map(),
    videoIdChangedAt: 0,
    observedVideoId: '',
    manualSelectedCandidateId: '',
    hasLyricsResult: false
  };
  let now = 0;
  const c = vm.createContext({
    STATE,
    performance: {now: () => now},
    setTimeout,
    clearTimeout,
    getVideoElement: () => null,
    getFreshPlayerSnapshot: () => ({videoId: 'song', playerState: 1}),
    getVideoId: () => 'song',
    getPlayerVideoIdFromDom: () => 'song',
    getTrackInfo: () => ({videoId: 'song', title: '曲', artist: '歌手'}),
    effectiveSearchInfo: i => i,
    titlesLikelySame: () => false,
    openLyricsTabForTrack() {},
    getAuthoritativeVideoId: () => 'song',
    updateLyricsToolsUi() {},
    localLyricsResult: () => null,
    getLocalLyricsEntry: () => null,
    getPinnedLyricsEntry: () => null,
    lyricsCacheKey: () => '',
    clearLyricsForNewTrack() {
      STATE.isSearching = true;
    },
    playerIsOnSong: () => true,
    getTrackDuration: async () => 200,
    inferTrackLanguage: () => 'ja',
    waitForNativeLyrics: async () => null,
    detectLyricsLanguageFromText: () => 'unknown',
    sanitizeCandidateForTrackLanguage: () => null,
    lyricsLanguageFit: () => -1,
    candidateRecommendationScore: () => 0,
    resultQuality: () => 1,
    lyricCandidateIdentity: r => r.id,
    upsertLyricsCandidate() {},
    applyLyricsResult() {
      STATE.hasLyricsResult = true;
      return true;
    },
    rememberLyricsInCache() {},
    applySettings() {},
    ensureLyricsMount() {},
    renderLines() {},
    setStatus: text => statuses.push(text),
    fetchFromYouTubeMusic: async () => {
      STATE.manualSelectedCandidateId = 'picked';
      STATE.hasLyricsResult = true;
      return null;
    }
  });
  vm.runInContext(source('track-search.js'), c);
  await c.checkTrackChange();
  now = 1000;
  await c.checkTrackChange();
  assert.equal(STATE.hasLyricsResult, true);
  assert.ok(!statuses.some(text => /見つかりませんでした/.test(text)), statuses.join(' / '));
});

test('opening the candidate list collects other providers without switching the shown lyrics', async () => {
  const lines = text => [{time: 1, text}];
  const STATE = {
    lastTrackKey: 'v::t::a',
    searchGeneration: 3,
    isSearching: false,
    candidateSearchKey: '',
    candidateCollectToken: 0,
    lastTrackInfo: {videoId: 'v', title: 't', artist: 'a'},
    providerEnabled: {
      youtubeMusic: false,
      betterLyrics: false,
      lrclib: true,
      unison: true,
      binilyrics: false,
      karalyr: false
    },
    lyricCandidates: [{id: 'cached', result: {_providerKey: 'lrclib', lines: lines('A'), syncLevel: 'line'}}]
  };
  let applied = 0;
  let calls = 0;
  let refreshes = 0;
  const c = vm.createContext({
    STATE,
    getTrackDuration: async () => 200,
    inferTrackLanguage: () => 'ja',
    sanitizeCandidateForTrackLanguage: r => r,
    isNoWordsNote: () => false,
    candidateRecommendationScore: () => 50,
    lyricsTextForLanguage: r => r.lines.map(l => l.text).join('\n'),
    lyricCandidateIdentity: r => r._providerKey + ':' + r.lines[0].text,
    upsertLyricsCandidate: r => STATE.lyricCandidates.push({id: r._candidateId, result: r}),
    refreshCandidatePane: () => {
      refreshes++;
    },
    applyLyricsResult: () => {
      applied++;
    },
    fetchFromLrclib: async () => {
      calls++;
      return {lines: lines('A'), syncLevel: 'line'};
    },
    fetchFromLrclibQuick: async () => {
      calls++;
      return {lines: lines('A'), syncLevel: 'line'};
    },
    fetchFromUnison: async () => {
      calls++;
      return {lines: lines('B'), syncLevel: 'word'};
    }
  });
  vm.runInContext(source('track-search.js'), c);
  await c.collectMoreCandidates();
  assert.deepEqual(
    STATE.lyricCandidates.map(x => x.id),
    ['cached', 'unison:B']
  );
  assert.equal(applied, 0);
  assert.equal(STATE.isCollectingCandidates, false);
  assert.ok(refreshes >= 2);
  await c.collectMoreCandidates();
  assert.equal(calls, 3, 'searches once per song');
});

function collector(overrides = {}) {
  const STATE = {
    lastTrackKey: 'v::t::a',
    searchGeneration: 3,
    isSearching: false,
    candidateSearchKey: '',
    candidateCollectToken: 0,
    lastTrackInfo: {videoId: 'v', title: 't', artist: 'a'},
    activeSearchInfo: {videoId: 'v2', title: 'next', artist: 'b'},
    providerEnabled: {
      youtubeMusic: false,
      betterLyrics: false,
      lrclib: false,
      unison: true,
      binilyrics: false,
      karalyr: false
    },
    lyricCandidates: [],
    ...overrides
  };
  const queried = [];
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  const c = vm.createContext({
    STATE,
    getTrackDuration: async () => 200,
    inferTrackLanguage: () => 'ja',
    sanitizeCandidateForTrackLanguage: r => r,
    candidateRecommendationScore: () => 50,
    lyricsTextForLanguage: r => r.lines.map(l => l.text).join('\n'),
    lyricCandidateIdentity: r => r._providerKey + ':' + r.lines[0].text,
    upsertLyricsCandidate: r => STATE.lyricCandidates.push({id: r._candidateId, result: r}),
    refreshCandidatePane() {},
    applyLyricsResult() {},
    fetchFromUnison: async info => {
      queried.push(info.title);
      await gate;
      return {lines: [{time: 1, text: 'B'}], syncLevel: 'line'};
    }
  });
  vm.runInContext(source('track-search.js'), c);
  return {c, STATE, queried, release};
}

test('candidate collection searches the song the list belongs to, not the next one still settling', async () => {
  const h = collector();
  const run = h.c.collectMoreCandidates();
  h.release();
  await run;
  assert.deepEqual(h.queried, ['t']);
  const mismatch = collector({lastTrackInfo: {videoId: 'v2', title: 'next', artist: 'b'}});
  await mismatch.c.collectMoreCandidates();
  assert.deepEqual(mismatch.queried, [], 'info that does not match the key is not searched');
  assert.equal(mismatch.STATE.isCollectingCandidates, undefined);
});

test('an abandoned candidate collection clears its note and lets the list retry', async () => {
  const h = collector();
  const run = h.c.collectMoreCandidates();
  assert.equal(h.STATE.isCollectingCandidates, true);
  h.STATE.searchGeneration++; // e.g. local lyrics were saved while providers were running
  h.release();
  await run;
  assert.equal(h.STATE.isCollectingCandidates, false);
  assert.equal(h.STATE.candidateSearchKey, '');
  assert.deepEqual(h.STATE.lyricCandidates, [], 'results from the abandoned run are dropped');
});

test('a new search for a song resets its candidate collection so returning to it fills the list again', () => {
  const text = source('track-search.js');
  const storage = source('lyrics-show.js');
  const start = text.slice(text.indexOf('STATE.lastTrackKey = key;'), text.indexOf('const oldNativeSignature'));
  assert.match(start, /STATE\.lastTrackInfo = info;/);
  assert.match(start, /STATE\.candidateSearchKey = "";/);
  const clear = storage.slice(
    storage.indexOf('function clearLyricsForNewTrack'),
    storage.indexOf('STATE.isSearching = true;', storage.indexOf('function clearLyricsForNewTrack'))
  );
  assert.match(clear, /STATE\.candidateSearchKey = "";/);
});

// Apple Music-style follow: each line rides its own spring, the lower ones a little later.
function waveHarness() {
  let scrollTop = 0;
  const anims = [];
  const lines = Array.from({length: 30}, (_, i) => {
    const line = {
      i,
      isConnected: true,
      offset: 0,
      getBoundingClientRect() {
        const top = i * 50 - scrollTop + this.offset;
        return {top, bottom: top + 40, height: 40};
      },
      animate(frames, options) {
        const a = {
          frames,
          options,
          cancelled: false,
          cancel() {
            this.cancelled = true;
            line.offset = 0;
          }
        };
        anims.push(a);
        return a;
      }
    };
    return line;
  });
  const list = {
    isConnected: true,
    clientHeight: 500,
    scrollHeight: 1500,
    children: lines,
    get scrollTop() {
      return scrollTop;
    },
    set scrollTop(v) {
      scrollTop = v;
    },
    style: {
      getPropertyValue() {
        return '';
      },
      setProperty() {}
    },
    getBoundingClientRect: () => ({top: 0, bottom: 500}),
    scrollTo: arg => {
      scrollTop = arg.top;
    },
    addEventListener() {}
  };
  const c = vm.createContext({
    STATE: {
      enabled: true,
      hasSync: true,
      trackingEnabled: true,
      trackingPosition: 30,
      manualScrollReturnMs: 5000,
      currentIndex: 10
    },
    listEl: list,
    manualScrollUntil: 0,
    pendingReturnToCurrent: false,
    autoScrollUntil: 0,
    scrollInteractionBound: false,
    performance: {now: () => 0},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    document: {documentElement: {classList: {contains: () => false}}},
    window: {addEventListener() {}}
  });
  vm.runInContext(source('tracking.js'), c);
  return {c, list, lines, anims, top: () => scrollTop};
}
test('wave follow: jumps at once, each line starts where it was and the lower ones start later', () => {
  const h = waveHarness();
  assert.equal(h.c.scrollCurrentLineIntoView(h.lines[10]), true);
  // Line 10's centre (520) at 30% of 500 px: scrollTop 370, set at once.
  assert.equal(h.top(), 370);
  assert(h.anims.length > 5);
  for (const a of h.anims) {
    assert.equal(a.frames[0].translate, '0 370px', 'starts where it was on screen');
    assert.equal(a.frames[1].translate, '0 0');
    assert.match(a.options.easing, /^linear\(0, .*, 1\)$/);
    assert.equal(a.options.fill, 'backwards');
  }
  const delays = h.anims.map(a => a.options.delay);
  assert.equal(Math.min(...delays), 0);
  assert(Math.max(...delays) > 0 && Math.max(...delays) <= 9 * 34, 'the wave is staggered and bounded');
  // The spring overshoots a little and settles.
  const points = h.anims[0].options.easing.slice(7, -1).split(', ').map(Number);
  assert(Math.max(...points) > 1.01 && Math.max(...points) < 1.08);
});
test('wave follow: a hand scroll keeps the lines where they are; no wave with reduced motion or animations off', () => {
  const h = waveHarness();
  h.c.scrollCurrentLineIntoView(h.lines[10]);
  // Mid-wave the current line is still 100 px below its new place.
  h.lines[10].offset = 100;
  h.c.pauseAutoScrollFromUser();
  assert(h.anims.every(a => a.cancelled));
  assert.equal(h.top(), 270, 'scroll moves back by what was left, so nothing jumps');
  for (const name of ['ytmls-extra-motion-disabled']) {
    const g = waveHarness();
    g.c.document.documentElement.classList.contains = n => n === name;
    g.c.scrollCurrentLineIntoView(g.lines[10]);
    assert.equal(g.anims.length, 0, name);
  }
  const r = waveHarness();
  r.c.matchMedia = () => ({matches: true});
  r.c.scrollCurrentLineIntoView(r.lines[10]);
  assert.equal(r.anims.length, 0);
  assert.equal(r.top(), 370);
});

test('timing pane: one correction open at a time (the one in effect, or a new one), the others one-line rows', () => {
  const js = featureSource('timing');
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(js, /const inEffect = points\.reduce\(/);
  assert.match(
    js,
    /group\.className = selected \? 'ytmls-track-offset-group is-selected' : 'ytmls-track-offset-group';/
  );
  assert.match(js, /trackTimingSelectedPosition = position;\s*saveCurrentTrackTimingPoints\(points\);/);
  assert.match(js, /<button type="button" class="ytmls-track-offset-add"[^>]*>\+ 今の位置で区切る<\/button>/);
  // リセット only on the open one, and only once it is moved.
  assert.match(js, /class="ytmls-track-offset-reset-point" hidden>リセット</);
  assert.match(js, /part\('reset-point'\)\.hidden = !selected \|\| !point\.offsetMs;/);
  assert.match(
    css,
    /\.ytmls-track-offset-group:not\(\.is-selected\) :is\(\.ytmls-track-offset-slide, \.ytmls-stepper\) \{ display: none !important; \}/
  );
});

test('timing pane: small — one line a part, the two buttons side by side; panes as wide as the lyrics', () => {
  const js = featureSource('timing');
  const read = name => fs.readFileSync(new URL(`../extension/styles/${name}.css`, import.meta.url), 'utf8');
  const glass = read('liquid-glass').replace(/\s+/g, ' ');
  // The start and its lyric share the row; 遅く and 早く stand at the ends of the slider.
  assert.match(js, /point-label"><\/span>\s*<span class="ytmls-track-offset-lyric"><\/span>/);
  assert.match(js, /ytmls-track-offset-slide"><span>遅く<\/span><input[^>]*\/><span>早く<\/span>/);
  assert.match(glass, /\.ytmls-track-offset-actions \{ display: flex; flex-wrap: wrap;/);
  // − at the left and + at the right of the value; in a narrow pane all four under it.
  for (const [button, column] of [
    [1, 1],
    [2, 2],
    [3, 4],
    [4, 5]
  ])
    assert.match(
      glass,
      new RegExp(`\\.ytmls-stepper > button:nth-child\\(${button}\\) \\{ grid-column: ${column}; \\}`)
    );
  assert.match(glass, /@container \(max-width: 430px\) \{ html #ytmls-track-offset-popover \.ytmls-stepper > button/);
  // With one correction リセット does what すべての補正を削除 does: only the one of them shows.
  assert.match(js, /setPropIfChanged\(reset, 'hidden', !customPointCount\);/);
  // As wide as the lyrics, from the tabs' left edge to the buttons' right edge: no hole beside a pane.
  const style = read('style').replace(/\s+/g, ' ');
  const panes = [
    style.match(/#ytmls-panel #ytmls-tools-pane \{[^}]*\}/)[0],
    glass.match(/#ytmls-panel > #ytmls-track-offset-popover \{ position[^}]*\}/)[0]
  ];
  for (const pane of panes) {
    assert.match(pane, /width: calc\(100% - var\(--ytmls-tools-inset, 0px\)\)/);
    assert.doesNotMatch(pane, /max-width/);
  }
  // The width is used: the candidates stand two to a row, the timing steps stay by the value.
  assert.match(
    glass,
    /#ytmls-tools-pane:has\(> \.ytmls-candidate-row\):not\(\[hidden\]\) \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, max\(380px, 50% - 4px\)\), 1fr\)\);/
  );
  assert.match(glass, /@container \(min-width: 700px\) \{[^}]*grid-template-columns: auto auto 320px auto auto;/);
});

test('timing pane: each correction shows the lyric at its start', () => {
  const c = vm.createContext({
    STATE: {
      lines: [
        {time: 5, text: 'first'},
        {time: 20, text: 'second'}
      ]
    }
  });
  vm.runInContext(featureSource('timing'), c);
  // Before the lyrics or in a gap: the next line.
  assert.equal(c.trackTimingLyricAt(0, 100), 'first');
  c.ytmlsLyricAt = () => 'second';
  assert.equal(c.trackTimingLyricAt(0.21, 100), 'second');
});

test('review fixes: one fade-in ramp, fades finish when the tab hides, a wave carries on mid-flight, the edited correction stays open', () => {
  const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const bridge = read('extension/page/player-bridge.js');
  const tracking = read('src/content/tracking.js');
  const timing = featureSource('timing');
  assert.match(
    bridge,
    /if \(fade\?\.kind !== 'in' \|\| fade\.media !== media \|\| fade\.rising\) return;\s*fade\.rising = true;/
  );
  assert.match(bridge, /if \(onPlaying && media\) media\.removeEventListener\('playing', onPlaying\);/);
  assert.match(
    bridge,
    /document\.addEventListener\('visibilitychange', \(\) => \{\s*if \(!document\.hidden \|\| !fade\) return;/
  );
  // The running wave is not cancelled before lyricsWaveScroll measures it; the target ignores its offset.
  const scrollFn = tracking.slice(
    tracking.indexOf('function scrollCurrentLineIntoView'),
    tracking.indexOf('if (lyricsWaveScroll(scroller, lineEl, target)) return true;')
  );
  assert.doesNotMatch(scrollFn, /cancelLyricsFollowScroll\(\)/);
  assert.match(scrollFn, /lineRect\.top - lyricsWaveOffset\(lineEl\)/);
  assert.match(timing, /trackTimingSelectedPosition = point\.position;\s*const latest = getTrackTimingPoints/);
});

test('timing pane: opens without a ring on its ×; a step button pressed keeps the focus when the rows are built again', () => {
  const js = featureSource('timing');
  assert.match(js, /pop\.tabIndex = -1;/);
  assert.match(js, /trackTimingPopoverEl\.focus\(\{preventScroll: true\}\);/);
  assert.doesNotMatch(js, /querySelector\('\.ytmls-track-offset-close'\)\?\.focus\(\)/);
  assert.match(js, /const again = pressed && trackTimingPointsEl\.querySelector\(/);
  const glass = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(
    glass.replace(/\s+/g, ' '),
    /html :is\(#ytmls-tools-pane, #ytmls-track-offset-popover\):focus:not\(#_\) \{ outline: none !important; \}/
  );
});

test('text fields: no coloured ring while typing (only a little lighter), in the panes and in every search field', () => {
  const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const rule = (css, start) => {
    const at = css.indexOf(start);
    assert.ok(at >= 0, start);
    return css.slice(at, css.indexOf('}', at));
  };
  for (const [file, start] of [
    ['styles/liquid-glass.css', 'html #ytmls-tools-pane :is(input, textarea):not(#_):focus {'],
    ['styles/apple-shell.css', '.ytmls-am-search:focus-within {'],
    ['popup/popup.css', '.sidebar-search input:focus-visible {'],
    ['backup/backup-page.css', '.search input:focus-visible {']
  ]) {
    const body = rule(read(file), start);
    assert.match(body, /background/, file);
    assert.doesNotMatch(body, /box-shadow|outline: [^n]|border/, file);
  }
  assert.doesNotMatch(read('styles/style.css'), /textarea, select\):focus \{/);
});

test('timing pane: no buttons that shift the whole song (each part has its own); nothing of them is left', () => {
  const files = ['src/content/timing-offset.js', 'src/content/timing-popover.js'].concat(
    ['background/storage-broker.js', 'styles/style.css', 'styles/liquid-glass.css', 'shared/ink-center.js'].map(
      name => 'extension/' + name
    )
  );
  for (const name of files) {
    const text = fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /data-nudge|nudgeTiming|nudgeCurrentTrackTiming|track-nudge|全体を0\.1秒/, name);
  }
});

test('pressing 次へ quickly: a song the player has already left is not searched, and coming back to it shows its lyrics', async () => {
  let live = 'later';
  const shown = [];
  const begun = {local: 0};
  const STATE = {
    manualSearchOverridesLoaded: true,
    pinnedLyricsLoaded: true,
    localLyricsLoaded: true,
    lastTrackKey: null,
    searchGeneration: 0,
    lyricsCache: new Map(),
    videoIdChangedAt: 0
  };
  const c = vm.createContext({
    STATE,
    performance,
    getVideoElement: () => null,
    getFreshPlayerSnapshot: () => (live ? {videoId: live, playerState: 1} : null),
    getVideoId: () => '',
    getPlayerVideoIdFromDom: () => '',
    getStablePlaybackVideoId: () => 'song',
    getTrackInfo: () => ({videoId: 'song', title: '曲', artist: '歌手'}),
    effectiveSearchInfo: i => i,
    titlesLikelySame: () => false,
    openLyricsTabForTrack() {},
    updateLyricsToolsUi() {},
    getLocalLyricsEntry: () => ({updatedAt: 1}),
    getPinnedLyricsEntry: () => null,
    localLyricsResult: () => (begun.local++, {lines: [{time: 1}], syncLevel: 'line'}),
    lyricCandidateIdentity: () => 'local',
    upsertLyricsCandidate() {},
    lyricsCacheKey: () => ''
  });
  vm.runInContext(source('lyrics-show.js') + source('track-search.js'), c);
  c.applyLyricsResult = (result, info) => c.playerIsOnSong(info.videoId) && Boolean(shown.push(info.videoId));
  await c.checkTrackChange();
  assert.equal(begun.local, 0);
  assert.equal(STATE.lastTrackKey, null, 'not taken as searched');
  live = 'song';
  await c.checkTrackChange();
  assert.deepEqual([...shown], ['song']);
  // Without a word from the player: the song last known as playing.
  live = '';
  assert.equal(c.playerIsOnSong('song'), true);
  assert.equal(c.playerIsOnSong('other'), false);
});
