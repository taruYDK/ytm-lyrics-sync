// Runs first in the try-out page (try-page.mjs): stands in for the parts of the browser that only an
// extension has. Everything is kept in this page and is gone when it is closed or loaded again.
(() => {
  'use strict';
  const {manifest, tokens, english} = globalThis.tryPage;
  const listeners = {background: new Set(), page: new Set()};
  const watchers = new Set();
  const stores = {...tryPage.seed, session: {}};
  // An app's own view keeps no localStorage.
  try {
    localStorage.length;
  } catch (_) {
    const kept = new Map();
    const value = {
      getItem: key => kept.get(key) ?? null,
      setItem: (key, text) => kept.set(key, String(text)),
      removeItem: key => kept.delete(key)
    };
    Object.defineProperty(window, 'localStorage', {value});
  }
  const copy = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  // Extension calls answer by a callback or a promise.
  const answer = (work, done) => {
    const result = Promise.resolve().then(work);
    if (typeof done !== 'function') return result;
    result.then(done, () => done(undefined));
  };
  function area(name) {
    const store = stores[name];
    const change = next => {
      const changes = {};
      for (const [key, value] of Object.entries(next)) {
        if (JSON.stringify(store[key]) === JSON.stringify(value)) continue;
        changes[key] = {oldValue: copy(store[key]), newValue: copy(value)};
        if (value === undefined) delete store[key];
        else store[key] = copy(value);
      }
      if (Object.keys(changes).length) setTimeout(() => watchers.forEach(fn => fn(copy(changes), name)));
    };
    const keysOf = keys => (typeof keys === 'string' ? [keys] : keys);
    return {
      get(keys, done) {
        if (typeof keys === 'function') [keys, done] = [null, keys];
        return answer(() => {
          if (keys == null) return copy(store);
          const list = keysOf(keys);
          const found = Array.isArray(list) ? {} : copy(list);
          for (const key of Array.isArray(list) ? list : Object.keys(list)) {
            if (key in store) found[key] = copy(store[key]);
          }
          return found;
        }, done);
      },
      set: (items, done) => answer(() => change(copy(items)), done),
      remove: (keys, done) => answer(() => change(Object.fromEntries(keysOf(keys).map(key => [key, undefined]))), done),
      getBytesInUse: (keys, done) =>
        answer(
          () =>
            (keys == null ? Object.keys(store) : keysOf(keys)).map(k => JSON.stringify(store[k]) || '').join('').length,
          typeof keys === 'function' ? keys : done
        )
    };
  }
  const storage = {
    local: area('local'),
    sync: area('sync'),
    session: area('session'),
    onChanged: {addListener: fn => watchers.add(fn), removeListener: fn => watchers.delete(fn)}
  };
  // What the background would fetch or look up.
  const ready = {
    YTMLS_FETCH: () => ({ok: false, status: 404, data: null}),
    YTMLS_UPDATE_CHECK: () => ({ok: true, latest: {version: manifest.version, checkedAt: Date.now()}}),
    YTMLS_JAPANESE_TOKENS: ({text}) =>
      tokens[text]
        ? {ok: true, tokens: copy(tokens[text])}
        : {ok: false, error: '確認用ページでは、この歌詞の読みは出せません'},
    YTMLS_ENGLISH_READINGS: ({words}) => ({
      ok: true,
      dictionary: Object.fromEntries(words.filter(word => word in english).map(word => [word, english[word]]))
    })
  };
  const runtime = {id: 'try-page', lastError: undefined};
  const send = (to, message) =>
    new Promise((resolve, reject) => {
      if (ready[message?.type]) return resolve(ready[message.type](message));
      let waiting = false;
      for (const fn of listeners[to]) waiting = fn(copy(message), {id: runtime.id}, resolve) === true || waiting;
      if (!waiting) setTimeout(() => reject(new Error('no answer')), 50);
    });
  tryPage.chrome = role =>
    Object.freeze({
      storage,
      runtime: {
        get id() {
          return runtime.id;
        },
        lastError: undefined,
        getManifest: () => manifest,
        getURL: path => `about:ytmls/${path}`,
        sendMessage: (message, done) => answer(() => send('background', message), done),
        onMessage: {addListener: fn => listeners[role === 'background' ? role : 'page'].add(fn)}
      },
      tabs: {
        query: async () => [{id: 1}],
        sendMessage: (id, message) => send('page', message),
        reload: async () => tryPage.location.reload(),
        create: async () => {}
      },
      downloads: {onChanged: {addListener() {}}}
    });
  // As after an update of the extension: its parts in an open page are cut off.
  tryPage.cutOff = () => {
    runtime.id = undefined;
  };
  // The settings and backup pages (try-page-frame.js) ask here.
  const frames = new Set();
  addEventListener('message', async ({data, source}) => {
    if (data?.tryFrameOpen) frames.add(source);
    if (!data?.tryCall) return;
    const reply = {tryAnswer: data.tryCall};
    try {
      const {path, args} = data;
      const target = path.slice(0, -1).reduce((part, name) => part[name], tryPage.chrome('page'));
      reply.value = copy(await target[path.at(-1)](...args));
    } catch (error) {
      reply.error = String(error?.message || error);
    }
    source.postMessage(reply, '*');
  });
  watchers.add((changes, area) => {
    for (const frame of frames) frame.postMessage({tryChanges: changes, area}, '*');
  });
})();
