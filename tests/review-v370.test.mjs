import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');

function offscreen() {
  const workers = [], timers = new Map();
  let nextTimer = 0, listener = null;
  class Worker {
    constructor() { this.sent = []; this.terminated = false; workers.push(this); }
    postMessage(message) { this.sent.push(message); }
    terminate() { this.terminated = true; }
  }
  const context = {
    Worker,
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, {fn, ms}); return id; },
    clearTimeout: id => timers.delete(id),
    chrome: {runtime: {id: 'ext', onMessage: {addListener: fn => { listener = fn; }}}},
  };
  vm.runInNewContext(read('readings-offscreen.js'), context);
  const replies = [];
  const ask = text => { const i = replies.length; replies.push(null); listener({type: 'YTMLS_READING_WORKER', text}, {id: 'ext'}, answer => { replies[i] = answer; }); };
  const fire = id => { const t = timers.get(id); timers.delete(id); t.fn(); };
  return {workers, timers, replies, ask, fire};
}

test('readings: a request that runs out of time fails alone; the others go to a fresh worker', () => {
  const t = offscreen();
  t.ask('一'); t.ask('二'); t.ask('三');
  assert.equal(t.workers.length, 1);
  const firstTimer = [...t.timers.keys()][0];
  t.fire(firstTimer);
  assert.equal(t.replies[0].ok, false, 'the late one fails');
  assert.equal(t.replies[1], null, 'the second is still waiting');
  assert.equal(t.replies[2], null, 'the third is still waiting');
  assert.equal(t.workers[0].terminated, true, 'the stuck worker is stopped');
  assert.equal(t.workers.length, 2, 'a new worker');
  assert.deepEqual(t.workers[1].sent.map(m => m.text), ['二', '三'], 'the waiting ones are sent again');
  t.workers[1].onmessage({data: {id: t.workers[1].sent[0].id, ok: true, tokens: []}});
  assert.equal(t.replies[1].ok, true);
  assert.equal(t.timers.size, 1, 'only the third still has a time limit');
});

test('readings: the worker crashing still fails every waiting request', () => {
  const t = offscreen();
  t.ask('一'); t.ask('二');
  t.workers[0].onerror();
  assert.equal(t.replies[0].ok, false);
  assert.equal(t.replies[1].ok, false);
  assert.equal(t.timers.size, 0);
});

test('背景の設定を初期値に戻す also brings ジャケット背景 back to 動く', () => {
  const src = read('music-glass-popup-details.js');
  const defaults = Function(`${src.match(/const defaults = (\{[^}]*\});/)[0]} return defaults;`)();
  assert.equal(defaults.musicGlassArtwork, true);
  assert.equal(defaults.appleAmbientEnabled, true);
});

test('settings search: clicking a category does not first switch back to the old one', () => {
  const src = read('settings-search.js');
  assert.match(src, /function clear\(restore = true\)/);
  assert.match(src, /if \(restore\) \(links\.find/);
  assert.match(src, /clear\(!event\.target\?\.closest\?\.\('a\[href\^="#settings-"\]'\)\)/);
});

test('no duplicated aria attributes left', () => {
  const shell = read('apple-shell.js');
  assert.doesNotMatch(shell, /(setAttribute\('aria-label', [^\n]*\);)\n\s*\1/);
  const content = read('content.js');
  assert.doesNotMatch(content, /(setAttribute\('aria-label', label\);)\n\s*\1/);
  assert.doesNotMatch(content, /'外部歌詞を表示・検索'/);
});

test('every round × is a drawn icon, centred with no padding', () => {
  const src = name => fs.readFileSync(new URL(`../src/content/${name}`, import.meta.url), 'utf8');
  assert.match(src('lyrics-panel.js'), /paneX\.innerHTML = '<svg viewBox="0 0 12 12"/);
  assert.doesNotMatch(src('lyrics-panel.js'), /paneX\.textContent = "×"/);
  assert.match(src('timing-offset.js'), /class="ytmls-track-offset-close" aria-label="閉じる"><svg/);
  assert.match(read('update-notice.js'), /aria-label="このバージョンの通知を閉じる"><svg/);
  assert.match(read('style.css'), /\.ytmls-pane-x, \.ytmls-track-offset-close, #ytmls-update-notice \.ytmls-update-close, #ytmls-settings-overlay \.ytmls-settings-close\) \{\n\s*display: grid !important; place-items: center !important; padding: 0 !important;/);
});
