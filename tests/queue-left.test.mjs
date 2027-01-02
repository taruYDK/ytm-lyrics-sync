import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function setup({lengths = ['3:00', '4:00', '3:30'], at = 0, search = '', repeat = '', autoplayHidden = false} = {}) {
  const items = lengths.map((length, i) => ({
    closest: () => null,
    hasAttribute: name => name === 'selected' && i === at,
    querySelector: () => ({textContent: length})
  }));
  const prefetch = read('src/content/lyrics-prefetch.js');
  const context = vm.createContext({
    performance: {now: () => 10000},
    URLSearchParams,
    location: {search},
    outroRepeatMode: () => repeat,
    getVideoElement: () => ({}),
    isLyricsViewVisible: () => false,
    getAuthoritativeDuration: () => 180,
    getAuthoritativePlaybackTime: () => 60,
    document: {querySelectorAll: () => items}
  });
  vm.runInContext(prefetch.match(/function prefetchDuration[\s\S]*?\n\}/)[0], context);
  vm.runInContext(read('src/content/queue-left.js'), context);
  // Only the switch beside the list's name: the list has another .autoplay, never hidden.
  const head = {
    parentElement: {querySelector: query => (query === ':scope > .autoplay' ? {hidden: autoplayHidden} : null)}
  };
  return {left: () => context.queueLeftNow(head), context};
}

test('次のコンテンツ: the songs after this one and the time until the last ends', () => {
  assert.equal(setup().left(), '残り 2 曲・10 分'); // 2:00 of this one + 4:00 + 3:30 = 9:30
  assert.equal(setup({at: 1}).left(), '残り 1 曲・6 分');
  assert.equal(setup({at: 2}).left(), '', 'the last song');
  assert.equal(setup({at: -1}).left(), '', 'playing one of the suggestions');
  assert.equal(setup({lengths: ['3:00', '', '3:30']}).left(), '残り 2 曲');
  const {context} = setup();
  assert.equal(context.queueLeftTime(3600), '1 時間');
  assert.equal(context.queueLeftTime(13740), '3 時間 49 分');
  assert.equal(context.queueLeftTime(10), '1 分');
});

test('次のコンテンツ: no false numbers for a list loaded in part, repeated or without an end', () => {
  assert.equal(setup({autoplayHidden: true}).left(), '残り 2 曲以上');
  assert.equal(setup({repeat: 'all'}).left(), '');
  assert.equal(setup({repeat: 'one'}).left(), '');
  assert.equal(setup({search: '?v=a&list=RDAMVMabc'}).left(), '');
  assert.equal(setup({search: '?v=a&list=RDCLAK5uy_abc'}).left(), '残り 2 曲・10 分');
});

test('次のコンテンツ: nothing is put into YouTube Music’s own element, and suggestions are not counted', () => {
  const js = read('src/content/queue-left.js');
  assert.match(js, /ytmusic-player-queue #contents ytmusic-player-queue-item/);
  assert.doesNotMatch(js, /append|innerHTML|createElement/);
  assert.match(read('extension/styles/style.css'), /content: attr\(data-ytmls-left\)/);
});

test('a player page out of sight is neither measured nor animated: closed, under fullscreen, the lyrics shown', () => {
  const {context} = setup();
  const asked = [];
  context.document.querySelector = selector => (asked.push(selector), null);
  context.queueLeftAt = 0;
  context.updateQueueLeft();
  assert.match(asked[0], /^html:not\(\.ytmls-fullscreen-open\) ytmusic-app-layout\[player-page-open\] /);
  context.isLyricsViewVisible = () => true;
  context.updateQueueLeft();
  assert.equal(asked.length, 1);
  assert.match(
    read('extension/styles/apple-shell.css'),
    /ytmusic-app-layout:not\(\[player-page-open\]\)\s*> ytmusic-player-page\s+tp-yt-paper-spinner-lite\s+:is\(#spinnerContainer, \.spinner-layer, \.circle-clipper, \.circle\) \{\s*animation-play-state: paused !important;/
  );
});
