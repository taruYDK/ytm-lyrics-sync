// Settings → 歌詞取得 → 提供元をテスト: asks each provider for a song every database has,
// through the background fetcher the content script uses, and shows whether it answered.
(() => {
  'use strict';
  const SONG = {title: 'Shape of You', artist: 'Ed Sheeran', duration: 233};
  const q = encodeURIComponent;
  const PROBES = [
    {key: 'betterLyrics', label: 'Better Lyrics', url: `https://lyrics-api.boidu.dev/getLyrics?s=${q(SONG.title)}&a=${q(SONG.artist)}&d=${SONG.duration}`,
      found: data => typeof data?.ttml === 'string' && data.ttml.includes('<p')},
    // The old sign-in-free door: it now answers 403 (sign-in needed). Searches use the v2 door,
    // which signs in by itself, so a 403 here means "reachable", not "broken".
    {key: 'betterLyrics', label: 'Better Lyrics（統合API）', authOk: true, url: `https://lyrics.api.dacubeking.com/lyrics?song=${q(SONG.title)}&artist=${q(SONG.artist)}&duration=${SONG.duration}`,
      found: data => Boolean(data && ['musixmatchWordByWordLyrics','musixmatchSyncedLyrics','lrclibSyncedLyrics','goLyricsApiTtml','lyrics'].some(key => typeof data[key] === 'string' && data[key].trim()))},
    {key: 'lrclib', label: 'LRCLIB', url: `https://lrclib.net/api/get?track_name=${q(SONG.title)}&artist_name=${q(SONG.artist)}&duration=${SONG.duration}`,
      found: data => typeof data?.syncedLyrics === 'string' && data.syncedLyrics.trim() !== ''},
    {key: 'unison', label: 'Unison', url: `https://unison.boidu.dev/lyrics?song=${q(SONG.title)}&artist=${q(SONG.artist)}&duration=${SONG.duration}`,
      found: data => typeof (data?.data?.lyrics ?? data?.lyrics) === 'string' && (data?.data?.lyrics ?? data?.lyrics).trim() !== ''},
    {key: 'binilyrics', label: 'BiniLyrics', url: `https://lrc.red/api/v1?track=${q(SONG.title)}&artist=${q(SONG.artist)}&duration=${SONG.duration}`,
      found: data => Array.isArray(data?.results) && data.results.length > 0},
    {key: 'karalyr', label: 'Karalyr', url: `https://www.karalyr.com/api/get?track_name=${q(SONG.title)}&artist_name=${q(SONG.artist)}&duration=${SONG.duration}`,
      found: data => typeof data?.syncedLyrics === 'string' && data.syncedLyrics.trim() !== ''},
  ];
  const LABELS = {
    found: '歌詞あり', notfound: '応答あり・見つからず', offline: '接続できません', error: 'エラー',
    slow: '応答が遅い（12秒以上）', disabled: '無効にしています（テストしません）',
    auth: '接続は正常（認証が必要・検索では自動で認証）',
    testing: '確認中…', nosong: '曲を再生するとテストできます', notab: 'YouTube Musicを開いてください',
    reload: 'YouTube Musicのページを再読み込みしてください',
  };

  // Classifies one background fetch result.
  // A request that ran into the 12-second limit is "slow", not "offline" (the service may be up).
  function classify(response, probe, ms = 0) {
    if (!response || response.status === 0) return {state: ms >= 11500 ? 'slow' : 'offline'};
    if (response.status === 404) return {state: 'notfound'};
    if (probe.authOk && (response.status === 401 || response.status === 403)) return {state: 'auth'};
    if (!response.ok) return {state: 'error', status: response.status};
    return {state: probe.found(response.data) ? 'found' : 'notfound'};
  }

  async function runProbe(probe) {
    const started = performance.now();
    let response = null;
    try { response = await chrome.runtime.sendMessage({type: 'YTMLS_FETCH', url: probe.url, responseType: 'json', timeoutMs: 12000}); } catch (_) {}
    const ms = Math.round(performance.now() - started);
    return {...classify(response, probe, ms), ms};
  }

  // Asks the YouTube Music tab that is playing (or in front) first, then the others.
  async function runYouTubeMusicProbe() {
    let tabs = [];
    try { tabs = await chrome.tabs.query({url: 'https://music.youtube.com/*'}); } catch (_) {}
    if (!tabs.length) return {state: 'notab'};
    const rank = tab => (tab.audible ? 4 : 0) + (tab.active ? 2 : 0);
    tabs = [...tabs].sort((a, b) => rank(b) - rank(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
    const started = performance.now();
    let fallback = null;
    // At most the 3 likeliest tabs, and 30 seconds in all (many tabs that do not answer after an
    // extension reload kept the test busy for minutes).
    for (const tab of tabs.slice(0, 3)) {
      const left = 30000 - (performance.now() - started);
      if (left <= 0) break;
      let result = null;
      // At most 15 seconds per tab, and never past the 30 seconds in all: a tab that never answers
      // must not hold the test (and its button).
      try {
        let timer = 0;
        result = await Promise.race([chrome.tabs.sendMessage(tab.id, {type: 'YTMLS_TEST_YTM'}),
          new Promise(resolve => { timer = setTimeout(() => resolve({state: 'error', timedOut: true}), Math.min(15000, left)); })]).finally(() => clearTimeout(timer));
      } catch (_) { continue; }
      if (result?.timedOut) { fallback = fallback || result; continue; }
      if (!result) continue;
      if (result.state !== 'nosong') return {...result, ms: Math.round(performance.now() - started), currentSong: true};
      fallback = fallback || result;
    }
    // The tab is open but its content script does not answer (e.g. the extension was reloaded).
    return fallback || {state: 'reload'};
  }

  function render(list, rows) {
    list.replaceChildren(...rows.map(({label, result}) => {
      const row = document.createElement('li');
      row.className = 'provider-test-row';
      row.dataset.state = result.state;
      const name = document.createElement('span'); name.className = 'provider-test-name'; name.textContent = label;
      const status = document.createElement('span'); status.className = 'provider-test-status';
      let text = LABELS[result.state] || result.state;
      if (result.state === 'error' && result.status) text += `（HTTP ${result.status}）`;
      if (result.currentSong && result.state === 'notfound') text = '接続は正常・再生中の曲の歌詞なし';
      if (Number.isFinite(result.ms) && result.state !== 'testing') text += `・${(result.ms / 1000).toFixed(1)}秒`;
      status.textContent = text;
      row.append(name, status);
      return row;
    }));
  }

  const button = document.getElementById('providerTestButton');
  const list = document.getElementById('providerTestResults');
  if (!button || !list) return;
  // The providers turned off in the settings are shown as such and not asked.
  const enabledProviders = () => new Promise(resolve => {
    try { chrome.storage.sync.get({providerEnabled: {}}, data => resolve((chrome.runtime.lastError ? null : data?.providerEnabled) || {})); }
    catch (_) { resolve({}); }
  });
  button.addEventListener('click', async () => {
    button.disabled = true;
    const enabled = await enabledProviders();
    const on = key => enabled[key] !== false;
    const rows = [{label: 'YouTube Music（再生中の曲）', result: {state: on('youtubeMusic') ? 'testing' : 'disabled'}},
      ...PROBES.map(probe => ({label: probe.label, result: {state: on(probe.key) ? 'testing' : 'disabled'}}))];
    render(list, rows);
    const update = (index, result) => { rows[index].result = result; render(list, rows); };
    // One probe failing in an unexpected way shows as an error on its own row; the button always
    // comes back.
    const safe = (promise, index) => promise.then(result => update(index, result), () => update(index, {state: 'error'}));
    try {
      await Promise.all([
        on('youtubeMusic') ? safe(runYouTubeMusicProbe(), 0) : null,
        ...PROBES.map((probe, index) => (on(probe.key) ? safe(runProbe(probe), index + 1) : null)),
      ]);
    } finally {
      button.disabled = false;
    }
  });
})();
