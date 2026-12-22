// ---------- Japanese translation under each line (the lyrics "…" menu → 和訳, this song only) ----------
// Uses the browser's own translator (the built-in Translator and LanguageDetector: Chrome 138 and Edge 148
// and later): the lyrics are translated on this computer and are not sent to any server. If the
// content script cannot reach those APIs, the same calls go through the player bridge (page world,
// player-bridge.js 'translation'). Lines already in Japanese are left alone.
const lyricsTranslationCache = new Map(); // `${source}\n${text}` → translation
let lyricsTranslationBridgeId = 0;
const lyricsTranslationWaiting = new Map();

function lyricsTranslationLocal() {
  return typeof globalThis.Translator === 'function' || typeof globalThis.Translator === 'object' ? globalThis : null;
}
function lyricsTranslationViaBridge(op, payload) {
  if (typeof ytmlsBridge === 'undefined') return Promise.reject(Error('unavailable'));
  const id = ++lyricsTranslationBridgeId;
  return new Promise((resolve, reject) => {
    // prepare can download a language (minutes on a slow line); the rest answer quickly. A bridge
    // that is not there at all is found by the short availability check made before prepare.
    const timer = setTimeout(
      () => {
        lyricsTranslationWaiting.delete(id);
        reject(Error('timeout'));
      },
      op === 'prepare' ? 180000 : 30000
    );
    lyricsTranslationWaiting.set(id, {resolve, reject, timer});
    sendToPlayerBridge({type: 'translation', payload: {id, op, ...payload}});
  });
}
if (typeof ytmlsBridge !== 'undefined') {
  ytmlsBridge.listen(message => {
    if (message?.type !== 'translation-result') return;
    const waiting = lyricsTranslationWaiting.get(message.payload?.id);
    if (!waiting) return;
    lyricsTranslationWaiting.delete(message.payload.id);
    clearTimeout(waiting.timer);
    if (message.payload.error) waiting.reject(Error(String(message.payload.error)));
    else waiting.resolve(message.payload.result);
  });
}

// The language of the lyrics as a whole ('en', 'ko', …), or '' when it cannot be told. The kind of
// letters decides when it can (kana: Japanese, Hangul: Korean, Chinese characters only: Chinese);
// Latin letters ask the browser's language detector, and are taken as English if it cannot answer
// (its model may not be on this computer yet).
function lyricsScriptLanguage(sample) {
  const count = re => (sample.match(re) || []).length;
  if (count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)) return 'ja';
  const hangul = count(/\p{Script=Hangul}/gu);
  const han = count(/\p{Script=Han}/gu);
  const latin = count(/\p{Script=Latin}/gu);
  const cyrillic = count(/\p{Script=Cyrillic}/gu);
  const most = Math.max(hangul, han, latin, cyrillic);
  if (!most) return '';
  if (most === hangul) return 'ko';
  if (most === han) return 'zh';
  if (most === cyrillic) return 'ru';
  return 'latin';
}
async function detectLyricsLanguage(text) {
  const sample = String(text || '').slice(0, 2000);
  if (!sample.trim()) return '';
  const script = lyricsScriptLanguage(sample);
  if (script !== 'latin') return script;
  try {
    const api = lyricsTranslationLocal();
    let detected = '';
    if (api && api.LanguageDetector) {
      const detector = await api.LanguageDetector.create();
      const results = await detector.detect(sample);
      detector.destroy?.();
      const best = results?.[0];
      if (best && best.confidence > 0.4 && best.detectedLanguage !== 'und') {
        detected = String(best.detectedLanguage).split('-')[0];
      }
    } else {
      detected = String((await lyricsTranslationViaBridge('detect', {text: sample})) || '');
    }
    if (detected && detected !== 'ja') return detected;
  } catch (_) {}
  return 'en';
}
// 'available' | 'downloadable' | 'downloading' | 'unavailable'
async function lyricsTranslationAvailability(source) {
  const api = lyricsTranslationLocal();
  if (api) return String(await api.Translator.availability({sourceLanguage: source, targetLanguage: 'ja'}));
  return String(await lyricsTranslationViaBridge('availability', {source}));
}
const lyricsTranslators = new Map();
let lyricsTranslationProgress = null; // called with 0..1 while a language downloads
// The translator for a language; creating one may download the language (call it from a click).
function lyricsTranslator(source) {
  if (!lyricsTranslators.has(source)) {
    const api = lyricsTranslationLocal();
    const monitor = m =>
      m.addEventListener('downloadprogress', event => {
        try {
          lyricsTranslationProgress?.(Number(event.loaded) || 0);
        } catch (_) {}
      });
    const made = api
      ? api.Translator.create({sourceLanguage: source, targetLanguage: 'ja', monitor}).then(t => ({
          translate: text => t.translate(text)
        }))
      : lyricsTranslationViaBridge('availability', {source})
          .then(() => lyricsTranslationViaBridge('prepare', {source}))
          .then(() => ({translate: text => lyricsTranslationViaBridge('translate', {source, text})}));
    lyricsTranslators.set(source, made);
    made.catch(() => lyricsTranslators.delete(source));
  }
  return lyricsTranslators.get(source);
}
async function translateLyricsLine(source, text) {
  const key = `${source}\n${text}`;
  if (lyricsTranslationCache.has(key)) return lyricsTranslationCache.get(key);
  const translator = await lyricsTranslator(source);
  const result = String((await translator.translate(text)) || '').trim();
  lyricsTranslationCache.set(key, result);
  if (lyricsTranslationCache.size > 600) lyricsTranslationCache.delete(lyricsTranslationCache.keys().next().value);
  return result;
}
function lyricsLineNeedsTranslation(text) {
  const value = String(text || '').trim();
  // Not Japanese already, and has some letters (not only "♪" or "(Ah)").
  return value.length > 0 && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value) && /\p{L}{2,}/u.test(value);
}
// A short reason why translations cannot be shown, or '' when they can. Kept per lyrics (the same
// lyrics are refreshed several times as readings and settings arrive), until a language is ready.
const lyricsTranslationPrepared = new WeakMap();
async function prepareLyricsTranslation(lines) {
  const known = lyricsTranslationPrepared.get(lines);
  if (known && !(known.availability && known.availability !== 'available')) return known;
  const result = await prepareLyricsTranslationNow(lines);
  if (lines && typeof lines === 'object') lyricsTranslationPrepared.set(lines, result);
  return result;
}
async function prepareLyricsTranslationNow(lines) {
  if (!lyricsTranslationLocal() && typeof ytmlsBridge === 'undefined') {
    return {
      error:
        'このブラウザーでは和訳を使えません（ブラウザーに内蔵の翻訳機能が必要です。パソコン版の Chrome 138 以降、Edge 148 以降で使えます）'
    };
  }
  const source = await detectLyricsLanguage(lines.map(line => line.text || '').join('\n'));
  if (source === 'ja') return {error: '日本語の歌詞のため、和訳なし'};
  if (!source) return {error: '歌詞の言語が分からなかったため、和訳できませんでした'};
  let availability = '';
  try {
    availability = await lyricsTranslationAvailability(source);
  } catch (_) {
    return {
      error:
        'このブラウザーでは和訳を使えません（ブラウザーに内蔵の翻訳機能が必要です。パソコン版の Chrome 138 以降、Edge 148 以降で使えます）'
    };
  }
  if (availability === 'unavailable') {
    return {error: `この言語（${source}）からの和訳には、このブラウザーが対応していません`};
  }
  return {source, availability};
}
