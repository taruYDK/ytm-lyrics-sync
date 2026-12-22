import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const PROVIDER_HELPERS =
  "function trackKeyWanted(k){return Boolean(k)&&(k===STATE.lastTrackKey||Boolean(STATE.prefetchKeys&&STATE.prefetchKeys.has(k)));}function providerStatus(k,t){if(k===STATE.lastTrackKey&&typeof setStatus==='function')setStatus(t);}\n";
const code = PROVIDER_HELPERS + fs.readFileSync(new URL('../src/content/native-lyrics.js', import.meta.url), 'utf8');
const browse = rows => ({
  contents: {
    elementRenderer: {
      newElement: {type: {componentType: {model: {timedLyricsModel: {lyricsData: {timedLyricsData: rows}}}}}}
    }
  }
});
const next = {
  contents: {
    singleColumnMusicWatchNextResultsRenderer: {
      tabbedRenderer: {
        watchNextTabbedResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                endpoint: {
                  browseEndpoint: {
                    browseId: 'MPLYtest',
                    browseEndpointContextSupportedConfigs: {
                      browseEndpointContextMusicConfig: {pageType: 'MUSIC_PAGE_TYPE_TRACK_LYRICS'}
                    }
                  }
                }
              }
            }
          ]
        }
      }
    }
  }
};
const row = (text, start, end) => ({
  lyricLine: text,
  cueRange: {startTimeMilliseconds: start, endTimeMilliseconds: end}
});
test('YouTube Music: validate timing, reject plain/zero timestamps and order rows', () => {
  const c = vm.createContext({});
  vm.runInContext(code, c);
  const parsed = c.parseNativeTimedLyrics(
    browse([row('second', '2000', '3500'), row('first', '1280', '2000'), row('invalid', 0, 0), row('bad', 'NaN', 5000)])
  );
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.lines[0].time, 1.28);
  assert.equal(parsed.syncLevel, 'line');
  assert.equal(c.parseNativeTimedLyrics(browse([row('zero', 0, 0)])), null);
  assert.equal(c.parseNativeTimedLyrics({}), null);
  assert.equal(c.nativeLyricsBrowseId(next), 'MPLYtest');
});
test('YouTube Music: anonymous video-id lookup; no second request after track change', async () => {
  let count = 0;
  const c = vm.createContext({
    STATE: {lastTrackKey: 'track', enabled: true, providerEnabled: {}},
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (url, options) => {
      assert.equal(options.credentials, 'omit');
      assert.equal(options.headers.Authorization, undefined);
      count++;
      const body = JSON.parse(options.body);
      if (count === 1) {
        assert.equal(body.videoId, 'nBs26EgzsS0');
        return {ok: true, json: async () => next};
      }
      assert.equal(body.browseId, 'MPLYtest');
      return {ok: true, json: async () => browse([row('sample', 1280, 2000)])};
    }
  });
  vm.runInContext(code, c);
  assert.equal((await c.fetchFromYouTubeMusic({videoId: 'nBs26EgzsS0'}, 200, 'track')).lines.length, 1);
  assert.equal(count, 2);
  count = 0;
  c.fetch = async () => {
    count++;
    c.STATE.lastTrackKey = 'other';
    return {ok: true, json: async () => next};
  };
  assert.equal(await c.fetchFromYouTubeMusic({videoId: 'nBs26EgzsS0'}, 200, 'track'), null);
  assert.equal(count, 1);
});

test('YouTube Music: sanitized failures, warning throttling and stale-request silence', async () => {
  const logs = [];
  const c = vm.createContext({
    STATE: {lastTrackKey: 'track', enabled: true, providerEnabled: {}},
    AbortController,
    setTimeout,
    clearTimeout,
    console: {warn: m => logs.push(m)},
    fetch: async () => ({ok: false, status: 400})
  });
  vm.runInContext(code, c);
  const run = () => c.fetchFromYouTubeMusic({videoId: 'nBs26EgzsS0'}, 200, 'track');
  assert.equal(await run(), null);
  await run();
  assert.equal(logs.length, 1);
  assert.match(logs[0], /next request-failed HTTP 400/);
  c.fetch = async () => {
    throw new Error('secret-token response-body');
  };
  await run();
  assert.match(logs.at(-1), /network-error/);
  c.fetch = async () => {
    throw Object.assign(new Error('private'), {name: 'AbortError'});
  };
  await run();
  assert.match(logs.at(-1), /timeout/);
  c.fetch = async () => ({
    ok: true,
    json: async () => {
      throw Error('lyrics-body');
    }
  });
  await run();
  assert.match(logs.at(-1), /invalid-json/);
  assert.doesNotMatch(logs.join(' '), /secret-token|private|lyrics-body|nBs26EgzsS0/);
  const count = logs.length;
  c.fetch = async () => {
    c.STATE.lastTrackKey = 'next';
    return {ok: false, status: 403};
  };
  await run();
  assert.equal(logs.length, count);
});

test('YouTube Music: unavailable lyrics are informational while HTTP failures remain warnings', async () => {
  const info = [];
  const warnings = [];
  let count = 0;
  const c = vm.createContext({
    STATE: {lastTrackKey: 'track', enabled: true, providerEnabled: {}},
    AbortController,
    setTimeout,
    clearTimeout,
    console: {info: m => info.push(m), warn: m => warnings.push(m)},
    fetch: async () => ({ok: true, json: async () => (++count === 1 ? next : browse([row('zero', 0, 0)]))})
  });
  vm.runInContext(code, c);
  const run = () => c.fetchFromYouTubeMusic({videoId: 'nBs26EgzsS0'}, 200, 'track');
  assert.equal(await run(), null);
  assert.match(info[0], /timed-lyrics-unavailable/);
  assert.equal(warnings.length, 0);
  c.fetch = async () => ({ok: true, json: async () => ({})});
  await run();
  assert.match(info[1], /lyrics-tab-unavailable/);
  c.fetch = async () => ({ok: false, status: 500});
  await run();
  assert.match(warnings[0], /HTTP 500/);
});
