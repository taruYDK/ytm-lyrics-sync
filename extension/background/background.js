const MAX_FETCH_RESPONSE_BYTES = 8 * 1024 * 1024;
async function readLimitedResponse(response, controller) {
  const tooLarge = async () => {
    controller.abort();
    try {
      await response.body?.cancel();
    } catch {}
    throw new Error('Response exceeds 8 MiB limit');
  };
  const size = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(size) && size > MAX_FETCH_RESPONSE_BYTES) return tooLarge();
  if (!response.body) return '';
  if (typeof response.body.getReader !== 'function') throw new Error('Streaming response unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FETCH_RESPONSE_BYTES) {
        controller.abort();
        await reader.cancel();
        throw new Error('Response exceeds 8 MiB limit');
      }
      text += decoder.decode(value, {stream: true});
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
importScripts(
  '../shared/settings-schema.js',
  '../shared/backup-validation.js',
  '../shared/backup-download.js',
  'storage-broker.js',
  'readings-service.js',
  'reload-tabs.js',
  'update-service.js'
);
chrome.downloads.onChanged.addListener(delta => {
  YTMLSBackupDownload.noteEnd(delta).catch(() => {});
});
// Cross-origin fetch helper for Manifest V3.
// Provider-specific headers are isolated here to avoid CORS/preflight mistakes.
const FETCH_HOSTS = new Set([
  'lrclib.net',
  'www.lrclib.net',
  'karalyr.com',
  'www.karalyr.com',
  'lyrics-api.boidu.dev',
  'lyrics.api.dacubeking.com',
  'unison.boidu.dev',
  'lrc.red'
]);
// The providers only read (GET) and sign in or search with POST.
const FETCH_METHODS = ['GET', 'HEAD', 'POST'];
// Only the two content types currently needed by our providers.
const FETCH_CONTENT_TYPE = /^(application\/json|application\/x-www-form-urlencoded)(;\s*charset=utf-8)?$/i;

const fetchFailure = error => ({ok: false, status: 0, data: null, error});

// Only this extension's own pages and its scripts on YouTube Music (nothing else should ask).
function mayFetch(sender) {
  const url = String(sender.url || '');
  return (
    sender.id === chrome.runtime.id &&
    (url.startsWith('https://music.youtube.com/') || url.startsWith(chrome.runtime.getURL('')))
  );
}

function fetchHeaders(message, hostname) {
  const headers = {
    Accept:
      message.responseType === 'text'
        ? 'text/event-stream,text/plain,application/xml,text/xml,*/*'
        : 'application/json,*/*'
  };
  // LRCLIB専用。別Providerには絶対に送らない。
  if (hostname === 'lrclib.net' || hostname === 'www.lrclib.net') {
    headers['Lrclib-Client'] = `YT-Music-Lyrics-Sync/${chrome.runtime.getManifest().version}`;
  }
  // Never allow overrides of Accept, Lrclib-Client, Cookie or Authorization.
  const asked = message.headers && typeof message.headers === 'object' ? Object.entries(message.headers) : [];
  for (const [key, value] of asked) {
    if (key.toLowerCase() !== 'content-type' || typeof value !== 'string' || /[\r\n]/.test(value)) continue;
    if (FETCH_CONTENT_TYPE.test(value)) headers['Content-Type'] = value;
  }
  return headers;
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch (_) {
    return null;
  }
}

async function fetchForPage(message) {
  let timeoutId = null;
  try {
    const url = new URL(message.url);
    if (url.protocol !== 'https:' || !FETCH_HOSTS.has(url.hostname)) return fetchFailure('blocked host');
    const method = String(message.method || 'GET').toUpperCase();
    if (!FETCH_METHODS.includes(method)) return fetchFailure('blocked method');

    const controller = new AbortController();
    const asked = Number(message.timeoutMs);
    const timeoutMs = Number.isFinite(asked) && asked > 0 ? Math.max(1000, Math.min(60000, asked)) : 25000;
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const signIn = url.hostname === 'lyrics.api.dacubeking.com' && message.credentials === 'include';
    const init = {
      method,
      headers: fetchHeaders(message, url.hostname),
      cache: 'no-store',
      signal: controller.signal,
      redirect: 'error',
      credentials: signIn ? 'include' : 'omit'
    };
    if (method === 'POST' && message.body != null) init.body = String(message.body);

    const response = await fetch(url.toString(), init);
    const text = await readLimitedResponse(response, controller);
    return {
      ok: response.ok,
      status: response.status,
      data: message.responseType === 'text' ? text : parseJson(text),
      retryAfter: response.headers.get('Retry-After'),
      contentType: response.headers.get('Content-Type') || ''
    };
  } catch (error) {
    return fetchFailure(String(error));
  } finally {
    clearTimeout(timeoutId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.url || message.type !== 'YTMLS_FETCH') return;
  if (!mayFetch(sender)) {
    sendResponse(fetchFailure('blocked sender'));
    return;
  }
  fetchForPage(message).then(sendResponse);
  return true;
});
