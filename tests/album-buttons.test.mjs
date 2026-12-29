import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The red buttons with a clock of its own. `round`: the header has a シャッフル button.
function setup({ok = true, answers = true, round = false, playing = true} = {}) {
  let now = 0;
  const timers = [];
  const media = {paused: !playing};
  const page = {track: 'a', url: '/playlist?list=PLx', pressed: [], shuffled: 0, media};
  let hear = () => {};
  const button = (label, own = false) => ({
    getAttribute: () => (own ? null : label),
    closest: selector => (own && selector === 'ytmusic-shuffle-button' ? {} : null),
    getClientRects: () => [1],
    click: () => page.pressed.push(label)
  });
  const header = {
    querySelectorAll: () => [button('共有'), ...(round ? [button('シャッフル', round === 'nameless')] : [])]
  };
  const source = read('src/apple-shell/album-buttons.js');
  const context = vm.createContext({
    performance: {now: () => now},
    setTimeout: (run, wait) => timers.push({at: now + wait, run}),
    location: {
      get href() {
        return page.url;
      }
    },
    bridge: {
      listen: listener => {
        hear = listener;
        return () => (hear = () => {});
      },
      send: ({payload}) => answers && hear({type: 'play-header-result', payload: {id: payload.id, ok}})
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
  return {page, run, shuffle: () => context.shuffleAlbum(header, '再生')};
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

test('red シャッフル presses YouTube Music’s own シャッフル button once and nothing else, never the ⋮ menu', () => {
  for (const how of [
    {ok: false, round: true},
    {answers: false, round: 'nameless'},
    {ok: true, round: 'nameless'}
  ]) {
    const {page, run, shuffle} = setup(how);
    shuffle();
    run(9000);
    assert.deepEqual(page.pressed, ['シャッフル']);
  }
  // No such button either: the round play button, and shuffle on. The song playing goes on.
  const {page, run, shuffle} = setup({ok: false});
  shuffle();
  run(9000);
  assert.equal(page.media.paused, false);
  assert.equal(page.shuffled, 1);
  assert.doesNotMatch(read('src/apple-shell/album-buttons.js'), /menuButton|ytmusic-menu-popup-renderer/);
});

test('red シャッフル in a list of one’s own: the round button’s endpoint, but not a switch’s', () => {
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

test('red シャッフル: the bridge presses a round button with the shuffle icon, whatever its name', () => {
  const source = read('extension/page/player-bridge.js');
  const start = source.indexOf('function pressRoundShuffle');
  const code = source.slice(start, source.indexOf('\n  }\n', start) + 4);
  const press = (iconType, shown = true) => {
    let pressed = 0;
    const inner = {getClientRects: () => (shown ? [1] : []), click: () => pressed++};
    const el = {data: {icon: {iconType}}, querySelector: () => inner};
    const done = vm.runInNewContext(`(${code})()`, {
      openHeader: () => ({querySelectorAll: () => [{data: null}, el]}),
      rendererData: at => at.data
    });
    return [done, pressed];
  };
  assert.deepEqual(press('MUSIC_SHUFFLE'), [true, 1]);
  assert.deepEqual(press('SHARE'), [false, 0]);
  assert.deepEqual(press('MUSIC_SHUFFLE', false), [false, 0]);
});
