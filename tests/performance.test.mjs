import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = p =>
  fs.readFileSync(new URL('../' + (p.startsWith('src/') ? '' : 'extension/') + p, import.meta.url), 'utf8');

test('cache writes coalesce and serialize the latest cache only once', () => {
  const timers = new Map();
  let id = 0;
  let writes = [];
  const c = vm.createContext({
    STATE: {lyricsCache: new Map()},
    setTimeout: fn => {
      timers.set(++id, fn);
      return id;
    },
    clearTimeout: id => timers.delete(id),
    chrome: {storage: {local: {set: data => writes.push(data)}}}
  });
  vm.runInContext(read('src/content/lyrics-storage.js'), c);
  for (let i = 0; i < 4; i++) {
    c.STATE.lyricsCache.set('song', {lines: [{text: String(i)}]});
    c.saveLyricsCacheToStorage();
  }
  assert.equal(timers.size, 1);
  assert.equal(writes.length, 0);
  [...timers.values()][0]();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].ytmlsLyricsCacheV232.song.lines[0].text, '3');
});

// The MAIN-world bridge talks over events named with a key traded through a root attribute.
function bridgeWorld(
  player,
  {now = () => 0, setTimeout = () => 1, clearTimeout = () => {}, querySelector = () => null} = {}
) {
  const listeners = {};
  let posts = 0;
  let lastOut = null;
  class EventTarget {
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    }
    dispatchEvent(event) {
      for (const fn of listeners[event.type] || []) fn(event);
      return true;
    }
  }
  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this._detail = init?.detail;
    }
    get detail() {
      return this._detail;
    }
  }
  const attrs = {};
  const document = Object.assign(new EventTarget(), {
    documentElement: {
      getAttribute: k => attrs[k] ?? null,
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
      removeAttribute: k => {
        delete attrs[k];
      }
    },
    getElementById: () => player,
    querySelector
  });
  const window = {addEventListener() {}};
  const c = vm.createContext({
    window,
    document,
    EventTarget,
    CustomEvent,
    JSON,
    crypto: {randomUUID: () => 'k'},
    performance: {now},
    setTimeout,
    clearTimeout,
    Date
  });
  vm.runInContext(read('page/player-bridge.js'), c);
  const key = attrs['data-ytmls-bridge-key'];
  document.addEventListener(`ytmls-bridge-out-${key}`, e => {
    posts++;
    lastOut = JSON.parse(e.detail);
  });
  const send = message =>
    document.dispatchEvent(new CustomEvent(`ytmls-bridge-in-${key}`, {detail: JSON.stringify(message)}));
  return {send, key, attrs, document, CustomEvent, posts: () => posts, lastOut: () => lastOut};
}

test('bridge throttles metadata, stops while disabled and resumes', () => {
  let now = 0;
  let reads = 0;
  const timers = new Map();
  let id = 0;
  const player = {
    getVideoData() {
      reads++;
      return {video_id: 'a'};
    },
    getCurrentTime: () => now / 1000,
    getDuration: () => 100,
    getPlayerState: () => 1,
    getPlaybackRate: () => 1,
    querySelector: () => null
  };
  const w = bridgeWorld(player, {
    now: () => now,
    setTimeout: fn => {
      timers.set(++id, fn);
      return id;
    },
    clearTimeout: id => timers.delete(id)
  });
  for (let i = 0; i < 10; i++) {
    now += 34;
    const [key, fn] = timers.entries().next().value;
    timers.delete(key);
    fn();
  }
  assert.equal(w.posts(), 10);
  assert.equal(reads, 2);
  assert.equal(w.lastOut().type, 'snapshot');
  w.send({type: 'tracking-config', enabled: false});
  assert.equal(timers.size, 0);
  w.send({type: 'tracking-config', enabled: true});
  assert.equal(timers.size, 1);
  assert.equal(reads, 3);
});

test('offscreen setup is shared and rejects invalid requests', async () => {
  let handler;
  let created = 0;
  const c = vm.createContext({
    clients: {matchAll: async () => []},
    chrome: {
      runtime: {
        id: 'self',
        getURL: p => 'extension://' + p,
        onMessage: {addListener: fn => (handler = fn)},
        sendMessage: async () => ({ok: true, tokens: []})
      },
      offscreen: {
        createDocument: async () => {
          created++;
        }
      }
    }
  });
  vm.runInContext(read('background/readings-service.js'), c);
  const request = () =>
    new Promise(resolve => handler({type: 'YTMLS_JAPANESE_TOKENS', text: '今日'}, {id: 'self'}, resolve));
  const responses = await Promise.all([request(), request()]);
  assert.equal(created, 1);
  assert(responses.every(r => r.ok));
  let rejected;
  handler({type: 'YTMLS_JAPANESE_TOKENS', text: 'x'.repeat(4001)}, {id: 'self'}, r => (rejected = r));
  assert.equal(rejected.ok, false);
});

test('shared dictionary worker terminates after idle and is recreated on demand', () => {
  let listener;
  let worker;
  let created = 0;
  let terminated = 0;
  const timers = new Map();
  let id = 0;
  const c = vm.createContext({
    Worker: class {
      constructor() {
        worker = this;
        created++;
      }
      postMessage(m) {
        this.message = m;
      }
      terminate() {
        terminated++;
      }
    },
    setTimeout: (fn, ms) => {
      timers.set(++id, {fn, ms});
      return id;
    },
    clearTimeout: id => timers.delete(id),
    chrome: {runtime: {id: 'self', onMessage: {addListener: fn => (listener = fn)}}}
  });
  vm.runInContext(read('background/readings-offscreen.js'), c);
  const request = () => listener({type: 'YTMLS_READING_WORKER', text: '今日'}, {id: 'self'}, () => {});
  request();
  request();
  assert.equal(created, 1);
  worker.onmessage({data: {id: 1, ok: true, tokens: []}});
  worker.onmessage({data: {id: 2, ok: true, tokens: []}});
  const idle = [...timers.values()].find(t => t.ms === 300000);
  assert(idle);
  idle.fn();
  assert.equal(terminated, 1);
  request();
  assert.equal(created, 2);
});

test('real dictionary initializes and tokenizes inside worker global without page globals', async () => {
  const {fileURLToPath} = await import('node:url');
  let complete;
  const result = new Promise(resolve => (complete = resolve));
  class XHR {
    open(method, url) {
      this.url = url;
    }
    send() {
      fs.readFile(
        fileURLToPath(new URL('../extension/' + this.url.split('/extension/')[1], import.meta.url)),
        (error, data) => {
          if (error) {
            this.onerror(error);
            return;
          }
          this.status = 200;
          this.response = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
          this.onload();
        }
      );
    }
  }
  const c = vm.createContext({
    URL,
    XMLHttpRequest: XHR,
    setTimeout,
    clearTimeout,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int8Array,
    Int16Array,
    Int32Array,
    ArrayBuffer,
    DataView,
    console,
    location: {href: 'https://local/extension/background/readings-worker.js'},
    postMessage: complete
  });
  c.self = c;
  // As in a worker: the path starts at the worker's own folder.
  c.importScripts = path =>
    vm.runInContext(read(new URL(path, c.location.href).pathname.replace('/extension/', '')), c);
  vm.runInContext(read('background/readings-worker.js'), c);
  c.onmessage({data: {id: 1, text: '今日、私は君へ愛を'}});
  const r = await result;
  assert.equal(r.ok, true);
  assert.equal(r.tokens[0].reading, 'キョウ');
  assert.deepEqual(Object.keys(r.tokens[0]).sort(), ['pronunciation', 'reading', 'surface_form']);
  assert.equal(r.tokens.find(t => t.surface_form === 'は').pronunciation, 'ワ');
  assert.equal(r.tokens.find(t => t.surface_form === 'へ').pronunciation, 'エ');
});

test('bridge toggles current playback and rejects stale or disabled commands', () => {
  let state = 1;
  let plays = 0;
  let pauses = 0;
  const player = {
    getVideoData: () => ({video_id: 'song'}),
    getCurrentTime: () => 0,
    getDuration: () => 100,
    getPlayerState: () => state,
    getPlaybackRate: () => 1,
    querySelector: () => null,
    playVideo() {
      plays++;
      state = 1;
    },
    pauseVideo() {
      pauses++;
      state = 2;
    }
  };
  const w = bridgeWorld(player);
  const send = (videoId = 'song') => w.send({type: 'toggle-playback', payload: {videoId}});
  send();
  assert.equal(pauses, 1);
  send();
  assert.equal(plays, 1);
  state = 3;
  send();
  assert.equal(pauses, 2);
  send('old');
  assert.equal(plays, 1);
  w.send({type: 'tracking-config', enabled: false});
  send();
  assert.equal(plays, 1);
});

test('bridge keeps its channel private: the key leaves the page, other event names and forged JSON are ignored', () => {
  let pauses = 0;
  const player = {
    getVideoData: () => ({video_id: 'song'}),
    getCurrentTime: () => 0,
    getDuration: () => 100,
    getPlayerState: () => 1,
    getPlaybackRate: () => 1,
    querySelector: () => null,
    playVideo() {},
    pauseVideo() {
      pauses++;
    }
  };
  const w = bridgeWorld(player);
  assert.equal(w.key, 'k', 'the bridge left its key for the extension');
  // The extension side takes the key and removes it before the page's scripts run.
  const channel = vm.createContext({
    document: w.document,
    CustomEvent: w.CustomEvent,
    JSON,
    crypto: {randomUUID: () => 'other'},
    globalThis: {}
  });
  channel.globalThis = channel;
  vm.runInContext(read('page/bridge-channel.js'), channel);
  assert.equal(w.attrs['data-ytmls-bridge-key'], undefined, 'nothing left for the page to read');
  const seen = [];
  channel.ytmlsBridge.listen(m => seen.push(m.type));
  channel.ytmlsBridge.send({type: 'toggle-playback', payload: {videoId: 'song'}});
  assert.equal(pauses, 1, 'the extension reaches the bridge');
  w.document.dispatchEvent(
    new w.CustomEvent('ytmls-bridge-in-guess', {
      detail: JSON.stringify({type: 'toggle-playback', payload: {videoId: 'song'}})
    })
  );
  w.document.dispatchEvent(new w.CustomEvent('ytmls-bridge-in-k', {detail: 'not json'}));
  assert.equal(pauses, 1, 'a guessed name or broken message does nothing');
  assert.ok(!read('page/player-bridge.js').includes('postMessage'), 'no window.postMessage left');
});

test('hidden main tick performs no DOM or playback work and resumes when visible', () => {
  let reads = 0;
  const c = vm.createContext({
    document: {hidden: true, readyState: 'loading'},
    window: {addEventListener() {}},
    runtimeAvailable: () => true,
    STATE: {enabled: false},
    updateLyricsTheme: () => reads++,
    ensureLyricsMount() {},
    ensureVideoListener() {},
    ensurePlayerBarTimingControl() {},
    maintainLyricsAutoOpen() {},
    applySettings() {},
    updatePlayerBarHealth() {},
    updateDiagnosticsSummary() {}
  });
  vm.runInContext(read('src/content/main.js'), c);
  for (let i = 0; i < 100; i++) c.tick();
  assert.equal(reads, 0);
  c.document.hidden = false;
  c.tick();
  assert.equal(reads, 1);
});

test('empty state measurements ignore unrelated page and lyric-row updates', () => {
  let frames = [];
  const observers = [];
  const panel = {};
  const doc = {
    documentElement: {classList: {contains: () => false, toggle() {}}},
    querySelector: s => (s === '#ytmls-panel' ? panel : null),
    getElementById: () => null
  };
  const c = vm.createContext({
    document: doc,
    setInterval() {},
    window: {addEventListener() {}},
    requestAnimationFrame: fn => frames.push(fn),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: class {
      constructor(fn) {
        this.fn = fn;
        observers.push(this);
      }
      observe(target, opts) {
        this.opts = opts;
      }
      disconnect() {}
    }
  });
  vm.runInContext(read('page/empty-width.js'), c);
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(observers[0].opts.characterData, true);
  assert.equal(observers[1].opts.characterData, undefined);
  const unrelated = {nodeType: 1, matches: () => false, querySelector: () => null, closest: () => null};
  observers[1].fn([{type: 'childList', addedNodes: [unrelated], removedNodes: []}]);
  observers[0].fn([
    {type: 'characterData', target: {nodeType: 3, parentElement: unrelated}, addedNodes: [], removedNodes: []}
  ]);
  assert.equal(frames.length, 0);
  const status = {...unrelated, closest: () => true};
  observers[0].fn([
    {type: 'characterData', target: {nodeType: 3, parentElement: status}, addedNodes: [], removedNodes: []}
  ]);
  assert.equal(frames.length, 1);
  frames.shift()();
  observers[1].fn([
    {type: 'attributes', attributeName: 'player-page-open', target: unrelated, addedNodes: [], removedNodes: []}
  ]);
  assert.equal(frames.length, 1);
});

test('combined display settings preserve defaults and newer changes', () => {
  let listener;
  let finish;
  const classes = new Map();
  const c = vm.createContext({
    document: {documentElement: {classList: {toggle: (name, value) => classes.set(name, value)}}},
    chrome: {
      runtime: {},
      storage: {
        local: {
          get: (defaults, cb) => {
            const prev = finish;
            finish = () => {
              prev?.();
              cb(defaults);
            };
          }
        },
        onChanged: {addListener: fn => (listener = fn)}
      }
    }
  });
  vm.runInContext(read('page/display-class-settings.js'), c);
  listener({ytmlsPlayerBarCustomEnabled: {newValue: false}}, 'local');
  finish();
  assert.equal(classes.get('ytmls-custom-playerbar'), true);
  assert.equal(classes.has('ytmls-lyrics-motion-lightweight'), false);
  assert.equal(classes.get('ytmls-depth-animation-disabled'), false);
  listener({ytmlsDepthAnimationEnabled: {newValue: false}}, 'local');
  assert.equal(classes.get('ytmls-depth-animation-disabled'), true);
  listener({ytmlsDepthAnimationEnabled: {newValue: true}}, 'sync');
  assert.equal(classes.get('ytmls-depth-animation-disabled'), true);
});

test('tracking skips paused or hidden frames while seek and play force updates', () => {
  const frames = [];
  const events = {};
  let updates = [];
  let fullscreenUpdates = 0;
  const video = {
    isConnected: true,
    paused: true,
    ended: false,
    addEventListener: (name, fn) => (events[name] = fn),
    removeEventListener() {}
  };
  const c = vm.createContext({
    STATE: {enabled: true, hasSync: true, contextInvalidated: false},
    videoEl: null,
    videoTimeUpdateHandler: null,
    videoForceUpdateHandler: null,
    videoEndedHandler: null,
    videoMetadataHandler: null,
    trackingRaf: 0,
    lyricsWasVisible: true,
    practiceFullscreen: null,
    pendingReturnToCurrent: false,
    manualScrollUntil: 0,
    performance: {now: () => 10},
    getVideoElement: () => video,
    getAuthoritativePlaybackTime: () => 17,
    canTrackCurrentPlayback: () => true,
    requestAnimationFrame: fn => {
      frames.push(fn);
      return frames.length;
    },
    syncPracticeFullscreenTracking: () => fullscreenUpdates++
  });
  vm.runInContext(read('src/content/tracking.js'), c);
  c.updateHighlight = (time, force) => {
    updates.push([time, force]);
  };
  c.ensureVideoListener();
  frames.shift()();
  assert.equal(updates.length, 0);
  // Paused: the loop stops instead of waking at every frame.
  assert.equal(frames.length, 0);
  events.seeked();
  assert.deepEqual(updates.at(-1), [17, true]);
  assert.equal(fullscreenUpdates, 1);
  assert.equal(frames.length, 1, 'a seek starts the loop again');
  video.paused = false;
  events.play();
  assert.deepEqual(updates.at(-1), [17, true]);
  assert.equal(frames.length, 1, 'only one loop');
  frames.shift()();
  assert.equal(updates.length, 3);
  assert.equal(frames.length, 1);
  c.lyricsWasVisible = false;
  frames.shift()();
  assert.equal(updates.length, 3);
  assert.equal(frames.length, 0, 'not shown: the loop stops');
  // The tick (every 300ms) starts it again.
  c.practiceFullscreen = {};
  c.ensureVideoListener();
  frames.shift()();
  assert.equal(updates.length, 4);
});

test('watchdog allows resumed display a fresh tracking grace period', () => {
  let now = 10000;
  let recoveries = 0;
  const state = {
    enabled: true,
    hasSync: true,
    trackingEnabled: true,
    healthVideoId: 'song',
    healthPlaybackTime: 8,
    healthPlaybackSampleAt: 9700,
    healthLastAdvanceAt: 9700,
    lyricsAppliedAt: 100,
    lastTrackingPulseAt: 1000,
    lines: [],
    currentIndex: 0
  };
  const c = vm.createContext({
    STATE: state,
    trackingDisplayResumedAt: 10000,
    performance: {now: () => now},
    getFreshPlayerSnapshot: () => ({playerState: 1, currentTime: now / 1000}),
    getAuthoritativeVideoId: () => 'song',
    trackingDisplayVisible: () => true,
    performLyricsResync: () => recoveries++,
    effectiveTimingOffsetMs: () => 0,
    isManualScrollPaused: () => false
  });
  vm.runInContext(read('src/content/health.js'), c);
  c.performLyricsResync = () => recoveries++;
  c.runAutoRecoveryWatchdog();
  assert.equal(recoveries, 0);
  now = 14000;
  c.runAutoRecoveryWatchdog();
  assert.equal(recoveries, 1);
});

test('a paused seek highlights the new row even before the bridge publishes its updated time', () => {
  const frames = [];
  const events = {};
  const video = {
    isConnected: true,
    paused: true,
    ended: false,
    currentTime: 12,
    addEventListener: (type, fn) => {
      events[type] = fn;
    }
  };
  const STATE = {
    enabled: true,
    hasSync: true,
    trackingEnabled: true,
    syncLevel: 'line',
    currentIndex: 0,
    currentWordIndex: -1,
    lines: [{time: 0}, {time: 60}],
    playerSnapshot: {videoId: 'song', currentTime: 12, receivedAt: 100, playerState: 2},
    displayedVideoId: 'song',
    trackStartGuardActive: false
  };
  const c = vm.createContext({
    STATE,
    videoEl: null,
    videoTimeUpdateHandler: null,
    trackingRaf: 0,
    lyricsWasVisible: true,
    pendingReturnToCurrent: false,
    manualScrollUntil: 0,
    performance: {now: () => 100},
    window: {addEventListener() {}},
    requestAnimationFrame: fn => frames.push(fn),
    getVideoElement: () => video,
    getVideoId: () => 'song',
    getPlayerVideoIdFromDom: () => 'song',
    timingOffsetSeconds: () => 0,
    listEl: {children: STATE.lines.map(() => ({classList: {toggle() {}}}))}
  });
  for (const name of ['player-bridge', 'lyrics-storage', 'playback-guard', 'tracking']) {
    vm.runInContext(read('src/content/' + name + '.js'), c);
  }
  c.scrollCurrentLineIntoView = () => true;
  c.ensureVideoListener();
  video.currentTime = 75;
  events.seeked({type: 'seeked'});
  assert.equal(STATE.currentIndex, 1);
  assert.equal(STATE.playerSnapshot.currentTime, 12);
  frames.shift()();
  assert.equal(STATE.currentIndex, 1);
  STATE.playerSnapshot.videoId = 'other';
  video.currentTime = 4;
  events.seeked({type: 'seeked'});
  assert.equal(STATE.currentIndex, 1);
});

test('a seeked event during the track-start guard does not jump to the previous track time', () => {
  const frames = [];
  const events = {};
  const video = {
    isConnected: true,
    paused: false,
    ended: false,
    seeking: false,
    currentTime: 1,
    addEventListener: (type, fn) => {
      events[type] = fn;
    }
  };
  const STATE = {
    enabled: true,
    hasSync: true,
    trackingEnabled: true,
    syncLevel: 'line',
    currentIndex: 0,
    currentWordIndex: -1,
    lines: [{time: 0}, {time: 60}],
    playerSnapshot: {videoId: 'song', currentTime: 1, receivedAt: 100, playerState: 1},
    displayedVideoId: 'song',
    trackStartGuardActive: true,
    trackStartGuardVideoId: 'song',
    trackStartGuardWallAt: 100,
    trackStartGuardMediaAt: 0,
    trackStartGuardLastSafeTime: 0,
    trackStartGuardLastSafeAt: 100
  };
  const c = vm.createContext({
    STATE,
    videoEl: null,
    videoTimeUpdateHandler: null,
    trackingRaf: 0,
    lyricsWasVisible: true,
    pendingReturnToCurrent: false,
    manualScrollUntil: 0,
    performance: {now: () => 100},
    window: {addEventListener() {}},
    requestAnimationFrame: fn => frames.push(fn),
    getVideoElement: () => video,
    getVideoId: () => 'song',
    getPlayerVideoIdFromDom: () => 'song',
    timingOffsetSeconds: () => 0,
    listEl: {children: STATE.lines.map(() => ({classList: {toggle() {}}}))}
  });
  for (const name of ['player-bridge', 'lyrics-storage', 'playback-guard', 'tracking']) {
    vm.runInContext(read('src/content/' + name + '.js'), c);
  }
  c.scrollCurrentLineIntoView = () => true;
  c.ensureVideoListener();
  video.currentTime = 75;
  events.seeked({type: 'seeked'});
  assert.equal(STATE.currentIndex, 0);
});

test('no html:has() rules: the page marks come from empty-width.js', () => {
  for (const name of [
    'styles/lyrics-position.css',
    'styles/lyrics-motion.css',
    'styles/apple-shell.css',
    'styles/liquid-glass.css',
    'styles/music-glass.css',
    'styles/style.css'
  ]) {
    const css = read(name).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(
      css,
      /(^|[\s,}])(html|:root|body)(\.[\w-]+|\[[^\]]*\]|:not\([^()]*\))*:has\(/m,
      `${name}: html:has() makes Chrome recheck the whole page on most changes`
    );
  }
  const js = read('page/empty-width.js');
  assert.match(js, /ytmls-player-page-closed/);
  assert.match(js, /ytmls-lyrics-menu-open/);
});

test("red play on an album or playlist plays the list from its start through the header button's endpoint", () => {
  const endpoint = {watchEndpoint: {playlistId: 'PLx'}};
  let navigated = null;
  const button = {data: {playNavigationEndpoint: endpoint}};
  const header = {querySelector: sel => (sel === 'ytmusic-play-button-renderer' ? button : null)};
  const player = {
    getVideoData: () => ({video_id: 'a'}),
    getCurrentTime: () => 1,
    getDuration: () => 100,
    getPlayerState: () => 1,
    querySelector: () => null
  };
  const w = bridgeWorld(player, {
    querySelector: sel => (sel.includes('ytmusic-responsive-header-renderer') ? header : null)
  });
  // (The bridge dispatches with the built-in captured at load; in this small world it reaches every listener.)
  w.document.addEventListener('yt-navigate', e => {
    navigated = e.detail.endpoint;
  });
  w.send({type: 'play-header', payload: {id: 7}});
  assert.deepEqual(navigated, endpoint);
  assert.deepEqual(w.lastOut(), {type: 'play-header-result', payload: {id: 7, ok: true}});
  button.data = null;
  w.send({type: 'play-header', payload: {id: 8}});
  assert.deepEqual(
    w.lastOut(),
    {type: 'play-header-result', payload: {id: 8, ok: false}},
    'no endpoint: the extension presses the round button instead'
  );
});

test("red shuffle plays the header's シャッフル再生 from its menu data, without opening the menu", () => {
  const endpoint = {watchPlaylistEndpoint: {playlistId: 'PLx', params: 'shuffle'}};
  let navigated = null;
  const menu = {
    data: {
      items: [
        {
          menuNavigationItemRenderer: {
            text: {runs: [{text: 'プレイリストで検索'}]},
            icon: {iconType: 'SEARCH'},
            navigationEndpoint: {searchEndpoint: {}}
          }
        },
        {
          menuNavigationItemRenderer: {
            text: {runs: [{text: 'シャッフル再生'}]},
            icon: {iconType: 'MUSIC_SHUFFLE'},
            navigationEndpoint: endpoint
          }
        }
      ]
    }
  };
  const header = {
    data: {title: {runs: [{text: 'メドレー2'}]}},
    querySelector: () => null,
    querySelectorAll: sel => (sel === 'ytmusic-menu-renderer' ? [menu] : [])
  };
  const player = {
    getVideoData: () => ({video_id: 'a'}),
    getCurrentTime: () => 1,
    getDuration: () => 100,
    getPlayerState: () => 1,
    querySelector: () => null
  };
  const w = bridgeWorld(player, {
    querySelector: sel => (sel.includes('ytmusic-responsive-header-renderer') ? header : null)
  });
  w.document.addEventListener('yt-navigate', e => {
    navigated = e.detail.endpoint;
  });
  w.send({type: 'play-header', payload: {id: 3, shuffle: true}});
  assert.deepEqual(navigated, endpoint);
  assert.deepEqual(w.lastOut(), {type: 'play-header-result', payload: {id: 3, ok: true}});
  // A list of one's own: no such entry, only a round button whose command is kept elsewhere. The same
  // シャッフル再生 is made from the list's id.
  menu.data = {items: [{buttonRenderer: {icon: {iconType: 'MUSIC_SHUFFLE'}, command: {executeEntityCommand: {}}}}]};
  header.querySelector = sel =>
    sel === 'ytmusic-play-button-renderer'
      ? {data: {playNavigationEndpoint: {watchEndpoint: {videoId: 'a', playlistId: 'PLmine'}}}}
      : null;
  w.send({type: 'play-header', payload: {id: 4, shuffle: true}});
  assert.deepEqual(JSON.parse(JSON.stringify(navigated)), {
    watchPlaylistEndpoint: {playlistId: 'PLmine', params: 'wAEB8gECKAE%3D'}
  });
  // One with a song in it only goes to that song when it is in the queue already: not sent as it is.
  menu.data = {
    items: [
      {
        buttonRenderer: {
          icon: {iconType: 'MUSIC_SHUFFLE'},
          command: {watchEndpoint: {videoId: 'b', playlistId: 'PLown'}}
        }
      }
    ]
  };
  w.send({type: 'play-header', payload: {id: 5, shuffle: true}});
  assert.deepEqual(JSON.parse(JSON.stringify(navigated)), {
    watchPlaylistEndpoint: {playlistId: 'PLown', params: 'wAEB8gECKAE%3D'}
  });
  menu.data = null;
  header.querySelector = () => ({data: {playNavigationEndpoint: {watchPlaylistEndpoint: {playlistId: 'RDCLAKx'}}}});
  w.send({type: 'play-header', payload: {id: 6, shuffle: true}});
  assert.equal(navigated.watchPlaylistEndpoint.params, 'wAEB8gECGAE%3D');
});

test('軽量モード was removed: a saved "on" is cleared once, and no class is set', () => {
  const removed = [];
  const classes = new Map();
  const c = vm.createContext({
    document: {documentElement: {classList: {toggle: (name, value) => classes.set(name, value)}}},
    chrome: {
      runtime: {},
      storage: {
        local: {
          get: (d, cb) => cb({...d, ...('musicGlassLightweight' in d ? {musicGlassLightweight: true} : {})}),
          remove: (key, cb) => {
            removed.push(key);
            cb?.();
          }
        },
        onChanged: {addListener() {}}
      }
    }
  });
  vm.runInContext(read('page/display-class-settings.js'), c);
  assert.deepEqual(removed, ['musicGlassLightweight']);
  assert.equal(classes.has('ytmls-lyrics-motion-lightweight'), false);
});

test('light: the menu is measured only on change, the pointer light is not inherited, the line fill writes only the piece it passes', () => {
  const read = p => fs.readFileSync(p, 'utf8');
  const ui = read('src/content/helpful-ui.js');
  const css = read('extension/styles/liquid-glass.css');
  const style = read('extension/styles/style.css');
  const tracking = read('src/content/tracking.js');
  assert.match(ui, /if \(key !== packedMenuFor\) \{ packedMenuFor = key; measureMoreMenu\(menu, body, details\); \}/);
  assert.match(ui, /more\.closest\?\.\('#ytmls-fullscreen'\) \? Infinity/);
  for (const name of ['hot', 'mx', 'my']) {
    assert.match(css, new RegExp(`@property --lg-${name} \\{[^}]*inherits: false;`));
  }
  assert.doesNotMatch(style, /\[style\*="--ytmls-word-progress"\]/);
  assert.match(
    tracking,
    /if \(part\.ytmlsFill !== own\) \{ part\.ytmlsFill = own; part\.style\.setProperty\("--ytmls-word-progress", own\); \}/
  );
  // Leaving an element unrouted puts the shared gain back as well.
  assert.match(
    read('extension/page/player-bridge.js'),
    /if \(!media \|\| !levelRouted\(media, want\)\) \{[\s\S]{0,300}if \(levelValue !== 1\) setLevel\(1, 0\.1\);\s*return;/
  );
});
