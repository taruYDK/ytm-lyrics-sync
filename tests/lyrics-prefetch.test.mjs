import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {SETTINGS} from './sources.mjs';

const source = name => fs.readFileSync(new URL(`../src/content/${name}`, import.meta.url), 'utf8');

function queueItem(title, byline, duration, selected = false) {
  const text = {'.song-title': title, '.byline': byline, '.duration': duration};
  return {
    hasAttribute: name => name === 'selected' && selected,
    querySelector: sel => (sel in text ? {textContent: text[sel]} : null)
  };
}

function context(extra = {}) {
  const statuses = [];
  const cache = new Map();
  const c = vm.createContext({
    STATE: {
      enabled: true,
      prefetchNextLyrics: true,
      prefetchKeys: new Set(),
      lastTrackKey: 'now',
      lyricsCache: cache,
      isSearching: false
    },
    statuses,
    cache,
    setStatus: text => statuses.push(text),
    setInterval() {},
    setTimeout,
    clearTimeout,
    performance,
    sleep: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 5))),
    getAuthoritativeVideoId: () => 'AAAAAAAAAAA',
    effectiveSearchInfo: info => ({...info}),
    lyricsCacheKey: info => `${info.title}::${info.artist}::${info.videoId}`,
    localLyricsResult: () => null,
    getPinnedLyricsEntry: () => null,
    providerConfigSignature: () => 'sig',
    rememberLyricsInCache: (key, result) => cache.set(key, {...result, _providerSignature: 'sig'}),
    lyricCandidateIdentity: r => r._source,
    inferTrackLanguage: () => 'ja',
    sanitizeCandidateForTrackLanguage: r => r,
    candidateRecommendationScore: r => r.score,
    lyricsLanguageFit: () => 1,
    resultQuality: () => 0,
    document: {
      querySelectorAll: () => [
        queueItem('前の曲', 'A', '3:00'),
        queueItem('今の曲', 'B', '3:10', true),
        queueItem('次の曲', 'C • アルバム', '4:05')
      ]
    },
    ...extra
  });
  vm.runInContext(
    `${source('state.js').slice(source('state.js').indexOf('function trackKeyWanted'))}\n${source('lyrics-prefetch.js')}`,
    c
  );
  return c;
}
const IDS = [{videoId: 'ZZZZZZZZZZZ'}, {videoId: 'AAAAAAAAAAA'}, {videoId: 'BBBBBBBBBBB'}];

test('next song: the queue item after the one playing, with its title, first artist and length', () => {
  const c = context();
  const song = c.nextQueueSong(IDS);
  assert.equal(song.videoId, 'BBBBBBBBBBB');
  assert.equal(song.title, '次の曲');
  assert.equal(song.artist, 'C');
  assert.equal(song.duration, 245);
  // The queue and the ids out of step (still loading): no guess.
  assert.equal(c.nextQueueSong(IDS.slice(0, 2)), null);
});

test('look-ahead: the best lyrics go into the cache, and the panel shows no progress for it', async () => {
  let keySeen = '';
  const c = context({
    providerTasksFor: (info, duration, key) => {
      keySeen = key;
      return [
        {
          key: 'lrclib',
          run: async () => {
            c.providerStatus(keySeen, '検索中…');
            return {_source: 'LRCLIB', syncLevel: 'line', score: 50, lines: [{time: 1, text: 'a'}]};
          }
        },
        {
          key: 'betterLyrics',
          run: async () => ({_source: 'Better Lyrics', syncLevel: 'word', score: 90, lines: [{time: 1, text: 'a'}]})
        },
        {
          key: 'unison',
          run: async () => ({_source: 'plain', syncLevel: 'none', score: 99, lines: [{time: null, text: 'a'}]})
        }
      ];
    }
  });
  const song = c.nextQueueSong(IDS);
  const pending = c.prefetchLyricsFor(song);
  assert.ok(
    c.STATE.prefetchKeys.size === 1 && c.trackKeyWanted([...c.STATE.prefetchKeys][0]),
    'providers keep going for the look-ahead'
  );
  const result = await pending;
  assert.equal(result, 'found:Better Lyrics');
  assert.equal(c.cache.get('次の曲::C::BBBBBBBBBBB')._source, 'Better Lyrics');
  assert.equal(c.STATE.prefetchKeys.size, 0, 'the key is released');
  assert.equal(c.trackKeyWanted(keySeen), false);
  c.providerStatus(keySeen, 'x');
  assert.deepEqual(c.statuses, [], 'nothing written to the lyrics panel');
});

test('look-ahead: nothing to do for songs with saved, pinned or cached lyrics', async () => {
  let searched = 0;
  const tasks = () => {
    searched += 1;
    return [];
  };
  const song = {videoId: 'BBBBBBBBBBB', title: '次の曲', artist: 'C', duration: 245};
  assert.equal(
    await context({providerTasksFor: tasks, localLyricsResult: () => ({})}).prefetchLyricsFor(song),
    'saved'
  );
  assert.equal(
    await context({providerTasksFor: tasks, getPinnedLyricsEntry: () => ({})}).prefetchLyricsFor(song),
    'saved'
  );
  const c = context({providerTasksFor: tasks});
  c.cache.set('次の曲::C::BBBBBBBBBBB', {_providerSignature: 'sig'});
  assert.equal(await c.prefetchLyricsFor(song), 'cached');
  assert.equal(searched, 0);
});

test('providers: progress only for the song on screen, and searches continue for a look-ahead key', () => {
  const providers = source('providers.js');
  assert.doesNotMatch(providers, /\bsetStatus\(/, 'progress goes through providerStatus');
  assert.doesNotMatch(
    providers + source('native-lyrics.js'),
    /trackKey !== STATE\.lastTrackKey/,
    'stale checks use trackKeyWanted'
  );
  const order = JSON.parse(source('../content-order.json'));
  assert.equal(order.indexOf('lyrics-prefetch.js'), order.indexOf('track-search.js') + 1);
});

test('setting: 次の曲の歌詞を先に読み込む is in the settings screen, the backup and the content script', () => {
  const ext = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');
  assert.match(ext('popup/popup.html'), /id="prefetchNextLyricsToggle"/);
  assert.ok(SETTINGS.spec('prefetchNextLyrics'));
});

test('look-ahead starts while a slow provider still searches, once the song on screen shows lyrics', async () => {
  let now = 0;
  let asked = 0;
  const c = context({
    performance: {now: () => now},
    providerTasksFor: () => [],
    ytmlsBridge: {
      listen: fn => {
        setTimeout(() => fn({type: 'queue-info', payload: IDS}));
        return () => {};
      },
      send: () => {
        asked += 1;
      }
    }
  });
  c.STATE.isSearching = true;
  c.STATE.hasLyricsResult = true;
  await c.maybePrefetchNextLyrics();
  now = 7000;
  await c.maybePrefetchNextLyrics();
  assert.equal(asked, 0, 'waits while the search is young');
  assert.match(c.prefetchDiagnostics(), /waiting=current-search-still-running/);
  now = 16000;
  await c.maybePrefetchNextLyrics();
  assert.equal(asked, 1);
  assert.match(c.prefetchDiagnostics(), /next="次の曲 \/ C"/);
  // No lyrics on screen yet: keeps waiting for them.
  const d = context({performance: {now: () => now}, providerTasksFor: () => []});
  d.STATE.isSearching = true;
  d.STATE.hasLyricsResult = false;
  now = 0;
  await d.maybePrefetchNextLyrics();
  now = 30000;
  await d.maybePrefetchNextLyrics();
  assert.match(d.prefetchDiagnostics(), /waiting=current-lyrics-not-found-yet/);
});

test('lyrics found ahead are also kept by video id, for a song that starts with another title or artist', async () => {
  const c = context({
    providerTasksFor: () => [
      {
        key: 'lrclib',
        run: async () => ({_source: 'LRCLIB', syncLevel: 'line', score: 50, lines: [{time: 1, text: 'a'}]})
      }
    ]
  });
  await c.prefetchLyricsFor({videoId: 'BBBBBBBBBBB', title: '次の曲', artist: 'C', duration: 200});
  const taken = c.takePrefetchedLyrics('BBBBBBBBBBB');
  assert.equal(taken._source, 'LRCLIB');
  assert.equal(taken._providerSignature, 'sig');
  assert.equal(c.takePrefetchedLyrics('BBBBBBBBBBB'), null, 'taken once');
  const search = source('track-search.js');
  assert.match(search, /if \(!cachedResult && typeof takePrefetchedLyrics === "function"\)/);
  assert.match(search, /readPrefetchedLyrics\(info\.videoId\)/, 'read, and taken only once shown');
  assert.match(search, /STATE\.lastCacheLookup = `\$\{cacheSource\}:shown@/);
});

test('song start: lyrics at hand skip the waits; look-ahead lyrics only with the title the queue showed', async () => {
  const c = context({
    providerTasksFor: () => [
      {
        key: 'lrclib',
        run: async () => ({_source: 'LRCLIB', syncLevel: 'line', score: 50, lines: [{time: 1, text: 'a'}]})
      }
    ],
    titlesLikelySame: (a, b) => a === b
  });
  await c.prefetchLyricsFor({videoId: 'BBBBBBBBBBB', title: '次の曲', artist: 'C', duration: 200});
  assert.equal(c.peekPrefetchedLyrics('BBBBBBBBBBB', '次の曲'), true);
  assert.equal(
    c.peekPrefetchedLyrics('BBBBBBBBBBB', '前の曲'),
    false,
    'a new id with the previous title waits as before'
  );
  assert.equal(c.peekPrefetchedLyrics('CCCCCCCCCCC', '次の曲'), false);
  const search = source('track-search.js');
  for (const gate of [
    /if \(!lyricsReady && titleMayLagBehind\(baseInfo\)\) return;/,
    /if \(!lyricsReady && !songHasSettled\(key\)\) return;/
  ]) {
    assert.match(search, gate);
  }
  assert.match(
    search,
    /function titleMayLagBehind[\s\S]*?STATE\.endedTransitionPending &&[\s\S]*?info\.videoId === STATE\.observedVideoId && sinceNewId < 300/
  );
  assert.match(search, /STATE\.lyricsCache\.has\(cacheKey\)/);
});

test('next song with すべてリピート: from the end of the queue back to its first song, not to the suggestions', () => {
  const inside = (item, id) => ({...item, closest: sel => (sel === id ? {} : null)});
  const items = [
    queueItem('最初の曲', 'A', '3:00'),
    queueItem('今の曲', 'B', '3:10', true),
    inside(queueItem('おすすめ', 'C', '4:05'), '#automix-contents')
  ];
  const at = mode =>
    context({document: {querySelectorAll: () => items}, outroRepeatMode: () => mode}).nextQueueSong(IDS);
  assert.equal(at('').title, 'おすすめ');
  assert.equal(at('all').title, '最初の曲');
});

test('another next song (シャッフル): looked up ahead as well, the same one not again', async () => {
  const c = context();
  let looks = 0;
  c.maybePrefetchNextLyrics = async () => void looks++;
  vm.runInContext("Object.assign(prefetchState, {forKey: 'now', nextId: 'BBBBBBBBBBB', tries: 9})", c);
  c.prefetchChangedNext('BBBBBBBBBBB');
  assert.equal(looks, 0);
  c.prefetchChangedNext('CCCCCCCCCCC');
  assert.equal(looks, 1);
  assert.equal(vm.runInContext('prefetchState.tries', c), 0);
});

test('review fixes: look-ahead kept until shown; next song not guessed; local lyrics need a fresh title', () => {
  const c = context();
  c.keepPrefetchedLyrics('BBBBBBBBBBB', {_source: 'X', lines: [{time: 1}]}, '次の曲');
  assert.equal(c.readPrefetchedLyrics('BBBBBBBBBBB')._source, 'X');
  assert.equal(c.readPrefetchedLyrics('BBBBBBBBBBB')._source, 'X', 'reading does not remove it');
  // The playing id is not in the queue: no guess from the marked item.
  assert.equal(c.nextQueueSong(IDS, 'NOTINQUEUE1'), null);
  // Without an id: the marked item.
  assert.equal(c.nextQueueSong(IDS, '').videoId, 'BBBBBBBBBBB');
  const search = source('track-search.js');
  assert.match(
    search,
    /const titleMayBeStale = Boolean\(STATE\.lastDisplayedTitle && titlesLikelySame\(info\.title, STATE\.lastDisplayedTitle\) && sameArtist\(info\.artist, STATE\.lastDisplayedArtist\)\)/
  );
  assert.match(search, /!titleMayBeStale && \(getLocalLyricsEntry\(info\.videoId\)/);
  assert.doesNotMatch(
    search.slice(search.indexOf('function lyricsAtHand'), search.indexOf('function titleMayLagBehind')),
    /localLyricsResult\(/,
    'no LRC parse on every tick'
  );
  assert.match(search, /if \(cacheSource === "look-ahead"\) \{\s*takePrefetchedLyrics\(info\.videoId\);/);
});
