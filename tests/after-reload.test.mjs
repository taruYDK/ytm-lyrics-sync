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
      querySelector: s =>
        s === 'ytmusic-app-layout'
          ? {hasAttribute: () => open}
          : s === 'ytmusic-player'
            ? {hasAttribute: () => Boolean(ad && ad-- > 0)}
            : {},
      addEventListener: (name, run) => (handlers[name] = run),
      removeEventListener: name => delete handlers[name]
    },
    STATE: {enabled: true, settingsLoaded: true, lines: [1]},
    practiceFullscreen: null,
    practiceHasSong: () => true,
    openPracticeFullscreen: () => sent.push('fullscreen'),
    getFreshPlayerSnapshot: () => song,
    getAuthoritativeVideoId: () => song?.videoId || '',
    getAuthoritativePlaybackTime: () => song?.currentTime,
    getAuthoritativeDuration: () => song?.duration,
    getVideoElement: () => media,
    getPlayerPageTabs: () => ['next', 'lyrics', 'related'].map(name => ({name, click: () => sent.push('tab ' + name)})),
    getSelectedPlayerTab: () => null,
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
      sent.push(`${message.type} ${message.payload.videoId} ${message.payload.list}`);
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
  return {sent, media, kept, handlers, repeat: () => repeat, song};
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
  assert.deepEqual(r.sent, ['seek 83', 'tab related', 'fullscreen']);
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
  assert.deepEqual(r.sent, [`play-song ${ID} PL1`, 'page closed', 'seek 83']);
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
