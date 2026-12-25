import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource, SETTINGS} from './sources.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');

function trackingContext(lines) {
  const panelEl = {dataset: {}};
  const context = {
    STATE: {lines, lyricsOutro: false},
    panelEl,
    performance,
    requestAnimationFrame() {},
    cancelAnimationFrame() {}
  };
  vm.runInNewContext(read('src/content/tracking.js'), context);
  return context;
}

test('outro: dims only after the last sung line has ended; an empty end marker does not count', () => {
  const lines = [
    {time: 10, end: 14, text: 'first'},
    {time: 14, end: 20, text: 'last'},
    {time: 20, end: null, text: ''}
  ];
  const c = trackingContext(lines);
  assert.equal(c.lyricsOutroReached(0, 12), false);
  assert.equal(c.lyricsOutroReached(1, 19), false);
  assert.equal(c.lyricsOutroReached(1, 20.5), true);
  assert.equal(c.lyricsOutroReached(2, 20.1), true);
  // A last line with no end: five seconds after it starts.
  const open = trackingContext([{time: 3, end: null, text: 'only'}]);
  assert.equal(open.lyricsOutroReached(0, 7), false);
  assert.equal(open.lyricsOutroReached(0, 8.5), true);
  c.setLyricsOutro(true);
  assert.equal(c.panelEl.dataset.outro, 'true');
  assert.equal(c.STATE.lyricsOutro, true);
});

test('long word: marked with its hold time from 0.9 seconds, unmarked otherwise', () => {
  const c = trackingContext([]);
  const props = {};
  const classes = new Set();
  const el = {
    classList: {
      contains: n => classes.has(n),
      toggle: (n, on) => {
        if (on) classes.add(n);
        else classes.delete(n);
      }
    },
    style: {
      getPropertyValue: n => props[n] || '',
      setProperty: (n, v) => {
        props[n] = v;
      },
      removeProperty: n => {
        delete props[n];
      }
    }
  };
  c.markLongWord(el, 2.6);
  assert.ok(classes.has('ytmls-word-long'));
  assert.equal(props['--ytmls-word-hold'], '2.60s');
  c.markLongWord(el, 9);
  assert.equal(props['--ytmls-word-hold'], '4.00s');
  c.markLongWord(el, 0.4);
  assert.ok(!classes.has('ytmls-word-long'));
  assert.equal(props['--ytmls-word-hold'], undefined);
});

test('long word: swells no further than its neighbours and the edge of the list leave room for', () => {
  const c = trackingContext([]);
  // Up to two letters the usual 4.5%; a longer one less, the same few hundredths of a letter at each side.
  assert.equal(c.longWordGrow('夢'), '');
  assert.equal(c.longWordGrow('ああ'), '');
  for (const text of ['あなたの', 'どこまでも', 'Supercalifragilistic ']) {
    const letters = [...text.trim()].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.55), 0);
    const side = ((Number(c.longWordGrow(text)) - 1) * letters) / 2;
    assert.ok(side > 0.03 && side < 0.05, text + ' ' + side);
  }
  const css = read('extension/styles/lyrics-motion.css');
  assert.match(css, /transform: translateY\(-0\.15em\) scale\(var\(--ytmls-word-grow, 1\.045\)\);/);
  // The first line's furigana starts below the fade; the glow melts at the left instead of a straight cut.
  const list = read('extension/styles/style.css');
  assert.match(list, /padding: calc\(44px \+ 0\.22em\) 32px 180px;/);
  assert.match(list, /--ytmls-side-fade: linear-gradient\(to right, transparent 0, #000 9px\);/);
  assert.match(list, /mask-composite: intersect;/);
  assert.match(read('extension/styles/player-looks.css'), /mask-image:[^;]*var\(--ytmls-side-fade\);/);
});

test('new motions are wired in and stay still without animations', () => {
  const css = read('extension/styles/lyrics-motion.css');
  assert.match(css, /\.ytmls-word-long\.ytmls-word-current:not\(\.ytmls-word-sung\)/);
  assert.match(css, /html\.ytmls-extra-motion-disabled \.ytmls-return-ring \{ display: none; \}/);
  assert.match(css, /\[data-outro="true"\]/);
  const motion = read('src/content/player-motion.js');
  assert.match(
    motion,
    /function staggerLyricsIn\(scroller\) \{\n    if \(!scroller \|\| typeof requestAnimationFrame !== 'function' \|\| !playerFeedbackEnabled\(\)\) return;/
  );
  const practice = featureSource('practice');
  assert.match(practice, /if\(playerFeedbackEnabled\(\)\)\{flyPracticeCover\(box,true\);/);
  assert.match(
    practice,
    / flyPracticeCover\(box,false\);\n const leaving=box\.melt\?meltFullscreen\(box,false\):box\.animate/
  );
  // The close path without animation returns before the flight.
  assert.match(
    practice,
    /if \(animate === false \|\| !playerFeedbackEnabled\(\)\) \{ box\.coverFlight\?\.cancel\(\); finish\(\); return; \}[\s\S]*flyPracticeCover\(box,false\);/
  );
  assert.match(read('src/content/helpful-ui.js'), /function restartReturnCountdown\(ring, ms\)/);
});

function outroContext({
  repeat = 'NONE',
  prefetched = null,
  next = {videoId: 'NEXTNEXT001', title: '次の曲', artist: 'B', art: 'https://i.ytimg.com/x.jpg'}
} = {}) {
  const appended = [];
  const el = () => {
    const node = {
      children: [],
      classList: new Set(),
      dataset: {},
      hidden: false,
      textContent: '',
      isConnected: true,
      setAttribute() {},
      append(...kids) {
        node.children.push(...kids);
      },
      get firstChild() {
        return node.children[0];
      }
    };
    node.classList.add = node.classList.add.bind(node.classList);
    node.classList.contains = node.classList.has.bind(node.classList);
    return node;
  };
  const host = {isConnected: true, querySelector: () => null, append: card => appended.push(card)};
  const context = {
    STATE: {enabled: true, lyricsOutro: true, lastTrackKey: 'k'},
    document: {
      createElement: el,
      querySelector: s =>
        s === 'ytmusic-player-bar'
          ? {getAttribute: n => (n === 'repeat-mode' ? repeat : null), querySelector: () => null}
          : null,
      querySelectorAll: () => []
    },
    panelEl: host,
    practiceFullscreen: null,
    requestAnimationFrame() {},
    setTimeout,
    performance,
    nextQueueSong: () => next,
    requestQueueIds: async () => [],
    readPrefetchedLyrics: id => (id === next?.videoId ? prefetched : null)
  };
  vm.runInNewContext(read('src/content/outro-next.js'), context);
  return {context, appended};
}

test('outro next: a card with the next song and the first line of its looked-up-ahead lyrics', async () => {
  const {context, appended} = outroContext({prefetched: {lines: [{text: ' '}, {text: 'はじまりの  歌'}]}});
  await context.showOutroNext(true);
  assert.equal(appended.length, 1);
  const text = appended[0].children[1];
  assert.equal(text.children[1].textContent, '次の曲 — B');
  assert.equal(text.children[2].textContent, '「はじまりの 歌」');
  assert.equal(appended[0].children[0].src, 'https://i.ytimg.com/x.jpg');
});

test('outro next: nothing with 1 曲リピート, no next song, or once the outro has ended', async () => {
  assert.equal(
    await (async () => {
      const o = outroContext({repeat: 'ONE'});
      await o.context.showOutroNext(true);
      return o.appended.length;
    })(),
    0
  );
  assert.equal(
    await (async () => {
      const o = outroContext({next: null});
      await o.context.showOutroNext(true);
      return o.appended.length;
    })(),
    0
  );
  const o = outroContext();
  o.context.STATE.lyricsOutro = false;
  await o.context.showOutroNext(true);
  assert.equal(o.appended.length, 0);
  // Without lyrics looked up ahead: the title only, no empty quote line.
  const plain = outroContext();
  await plain.context.showOutroNext(true);
  assert.equal(plain.appended[0].children[1].children[2].hidden, true);
});

test('outro next: the card also comes near the end of a song sung to the end or without times, and is asked for again', async () => {
  let clock = 10000;
  let time = 100;
  const at = async (o, seconds, wait = 5000) => {
    time = seconds;
    clock += wait;
    o.context.checkSongEnd();
    await new Promise(resolve => setTimeout(resolve, 0));
    return o.appended.length;
  };
  const song = (state, answers = () => []) => {
    const o = outroContext();
    Object.assign(o.context, {
      performance: {now: () => clock},
      requestQueueIds: async () => answers(),
      getVideoElement: () => ({addEventListener() {}, removeEventListener() {}}),
      getAuthoritativeDuration: () => 200,
      getAuthoritativePlaybackTime: () => time,
      getAuthoritativeVideoId: () => 'NOWNOWNOW01'
    });
    Object.assign(o.context.STATE, {lyricsOutro: false, ...state});
    o.context.checkSongEnd();
    return o;
  };
  // With lyrics (timed and still being sung, or without times): the last 10 seconds.
  for (const hasSync of [true, false]) {
    const o = song({hasSync, lines: [{text: 'a'}]});
    assert.equal(await at(o, 185), 0);
    assert.equal(await at(o, 191), 1);
    assert.equal(o.context.STATE.lyricsOutro, false, 'not dimmed');
    // The last line ends after the card came: not built anew.
    o.context.STATE.lyricsOutro = true;
    await o.context.showOutroNext(true);
    assert.equal(await at(o, 199), 1);
  }
  // Without lyrics: the last 20.
  assert.equal(await at(song({lines: []}), 185), 1);
  // The queue did not answer in a song's own outro: asked again a second later.
  let asked = 0;
  const late = song({hasSync: true, lines: [{text: 'a'}], lyricsOutro: true});
  late.context.nextQueueSong = () => (asked++ ? {videoId: 'NEXTNEXT001', title: '次の曲'} : null);
  assert.equal(await at(late, 150), 0);
  assert.equal(await at(late, 151, 500), 0);
  assert.equal(await at(late, 153, 1000), 1);
});

test('outro next: シャッフル puts the new next song on the card, 1 曲リピート takes it away and off brings it back', async () => {
  let clock = 10000;
  let next = {videoId: 'NEXTNEXT001', title: '次の曲'};
  let repeat = 'NONE';
  let playing = 'NOWNOWNOW01';
  const o = outroContext();
  const changed = [];
  Object.assign(o.context, {
    performance: {now: () => clock},
    nextQueueSong: () => next,
    prefetchChangedNext: id => changed.push(id),
    getAuthoritativeVideoId: () => playing
  });
  const bar = {getAttribute: n => (n === 'repeat-mode' ? repeat : null), querySelector: () => null};
  o.context.document.querySelector = s => (s === 'ytmusic-player-bar' ? bar : null);
  const shown = () => vm.runInNewContext('song()', {song: () => vm.runInContext('outroNextSong', o.context)});
  const tick = async (ms = 1000) => {
    clock += ms;
    o.context.checkSongEnd();
    await new Promise(resolve => setTimeout(resolve, 0));
    return shown()?.videoId || '';
  };
  await tick();
  assert.equal(await tick(5000), 'NEXTNEXT001');
  assert.equal(await tick(), 'NEXTNEXT001');
  assert.equal(o.appended.length, 1, 'the same song: not built anew');
  // シャッフル: the queue is redrawn (nothing for a moment), then another song is next.
  next = null;
  assert.equal(await tick(), 'NEXTNEXT001');
  next = {videoId: 'NEXTNEXT002', title: '別の曲'};
  assert.equal(await tick(), 'NEXTNEXT002');
  assert.equal(o.appended.length, 2);
  assert.equal(changed.at(-1), 'NEXTNEXT002', 'its lyrics are looked up ahead');
  // リピート: at once, without waiting for the second to pass.
  repeat = 'ONE';
  assert.equal(await tick(300), '');
  repeat = 'NONE';
  assert.equal(await tick(300), 'NEXTNEXT002');
  // The song changes: the card is left as it is (its cover flies to the big one).
  playing = 'NEXTNEXT002';
  next = {videoId: 'NEXTNEXT003', title: 'その次'};
  assert.equal(await tick(), 'NEXTNEXT002');
  // The queue really has no next song any more.
  playing = 'NOWNOWNOW01';
  next = null;
  await tick();
  await tick(5000);
  assert.equal(await tick(), '');
});

test('outro next: its own setting (on at first, kept in backups); off shows no card', async () => {
  const ext = file => read('extension/' + file);
  assert.match(ext('popup/popup.html'), /id="outroNextSongToggle"[^>]*checked/);
  assert.ok(SETTINGS.spec('outroNextSong'));
  const o = outroContext();
  o.context.STATE.outroNextSong = false;
  await o.context.showOutroNext(true);
  assert.equal(o.appended.length, 0);
});

test('outro dim: only with animations on and no reduced motion', () => {
  const css = read('extension/styles/lyrics-motion.css');
  const at = css.indexOf('/* 5. The outro');
  const block = css.slice(at, css.indexOf('/* 6. ', at));
  assert.match(
    block,
    /@media \(prefers-reduced-motion: no-preference\) \{\n  html:not\(\.ytmls-extra-motion-disabled\) #ytmls-panel/
  );
  assert.doesNotMatch(
    block.replace(/html:not\(\.ytmls-extra-motion-disabled\)\s+#ytmls-(panel|fullscreen)/g, ''),
    /#ytmls-(panel|fullscreen)#/
  );
});

// ---------- 2026-12-15 full review ----------
test("review: English lines stay in Korean and Chinese lyrics; only rows on an original line's time go", () => {
  const c = {};
  vm.createContext(c);
  vm.runInContext(read('src/content/language-filter.js'), c);
  c.ko = {
    syncLevel: 'line',
    lines: [
      {time: 1, text: '사랑해 너를 정말로'},
      {time: 1.1, text: 'saranghae neoreul jeongmallo'},
      {time: 5, text: 'Hey, I am so into you'},
      {time: 9, text: '오늘 밤 함께해'},
      {time: 13, text: "Baby baby don't stop"}
    ]
  };
  assert.deepEqual(
    [...vm.runInContext("sanitizeCandidateForTrackLanguage(ko, 'ko')", c).lines.map(l => l.text)],
    ['사랑해 너를 정말로', 'Hey, I am so into you', '오늘 밤 함께해', "Baby baby don't stop"]
  );
  c.zh = {
    syncLevel: 'line',
    lines: [
      {time: 1, text: '我爱你 这是我们的歌'},
      {time: 5, text: 'Hey, I am so into you tonight'}
    ]
  };
  assert.equal(vm.runInContext("sanitizeCandidateForTrackLanguage(zh, 'zh')", c).lines.length, 2);
  c.en = {
    syncLevel: 'line',
    lines: [
      {time: 1, text: 'Hello my friend'},
      {time: 3, text: 'Another english line'}
    ]
  };
  assert.equal(vm.runInContext("sanitizeCandidateForTrackLanguage(en, 'en')", c).lines.length, 2);
});

test('review: the hidden video version after a song in the queue is not its next song', () => {
  const item = (title, counterpart = false) => ({
    hasAttribute: () => false,
    closest: selector => (counterpart && selector === '#counterpart-renderer' ? {} : null),
    querySelector: selector =>
      selector === '.song-title' ? {textContent: title} : selector === '.byline' ? {textContent: 'A'} : null
  });
  const items = [item('今の曲'), item('今の曲', true), item('次の曲'), item('次の曲', true)];
  const c = {
    document: {querySelectorAll: () => items},
    getAuthoritativeVideoId: () => 'NOWNOWNOW01',
    setInterval() {},
    STATE: {}
  };
  vm.runInNewContext(read('src/content/lyrics-prefetch.js'), c);
  const ids = [{videoId: 'NOWNOWNOW01'}, {videoId: 'NOWVIDEO001'}, {videoId: 'NEXTNEXT001'}, {videoId: 'NEXTVIDEO01'}];
  assert.equal(c.nextQueueSong(ids).videoId, 'NEXTNEXT001');
  assert.match(
    read('src/content/fullscreen-now.js'),
    /querySelectorAll\('ytmusic-player-queue-item'\)\]\.filter\(item => !item\.closest\('#counterpart-renderer'\)\)/
  );
});

test('review: a menu switch keeps its new side until its save is done', () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /if\(key!==null\)practicePendingSettings\[id\]=\{\.\.\.\(practicePendingSettings\[id\]\|\|\{\}\),\[key\]:value\};/
  );
  assert.match(
    practice,
    /const prefs=\{\.\.\.practiceGlobal,\.\.\.own,\.\.\.\(practicePendingSettings\[practiceVideoId\(\)\]\|\|\{\}\)\};/
  );
  assert.match(
    practice,
    /\.finally\(\(\)=>\{settle\(\);if\(typeof lyricsToolsEl!=='undefined'\)ensurePracticeControls\(\);\}\)/
  );
});

test("review: the outro card's first line also comes from the next song's own saved lyrics", async () => {
  const o = outroContext();
  o.context.localLyricsResult = id => (id === 'NEXTNEXT001' ? {lines: [{text: '保存した最初の行'}]} : null);
  await o.context.showOutroNext(true);
  assert.equal(o.appended[0].children[1].children[2].textContent, '「保存した最初の行」');
});
