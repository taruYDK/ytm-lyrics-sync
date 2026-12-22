let englishDictionaryPromise;
let readingDocumentCreation;
// Whether the readings page is already open. chrome.runtime.getContexts (Chrome 116+) sees it for
// sure; before that, clients.matchAll has to be asked to include pages this worker does not control,
// or an open one could be missed and a second one asked for.
async function readingDocumentOpen(url) {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url]});
    return contexts.length > 0;
  }
  const existing = await clients.matchAll({includeUncontrolled: true, type: 'all'});
  return existing.some(client => client.url === url);
}
async function ensureReadingDocument() {
  if (!readingDocumentCreation) {
    readingDocumentCreation = (async () => {
      const url = chrome.runtime.getURL('background/readings-offscreen.html');
      if (await readingDocumentOpen(url)) return;
      try {
        await chrome.offscreen.createDocument({
          url: 'background/readings-offscreen.html',
          reasons: ['WORKERS'],
          justification: 'Run the bundled Japanese dictionary in a shared worker without blocking music pages.'
        });
      } catch (error) {
        // Opened meanwhile (by another start of this worker): that one is used, once it is there.
        if (!/single offscreen document/i.test(String(error?.message || error))) throw error;
        for (let i = 0; i < 20 && !(await readingDocumentOpen(url)); i++) await new Promise(r => setTimeout(r, 100));
      }
    })().finally(() => {
      readingDocumentCreation = null;
    });
  }
  return readingDocumentCreation;
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === 'YTMLS_ENGLISH_READINGS') {
    if (
      sender.id !== chrome.runtime.id ||
      !Array.isArray(message.words) ||
      message.words.length > 10000 ||
      message.words.some(word => typeof word !== 'string' || word.length > 128 || !/^[a-z]+(?:'[a-z]+)*$/.test(word))
    ) {
      reply({ok: false, error: 'Invalid reading request'});
      return;
    }
    if (!englishDictionaryPromise) {
      englishDictionaryPromise = fetch(chrome.runtime.getURL('vendor/readings/english.json'))
        .then(response => {
          if (!response.ok) throw new Error('英語辞書を読み込めません');
          return response.json();
        })
        .catch(error => {
          englishDictionaryPromise = null;
          throw error;
        });
    }
    englishDictionaryPromise.then(
      dictionary => {
        const readings = Object.create(null);
        for (const word of message.words) {
          if (Object.prototype.hasOwnProperty.call(dictionary, word)) readings[word] = dictionary[word];
        }
        reply({ok: true, dictionary: readings});
      },
      error => reply({ok: false, error: error.message})
    );
    return true;
  }
  if (message?.type !== 'YTMLS_JAPANESE_TOKENS') return;
  if (sender.id !== chrome.runtime.id || typeof message.text !== 'string' || message.text.length > 4000) {
    reply({ok: false, error: 'Invalid reading request'});
    return;
  }
  (async () => {
    await ensureReadingDocument();
    // A page that has only just opened may not be listening yet: asked again a few times.
    for (let attempt = 0; ; attempt++) {
      try {
        return await chrome.runtime.sendMessage({type: 'YTMLS_READING_WORKER', text: message.text});
      } catch (error) {
        if (attempt >= 3 || !/Receiving end does not exist/i.test(String(error?.message || error))) throw error;
        await new Promise(r => setTimeout(r, 150));
      }
    }
  })().then(reply, error => reply({ok: false, error: String(error.message || error)}));
  return true;
});
