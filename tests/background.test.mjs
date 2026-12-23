import test from 'node:test';
import assert from './assert.mjs';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
function harness() {
  let handler;
  const requests = [];
  const timeouts = [];
  const chrome = {
    downloads: {onChanged: {addListener() {}}},
    runtime: {
      id: 'self',
      getURL: p => 'chrome-extension://self/' + p,
      getManifest: () => manifest,
      onMessage: {
        addListener: fn => {
          handler = fn;
        }
      }
    }
  };
  vm.runInNewContext(readFileSync(new URL('../extension/background/background.js', import.meta.url), 'utf8'), {
    chrome,
    importScripts() {},
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    setTimeout: (fn, ms) => {
      timeouts.push(ms);
      return setTimeout(fn, ms);
    },
    clearTimeout,
    fetch: async (url, init) => {
      requests.push({url, init});
      return {ok: true, status: 200, text: async () => '{}', headers: {get: () => null}};
    }
  });
  return {
    requests,
    timeouts,
    send: (message, sender = {id: 'self', url: 'https://music.youtube.com/watch?v=x'}) =>
      new Promise(resolve => handler({type: 'YTMLS_FETCH', ...message}, sender, resolve))
  };
}
test('only approved Content-Type passes; security and internal headers cannot be overridden', async () => {
  const h = harness();
  const result = await h.send({
    url: 'https://lrclib.net/api/search',
    headers: {
      'content-type': 'application/json',
      Authorization: 'secret',
      Cookie: 'secret',
      Host: 'other',
      Origin: 'other',
      Accept: 'bad',
      'Lrclib-Client': 'bad',
      'X-Arbitrary': 'bad'
    }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(h.requests[0].init.headers).sort(), ['Accept', 'Content-Type', 'Lrclib-Client']);
  assert.equal(h.requests[0].init.headers['Content-Type'], 'application/json');
  assert.equal(h.requests[0].init.headers['Lrclib-Client'], `YT-Music-Lyrics-Sync/${manifest.version}`);
});
test('form provider requests retain content type and body but not LRCLIB identifier', async () => {
  const h = harness();
  await h.send({
    url: 'https://lyrics.api.dacubeking.com/test',
    method: 'POST',
    body: 'a=b',
    headers: {'CONTENT-TYPE': 'application/x-www-form-urlencoded;charset=UTF-8'}
  });
  const {init} = h.requests[0];
  assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded;charset=UTF-8');
  assert.equal(init.body, 'a=b');
  assert.equal(init.headers['Lrclib-Client'], undefined);
});
test('unknown content types and CRLF cannot inject headers', async () => {
  for (const value of ['text/html', 'application/json\r\nAuthorization: evil', 'application/json\n', 42]) {
    const h = harness();
    await h.send({url: 'https://lrclib.net/api/search', headers: {'Content-Type': value}});
    assert.equal(h.requests[0].init.headers['Content-Type'], undefined);
  }
});
test('untrusted sender, HTTP and unapproved hostname never reach fetch', async () => {
  const h = harness();
  assert.equal((await h.send({url: 'https://lrclib.net/api/search'}, {id: 'other'})).ok, false);
  // Only this extension's pages and its scripts on YouTube Music; only GET, HEAD and POST.
  assert.equal(
    (await h.send({url: 'https://lrclib.net/api/search'}, {id: 'self', url: 'https://example.com/'})).error,
    'blocked sender'
  );
  assert.equal((await h.send({url: 'https://lrclib.net/api/search', method: 'DELETE'})).error, 'blocked method');
  for (const url of [
    'http://lrclib.net/api/search',
    'https://lrclib.net.evil.example/',
    'https://example.com/',
    'https://lyrics-api.binimum.org/',
    'https://lyrics-storage.binimum.org/'
  ]) {
    assert.equal((await h.send({url})).ok, false);
  }
  assert.equal(h.requests.length, 0);
  // The settings page (the provider test) still may.
  assert.equal(
    (await h.send({url: 'https://lrclib.net/api/search'}, {id: 'self', url: 'chrome-extension://self/popup.html'})).ok,
    true
  );
});

test('fetch timeout: finite bounds and safe defaults', async () => {
  for (const [input, expected] of [
    [undefined, 25000],
    [0, 25000],
    [-1, 25000],
    [Infinity, 25000],
    ['bad', 25000],
    [10, 1000],
    [15000, 15000],
    [1e12, 60000]
  ]) {
    const h = harness();
    await h.send({url: 'https://lrclib.net/api/search', timeoutMs: input});
    assert.equal(h.timeouts[0], expected);
  }
});

test('only the canonical BiniLyrics host remains permitted', async () => {
  for (const old of ['https://lyrics-api.binimum.org/*', 'https://lyrics-storage.binimum.org/*']) {
    assert(!manifest.host_permissions.includes(old));
  }
  assert(manifest.host_permissions.includes('https://lrc.red/*'));
  const h = harness();
  assert.equal((await h.send({url: 'https://lrc.red/api/v1?track=test'})).ok, true);
  assert.equal(h.requests.length, 1);
});
