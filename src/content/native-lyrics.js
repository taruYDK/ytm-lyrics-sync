  // Same-origin, anonymous YouTube Music requests. Never forward cookies or auth tokens.
  const nativeLyricsWarnings = new Map();
  function reportNativeLyricsFailure(endpoint, reason, status) {
    const key = endpoint + ':' + reason;
    const now = Date.now();
    if (nativeLyricsWarnings.has(key) && now - nativeLyricsWarnings.get(key) < 60000) return;
    nativeLyricsWarnings.set(key, now);
    // Never log response bodies, request URLs, lyrics, track IDs or authentication data.
    const code = Number.isInteger(status) && status >= 100 && status <= 599 ? ' HTTP ' + status : '';
    const message = '[YTMLS] YouTube Music: ' + endpoint + ' ' + reason + code;
    if (reason === 'lyrics-tab-unavailable' || reason === 'timed-lyrics-unavailable') console.info(message);
    else console.warn(message);
  }
  function nativeLyricsBrowseId(response) {
    const tabs = response?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs;
    if (!Array.isArray(tabs)) return null;
    for (const item of tabs) {
      const tab = item?.tabRenderer, endpoint = tab?.endpoint?.browseEndpoint;
      const kind = endpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
      if (!tab?.unselectable && kind === 'MUSIC_PAGE_TYPE_TRACK_LYRICS' && typeof endpoint.browseId === 'string') return endpoint.browseId;
    }
    return null;
  }

  function parseNativeTimedLyrics(response) {
    const data = response?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel?.lyricsData;
    if (!Array.isArray(data?.timedLyricsData)) return null;
    const lines = data.timedLyricsData.map(item => {
      const cue = item?.cueRange;
      const start = cue?.startTimeMilliseconds, end = cue?.endTimeMilliseconds;
      if (start == null || end == null || start === '' || end === '') return null;
      const time = Number(start)/1000, finish = Number(end)/1000;
      if (typeof item.lyricLine !== 'string' || !item.lyricLine.trim() || !Number.isFinite(time) || !Number.isFinite(finish) || time < 0 || finish <= time) return null;
      return {text:item.lyricLine,time,end:finish};
    }).filter(Boolean).sort((a,b)=>a.time-b.time);
    if (!lines.length) return null;
    return {lines,syncLevel:'line',_source:'YouTube Music',_providerKey:'youtubeMusic'};
  }

  // Clients YouTube Music accepts for the track page (next) and the timed-lyrics page (browse).
  const YTM_LYRICS_CLIENTS = {next: ['WEB_REMIX', '1.20240101.01.00'], browse: ['ANDROID_MUSIC', '7.21.50']};

  // YouTube Music's own read-only lyrics calls, the only ones made from the page: next (the track
  // page, for the lyrics id) and browse (the lyrics). No cookies or sign-in, no redirects, and at
  // most 8 MiB of answer read (as the background does for the providers).
  const YTM_INTERNAL_ENDPOINTS = new Set(['next', 'browse']);
  const YTM_INTERNAL_MAX_BYTES = 8 * 1024 * 1024;
  async function ytmInternalPost(endpoint, clientName, clientVersion, payload, signal) {
    if (!YTM_INTERNAL_ENDPOINTS.has(endpoint)) throw new Error('blocked endpoint');
    const response = await fetch('https://music.youtube.com/youtubei/v1/' + endpoint + '?prettyPrint=false', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({context: {client: {clientName, clientVersion, hl: 'ja', gl: 'JP'}}, ...payload}),
    });
    return {ok: response.ok, status: response.status, json: () => readLimitedJson(response)};
  }
  async function readLimitedJson(response) {
    const declared = Number(response.headers?.get?.('Content-Length'));
    if (Number.isFinite(declared) && declared > YTM_INTERNAL_MAX_BYTES) throw new SyntaxError('too large');
    if (!response.body?.getReader) return response.json();
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > YTM_INTERNAL_MAX_BYTES) { try { await reader.cancel(); } catch (_) {} throw new SyntaxError('too large'); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function fetchFromYouTubeMusic(info, duration, trackKey) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(info.videoId || '') || !trackKeyWanted(trackKey)) return null;
    const current = () => trackKeyWanted(trackKey) && STATE.enabled !== false && STATE.providerEnabled.youtubeMusic !== false;
    // Failures are reported (diagnostics) only for the song on screen, not for a look-ahead.
    const report = (...args) => { if (trackKey === STATE.lastTrackKey) reportNativeLyricsFailure(...args); };
    async function request(endpoint, clientName, clientVersion, payload) {
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),5000);
      try {
        const response = await ytmInternalPost(endpoint, clientName, clientVersion, payload, controller.signal);
        if (!response.ok) {
          if (current()) report(endpoint, 'request-failed', response.status);
          return null;
        }
        try { return await response.json(); }
        catch (_) {
          if (current()) report(endpoint, 'invalid-json');
          return null;
        }
      } catch (error) {
        if (current()) report(endpoint, error?.name === 'AbortError' ? 'timeout' : 'network-error');
        return null;
      } finally {clearTimeout(timer);}
    }
    try {
      if (!current()) return null;
      const next = await request('next',...YTM_LYRICS_CLIENTS.next,{videoId:info.videoId});
      if (!current() || !next) return null;
      const browseId = nativeLyricsBrowseId(next);
      if (!browseId) { report('next', 'lyrics-tab-unavailable'); return null; }
      const lyrics = await request('browse',...YTM_LYRICS_CLIENTS.browse,{browseId});
      if (!current() || !lyrics) return null;
      const result = parseNativeTimedLyrics(lyrics);
      if (!result) report('browse', 'timed-lyrics-unavailable');
      return result;
    } catch (_) {
      if (current()) report('provider', 'processing-error');
      return null;
    }
  }

  // Provider test from the settings popup: checks YouTube Music's own lyrics for the song
  // playing in this tab. found / notfound (the service answered) / offline / error.
  async function testYouTubeMusicLyrics() {
    const videoId = String(getAuthoritativeVideoId() || '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return {state: 'nosong'};
    // Its own time limit for each of the two calls (one slow call does not eat the other's time).
    let timer = 0, controller = null;
    const post = (endpoint, [clientName, clientVersion], payload) => {
      clearTimeout(timer);
      controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 8000);
      return ytmInternalPost(endpoint, clientName, clientVersion, payload, controller.signal);
    };
    try {
      const next = await post('next', YTM_LYRICS_CLIENTS.next, {videoId});
      if (!next.ok) return {state: 'error', status: next.status};
      const browseId = nativeLyricsBrowseId(await next.json());
      if (!browseId) return {state: 'notfound'};
      const lyrics = await post('browse', YTM_LYRICS_CLIENTS.browse, {browseId});
      if (!lyrics.ok) return {state: 'error', status: lyrics.status};
      return {state: parseNativeTimedLyrics(await lyrics.json()) ? 'found' : 'notfound'};
    } catch (error) {
      return {state: error?.name === 'SyntaxError' ? 'error' : 'offline'};
    } finally { clearTimeout(timer); }
  }

  function bindProviderTestListener() {
    chrome.runtime.onMessage.addListener((message, sender, reply) => {
      if (message?.type !== 'YTMLS_TEST_YTM' || sender.id !== chrome.runtime.id) return;
      testYouTubeMusicLyrics().then(reply, () => reply({state: 'error'}));
      return true;
    });
  }
