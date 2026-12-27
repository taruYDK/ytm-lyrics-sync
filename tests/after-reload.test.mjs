import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/content/after-reload.js', import.meta.url), 'utf8');
const ID = 'AAAAAAAAAAA';

// A page after a reload (or not): what it asks of the player, with time running as fast as it can.
async function reopened({
  note,
  type = 'reload',
  path = '/watch',
  shows = ID,
  length = 200,
  touch = false,
  ad = 0,
  late = false,
  playing = false
} = {}) {
  const kept = new Map(note ? [['ytmlsBeforeReload', JSON.stringify(note)]] : []);
  const sent = [];
  // How much was asked for when the cover went.
  let uncovered = null;
  const handlers = {};
  let clock = 0;
  let song = path === '/watch' ? {videoId: shows, duration: length, currentTime: 0} : null;
  let open = path === '/watch';
  let repeat = 'off';
  class HTMLMediaElement {
    paused = true;
    pause() {
      this.paused = true;
      sent.push('pause');
    }
  }
  const media = new HTMLMediaElement();
  media.paused = !playing;
  let chosen = null;
  let deaf = 1;
  const tabs = ['next', 'lyrics', 'related'].map(name => ({
    name,
    click() {
      sent.push('tab ' + name);
      // The first press is lost: the page is still being built.
      if (deaf-- <= 0) chosen = this;
    }
  }));
  const c = vm.createContext({
    URLSearchParams,
    HTMLMediaElement,
    Date,
    JSON,
    Math,
    Number,
    location: {pathname: path, search: '?v=' + ID + '&list=PL1'},
    performance: {now: () => clock, getEntriesByType: () => [{type}]},
    setTimeout: (run, ms) => {
      clock += ms;
      setImmediate(run);
    },
    sessionStorage: {
      getItem: k => kept.get(k) ?? null,
      setItem: (k, v) => kept.set(k, v),
      removeItem: k => kept.delete(k)
    },
    addEventListener: (name, run) => (handlers[name] = run),
    document: {
      documentElement: {classList: {add: name => sent.push('+' + name), remove: () => {}}},
      querySelector: s =>
        s === 'ytmusic-app-layout'
          ? {hasAttribute: () => open}
          : s === 'ytmusic-player'
            ? {hasAttribute: () => Boolean(ad && ad-- > 0)}
            : {},
      addEventListener: (name, run) => (handlers[name] = run),
      removeEventListener: name => delete handlers[name]
    },
    warmJapaneseReadings() {},
    STATE: {enabled: true, settingsLoaded: true, lines: [1]},
    practiceFullscreen: null,
    lyricsReadingsBusy: false,
    YTM_BAR_COVER: '.image',
    ytmlsReloadCover: {leave: () => (uncovered ??= sent.length)},
    practiceHasSong: () => true,
    openPracticeFullscreen: () => sent.push('fullscreen'),
    getFreshPlayerSnapshot: () => song,
    getAuthoritativeVideoId: () => song?.videoId || '',
    getAuthoritativePlaybackTime: () => song?.currentTime,
    getAuthoritativeDuration: () => song?.duration,
    getVideoElement: () => media,
    getPlayerPageTabs: () => tabs,
    getSelectedPlayerTab: () => chosen,
    ytmBar: () => ({
      querySelector: () => null,
      click: () => {
        sent.push('page closed');
        open = false;
      }
    }),
    ytmlsAppleControls: {
      hasRepeat: () => true,
      repeatMode: () => repeat,
      transport: {repeat: () => (repeat = {off: 'all', all: 'one', one: 'off'}[repeat])}
    },
    requestPlayerSeek: (id, time) => {
      sent.push('seek ' + Math.round(time));
      song.currentTime = time;
      // Seeking starts a song that has not started yet.
      media.paused = false;
      handlers.play?.({target: media});
    },
    requestPlayerToggle: () => {
      sent.push('play');
      media.paused = false;
    },
    sendToPlayerBridge: message => {
      sent.push(`${message.type} ${message.payload.videoId} ${message.payload.list} ${message.payload.time}`);
      song = {videoId: message.payload.videoId, duration: length, currentTime: 0};
      open = true;
    }
  });
  c.globalThis = c;
  vm.runInContext(source, c);
  if (late) {
    // The settings come after the page.
    Object.assign(c.STATE, {enabled: undefined, settingsLoaded: undefined});
    setImmediate(() => Object.assign(c.STATE, {enabled: true, settingsLoaded: true}));
  }
  const done = c.restoreAfterReload();
  if (touch) (touch === true ? handlers.pointerdown : handlers.keydown)({isTrusted: true, ...touch});
  await done;
  assert.notEqual(uncovered, null, 'the cover never stays');
  return {uncovered, sent, media, kept, handlers, repeat: () => repeat, song};
}
const note = more => ({
  at: Date.now(),
  videoId: ID,
  list: 'PL1',
  time: 83,
  duration: 200,
  paused: false,
  pageOpen: true,
  tab: -1,
  fullscreen: false,
  repeat: 'off',
  ...more
});

test('after a reload on the Now Playing page: back to the place in the song, repeat, tab and fullscreen lyrics', async () => {
  const r = await reopened({note: note({repeat: 'one', tab: 2, fullscreen: true})});
  assert.deepEqual(r.sent, ['seek 83', 'tab related', 'tab related', 'fullscreen']);
  assert.equal(r.uncovered, 4, 'seen once the fullscreen is there');
  assert.equal(r.repeat(), 'one');
  assert.equal(r.media.paused, false);
  assert.equal(r.handlers.play, undefined, 'nothing listens on afterwards');
});
test('paused before the reload: paused after it, at the same place', async () => {
  const r = await reopened({note: note({paused: true})});
  assert.deepEqual(r.sent, ['seek 83', 'pause']);
  assert.equal(r.media.paused, true);
});
test('reloaded on another page: the song comes back in its list, and that page stays', async () => {
  const r = await reopened({note: note({pageOpen: false}), path: '/search'});
  // Asked for from its place on; the page it opens is out of sight.
  assert.deepEqual(r.sent.slice(0, 2), ['+ytmls-reopening', `play-song ${ID} PL1 83`]);
  assert.ok(r.sent.includes('page closed'));
});
test('left alone: not a reload, an old note, another song, or a press by the person meanwhile', async () => {
  assert.deepEqual((await reopened({note: note(), type: 'navigate'})).sent, []);
  assert.deepEqual((await reopened({note: note({at: Date.now() - 600000})})).sent, []);
  assert.deepEqual((await reopened({note: note(), shows: 'BBBBBBBBBBB'})).sent, []);
  assert.deepEqual((await reopened({note: note(), length: 15})).sent, [], 'an advertisement');
  assert.deepEqual((await reopened({note: note({paused: true}), touch: true})).sent, []);
  const early = await reopened({note: note({paused: true}), playing: true});
  assert.deepEqual([early.sent[0], early.media.paused], ['pause', true], 'started before the script was there');
  const chose = await reopened({note: note({fullscreen: true, repeat: 'one', tab: 2}), touch: true});
  assert.deepEqual([chose.sent, chose.repeat()], [[], 'off'], 'nor does anything open later by itself');
  const held = await reopened({note: note(), touch: {type: 'keydown', key: 'r', ctrlKey: true, repeat: true}});
  assert.deepEqual(held.sent, ['seek 83'], 'Ctrl+R still held down is no choice');
  const skipped = await reopened({note: note(), touch: true, ad: 1});
  assert.deepEqual(skipped.sent, ['seek 83'], '広告をスキップ pressed: the song still goes on');
  assert.deepEqual((await reopened({note: note(), late: true})).sent, ['seek 83'], 'settings read late');
  const near = await reopened({note: note({time: 199})});
  assert.deepEqual(near.sent, ['play'], 'at its very end: from the start');
});
test('the cover over a page being put back: only after a reload of the Now Playing page or the fullscreen', () => {
  const code = fs.readFileSync(new URL('../extension/page/reload-cover.js', import.meta.url), 'utf8');
  const covered = (note, type = 'reload') => {
    const put = [];
    const el = () => ({style: {}, setAttribute() {}, append: child => put.push(child.src)});
    const c = vm.createContext({
      Date,
      JSON,
      Image: function () {
        return el();
      },
      sessionStorage: {getItem: () => (note ? JSON.stringify(note) : null)},
      performance: {getEntriesByType: () => [{type}]},
      document: {createElement: el, addEventListener() {}, documentElement: {append: () => put.push('cover')}},
      addEventListener() {},
      setTimeout() {},
      clearTimeout() {}
    });
    c.globalThis = c;
    vm.runInContext(code, c);
    return put;
  };
  const cover = 'https://lh3.googleusercontent.com/a=w544-h544-l90-rj';
  assert.deepEqual(covered(note({cover})), [cover, 'cover']);
  assert.deepEqual(covered(note({cover: 'https://example.com/x.png'})), ['cover'], 'only the song pictures');
  assert.deepEqual(covered(note({cover, pageOpen: false})), []);
  assert.deepEqual(covered(note({cover, at: Date.now() - 600000})), []);
  assert.deepEqual(covered(note({cover}), 'navigate'), []);
  assert.deepEqual(covered(null), []);
  const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  const early = manifest.content_scripts.find(entry => entry.js.includes('page/reload-cover.js'));
  assert.equal(early.run_at, 'document_start');
});
test('what is noted as the page goes away, used once', async () => {
  const r = await reopened({});
  r.song.currentTime = 42;
  r.handlers.pagehide();
  const kept = JSON.parse(r.kept.get('ytmlsBeforeReload'));
  assert.deepEqual([kept.videoId, kept.time, kept.list, kept.pageOpen, kept.paused], [ID, 42, 'PL1', true, true]);
  assert.equal((await reopened({note: note()})).kept.size, 0);
});

test('the extension put in or reloaded: open YouTube Music tabs are reloaded, with no question where the old one hears it', async () => {
  const file = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const asked = [];
  const reloaded = [];
  let installed;
  const chrome = {
    runtime: {onInstalled: {addListener: run => (installed = run)}},
    tabs: {
      query: async ({url}) => {
        assert.equal(url, 'https://music.youtube.com/*');
        return [
          {id: 1, status: 'complete'},
          {id: 2, status: 'loading'},
          {id: 3, status: 'unloaded', discarded: true},
          {id: 4, status: 'complete'}
        ];
      },
      reload: async id => reloaded.push(id)
    },
    scripting: {
      executeScript: async ({target, func}) => {
        asked.push(target.tabId);
        if (target.tabId === 4) throw Error('cannot be reached');
        assert.match(String(func), /dispatchEvent\(new Event\('ytmls-extension-reloaded'\)\)/);
      }
    }
  };
  vm.runInNewContext(file('extension/background/reload-tabs.js'), {chrome});
  await installed({reason: 'chrome_update'});
  assert.deepEqual(asked, [], 'the browser updated: nothing');
  await installed({reason: 'update'});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(asked, [1, 4], 'not a tab asleep or just being opened');
  assert.deepEqual(reloaded, [4]);
  assert.match(
    file('src/content/remote-fetch.js'),
    /addEventListener\?\.\('ytmls-extension-reloaded', reloadMusicPage\)/
  );
  assert.match(file('extension/background/background.js'), /'reload-tabs\.js'/);
  assert.ok(JSON.parse(file('extension/manifest.json')).permissions.includes('scripting'));
});

test('after a reload the song is not heard from its beginning, and gets its own volume back at its place', () => {
  const code = fs.readFileSync(new URL('../extension/page/reload-sound.js', import.meta.url), 'utf8');
  const open = ({type = 'reload', kept = {}, ad = false} = {}) => {
    let clock = 0;
    let timers = [];
    const listeners = {};
    const seeks = [];
    class HTMLMediaElement {
      loud = 0.8;
      duration = 200;
      currentTime = 0;
      readyState = 4;
      paused = false;
      seeking = false;
      get volume() {
        return this.loud;
      }
      set volume(value) {
        this.loud = value;
      }
      closest() {
        return true;
      }
    }
    class HTMLVideoElement extends HTMLMediaElement {}
    const media = new HTMLVideoElement();
    const listen = {
      addEventListener: (name, run) => (listeners[name] = run),
      removeEventListener: name => delete listeners[name]
    };
    const c = vm.createContext({
      Date,
      JSON,
      Math,
      Object,
      Number,
      HTMLMediaElement,
      HTMLVideoElement,
      sessionStorage: {getItem: () => JSON.stringify(note(kept))},
      performance: {now: () => clock, getEntriesByType: () => [{type}]},
      document: {
        ...listen,
        querySelector: () => ({hasAttribute: () => ad}),
        getElementById: () => ({getVideoData: () => ({video_id: ID}), seekTo: time => seeks.push(time)})
      },
      ...listen,
      setTimeout: (run, ms, arg) => timers.push({run: () => run(arg), at: clock + ms}),
      clearTimeout: id => id && (timers[id - 1] = {at: Infinity})
    });
    vm.runInContext(code, c);
    return {
      media,
      seeks,
      listeners,
      on: name => listeners[name]?.({type: name, target: media}),
      pass: ms => {
        for (const end = clock + ms; clock < end;) {
          clock += 5;
          for (const timer of timers.filter(timer => timer.at <= clock)) {
            timer.at = Infinity;
            timer.run();
          }
        }
      }
    };
  };
  const p = open();
  p.on('loadedmetadata');
  assert.deepEqual([p.media.loud, p.seeks], [0, [83]], 'silent, and sent to its place at once');
  p.media.volume = 0.5;
  assert.deepEqual([p.media.loud, p.media.volume], [0, 0.5], "YouTube Music's own volume is noted, not heard");
  p.on('playing');
  assert.equal(p.media.loud, 0);
  p.media.currentTime = 83;
  p.on('seeked');
  p.pass(300);
  assert.deepEqual([p.media.loud, Object.keys(p.listeners).length], [0.5, 0], 'back, and nothing listens on');
  p.media.volume = 0.3;
  assert.equal(p.media.loud, 0.3);

  const stuck = open();
  stuck.on('playing');
  stuck.pass(3300);
  assert.equal(stuck.media.loud, 0.8, 'never silent for long');
  const pressed = open();
  pressed.on('playing');
  pressed.listeners.pointerdown({type: 'pointerdown'});
  assert.equal(pressed.media.loud, 0.8);
  for (const other of [{type: 'navigate'}, {ad: true}, {kept: {time: 199}}, {kept: {at: 1}}]) {
    const left = open(other);
    left.on('playing');
    assert.deepEqual([left.media.loud, left.seeks], [0.8, []], JSON.stringify(other));
  }
  const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  const early = manifest.content_scripts.find(entry => entry.js.includes('page/reload-sound.js'));
  assert.deepEqual([early.run_at, early.world], ['document_start', 'MAIN']);
});
