import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The red buttons with a clock of its own.
function setup({ok = true, answers = true, playing = true, here = false, when = 'never'} = {}) {
  let now = 0;
  const timers = [];
  const media = {paused: !playing};
  const page = {track: 'a', url: '/playlist?list=PLx', pressed: [], shuffled: 0, media, opened: 0, asked: []};
  let hear = () => {};
  const source = read('src/apple-shell/album-buttons.js');
  const context = vm.createContext({
    performance: {now: () => now},
    setTimeout: (run, wait) => timers.push({at: now + wait, run}),
    root: {dataset: {ytmlsShuffleOpens: when}},
    openPlayerPage: () => page.opened++,
    location: {
      pathname: '/playlist',
      get search() {
        return page.url.split('/playlist')[1];
      },
      get href() {
        return page.url;
      }
    },
    bridge: {
      listen: listener => {
        hear = listener;
        return () => (hear = () => {});
      },
      send: ({payload}) => {
        page.asked.push(payload.closed);
        if (answers) hear({type: 'play-header-result', payload: {id: payload.id, ok, here}});
      }
    },
    trackState: () => page.track,
    currentVideo: () => media,
    // The round play button pauses or resumes the list that is playing.
    press: el => {
      page.pressed.push(el);
      media.paused = !media.paused;
    },
    shuffleOn: () => page.shuffled > 0,
    transport: {shuffle: () => page.shuffled++}
  });
  vm.runInContext(source.slice(0, source.indexOf("// YouTube Music's own notifications")), context);
  const run = (until, at = {}) => {
    while (now < until) {
      now += 50;
      at[now]?.();
      for (const timer of timers.splice(0)) {
        if (timer.at <= now) timer.run();
        else timers.push(timer);
      }
    }
  };
  return {page, run, shuffle: () => context.shuffleAlbum('再生')};
}

test('red シャッフル: a list that takes a while to start is not paused by the fallback', () => {
  for (const after of [300, 2000, 4500]) {
    const {page, run, shuffle} = setup();
    shuffle();
    run(9000, {[after]: () => (page.track = 'b')});
    assert.deepEqual(page.pressed, []);
    assert.equal(page.media.paused, false);
  }
});

test('setting shuffleOpens: the page of the song playing opens every time, the first time only, or never', () => {
  for (const [when, opened, closed] of [
    ['always', [1, 2, 3], [false, false, false]],
    ['first', [1, 1, 2], [false, true, false]],
    ['never', [0, 0, 0], [true, true, true]]
  ]) {
    for (const here of [false, true]) {
      const {page, run, shuffle} = setup({when, here});
      const seen = [];
      for (const [n, list] of ['PLx', 'PLx', 'PLy'].entries()) {
        page.url = `/playlist?list=${list}`;
        shuffle();
        const at = (n + 1) * 10000;
        // (Paused first, with no song yet: not opened then.)
        run(at, {
          [at - 9500]: () => (page.media.paused = true),
          [at - 9000]: () => {
            if (!here) assert.equal(page.opened, seen.at(-1) || 0);
            page.track = `song ${n}`;
            page.media.paused = false;
          }
        });
        seen.push(page.opened);
      }
      assert.deepEqual(seen, opened, `${when} ${here}`);
      assert.deepEqual(page.asked, closed);
      assert.deepEqual(page.pressed, []);
    }
  }
  assert.match(
    read('extension/page/player-bridge.js'),
    /!payload\.closed[\s\S]{0,400}watchPlaylistEndpointMusicConfig: \{[\s\S]{0,160}'MUSIC_WATCH_PLAYER_MODE_COLLAPSED'/
  );
});

test('red シャッフル: if YouTube Music does not take it, the round play button and shuffle on; never the ⋮ menu', () => {
  for (const how of [{ok: false}, {answers: false}, {ok: true}, {ok: false, playing: false}]) {
    const {page, run, shuffle} = setup(how);
    shuffle();
    run(9000);
    assert.equal(page.media.paused, false);
    assert.equal(page.shuffled, 1);
  }
  assert.doesNotMatch(read('src/apple-shell/album-buttons.js'), /menuButton|ytmusic-menu-popup-renderer/);
});

test('red シャッフル: the endpoint of the シャッフル button in the data, but only one that plays', () => {
  const source = read('extension/page/player-bridge.js');
  const start = source.indexOf('function findShuffle');
  const find = vm.runInNewContext(`(${source.slice(start, source.indexOf('\n  }\n', start) + 4)})`);
  const plays = {watchPlaylistEndpoint: {playlistId: 'PLx'}};
  const icon = {iconType: 'MUSIC_SHUFFLE'};
  assert.equal(find({buttons: [{buttonRenderer: {icon, command: plays}}]}), plays);
  assert.equal(find({buttons: [{toggleButtonRenderer: {defaultIcon: icon, defaultNavigationEndpoint: plays}}]}), plays); // prettier-ignore
  assert.equal(find({buttonViewModel: {iconName: 'SHUFFLE', onTap: {innertubeCommand: plays}}}), plays);
  assert.equal(find({buttonRenderer: {icon, serviceEndpoint: {signalServiceEndpoint: {}}}}), null);
});

test('YouTube Music’s blue 「再生を開始」 bubble is not shown, nor the box around it', () => {
  const css = read('extension/styles/style.css');
  assert.match(
    css,
    /\nyt-bubble-hint-renderer\[style_='BUBBLE_HINT_STYLE_BLUE_TOOLTIP'\],\s*tp-yt-iron-dropdown:has\(yt-bubble-hint-renderer\[style_='BUBBLE_HINT_STYLE_BLUE_TOOLTIP'\]\)\s*\{\s*display: none !important;/
  );
});

// The queue of YouTube Music with its two commands, and the page of a list.
function loadedList({songs = 6, at = 0, queued = songs, grey = 0, more = false, list = 'PLx', cast = ''} = {}) {
  const source = read('extension/page/player-bridge.js');
  const start = source.indexOf('function shuffleLoaded');
  const code = source.slice(start, source.indexOf('\n  }\n', start) + 4);
  const item = (n, playlistId = 'PLx') => ({
    playlistPanelVideoRenderer: {
      navigationEndpoint: {watchEndpoint: {videoId: `v${n}`, playlistSetVideoId: `s${n}`, playlistId}}
    }
  });
  const row = (n, policy) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: {videoId: `v${n}`, playlistSetVideoId: `s${n}`},
      musicItemRendererDisplayPolicy: policy
    }
  });
  const queue = {items: Array.from({length: queued}, (_, n) => item(n)), selectedItemIndex: at};
  const heard = [];
  const id = () =>
    queue.items[queue.selectedItemIndex].playlistPanelVideoRenderer.navigationEndpoint.watchEndpoint.videoId;
  let last = id();
  const store = {
    getState: () => ({queue, castConnectionState: cast}),
    dispatch: ({type, payload}) => {
      if (type === 'RESET_ITEMS') queue.items = payload;
      if (type === 'SET_INDEX') queue.selectedItemIndex = payload;
      if (id() !== last) heard.push((last = id()));
    }
  };
  const contents = Array.from({length: songs}, (_, n) => row(n));
  for (let n = 0; n < grey; n++) contents.push(row(100 + n, 'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT'));
  if (more) contents.push({continuationItemRenderer: {}});
  const page = {
    querySelector: selector =>
      selector.includes('play-button')
        ? {data: {playNavigationEndpoint: {watchEndpoint: {playlistId: list}}}}
        : {data: {contents}}
  };
  const done = vm.runInNewContext(`(${code})()`, {
    rendererData: el => el?.data,
    withPlayerSizeKept: work => work(),
    document: {querySelector: selector => (selector.includes('player-queue') ? {queue: {store}} : page)}
  });
  return {done, heard, queue};
}

test('red シャッフル of the list that is the queue already: shuffled on the spot, one new song at once', () => {
  for (const at of [0, 3, 5]) {
    for (let i = 0; i < 30; i++) {
      const {done, heard, queue} = loadedList({at, grey: 1});
      assert.equal(done, true);
      assert.equal(heard.length, 1, 'no other song is loaded for a moment');
      assert.notEqual(heard[0], `v${at}`);
      assert.equal(queue.selectedItemIndex, 0);
      const ids = queue.items.map(x => x.playlistPanelVideoRenderer.navigationEndpoint.watchEndpoint.videoId);
      assert.deepEqual([...ids].sort(), ['v0', 'v1', 'v2', 'v3', 'v4', 'v5'], 'every song once');
    }
  }
});

test('red シャッフル asks YouTube Music anew when the queue is not the whole list', () => {
  for (const how of [
    {songs: 7, queued: 6}, // one added since
    {songs: 5, queued: 6}, // one removed since
    {more: true},
    {list: 'PLother'},
    {cast: 'CONNECTED'},
    {songs: 1},
    {queued: 6, songs: 0}
  ]) {
    const {done, heard} = loadedList(how);
    assert.equal(done, false, JSON.stringify(how));
    assert.deepEqual(heard, []);
  }
});

test('the size of the player is measured once while a song is loaded, and is its own again after', () => {
  const source = read('extension/page/player-bridge.js');
  const start = source.indexOf('function withPlayerSizeKept');
  const code = source.slice(start, source.indexOf('\n  }\n', start) + 4);
  let measured = 0;
  class Player {
    get clientWidth() {
      measured++;
      return 618;
    }
    get clientHeight() {
      return 348;
    }
  }
  const player = new Player();
  const kept = vm.runInNewContext(`(${code})`, {document: {getElementById: () => player}, Object});
  kept(() => {
    for (let i = 0; i < 20; i++) assert.equal(player.clientWidth, 618);
    assert.equal(player.clientHeight, 348);
  });
  assert.equal(measured, 1);
  assert.throws(() =>
    kept(() => {
      throw new Error('x');
    })
  );
  assert.deepEqual(Object.keys(Object.getOwnPropertyDescriptors(player)), []);
});
