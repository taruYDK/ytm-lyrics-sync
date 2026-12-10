let readingWorker = null, readingSerial = 0, readingIdleTimer;
// Whether this worker has answered once (its dictionary is loaded).
let readingWorkerReady = false;
const readingRequests = new Map();
const READING_TIMEOUT_MS = 30000;
function stopReadingWorker() {
  readingWorker?.terminate(); readingWorker = null;
  for (const request of readingRequests.values()) { clearTimeout(request.timer); request.reply({ok:false,error:'読み仮名処理が中断されました'}); }
  readingRequests.clear();
}
function startReadingWorker() {
  readingWorker = new Worker('readings-worker.js');
  readingWorkerReady = false;
  readingWorker.onmessage = event => {
    const request = readingRequests.get(event.data.id);
    readingWorkerReady = true;
    if (!request) return;
    clearTimeout(request.timer); readingRequests.delete(event.data.id); request.reply(event.data);
    if (!readingRequests.size) readingIdleTimer = setTimeout(stopReadingWorker, 300000);
  };
  // The worker itself failed: every request waiting on it fails.
  readingWorker.onerror = stopReadingWorker;
}
function sendReading(id) {
  const request = readingRequests.get(id);
  clearTimeout(request.timer);
  request.timer = setTimeout(() => timeOutReading(id), READING_TIMEOUT_MS);
  readingWorker.postMessage({id, text: request.text});
}
// Only the request that ran out of time fails. The worker is stuck on it, so it is started again
// and the requests that were waiting behind it are sent to the new one (each with a fresh limit).
// Before the worker has answered anything it is still loading its dictionary, which every request
// waits for: then they all fail together (a restart would only load it again from the start).
function timeOutReading(id) {
  const request = readingRequests.get(id);
  if (!request) return;
  if (!readingWorkerReady) { stopReadingWorker(); return; }
  readingRequests.delete(id);
  request.reply({ok:false,error:'読み仮名処理が時間内に終わりませんでした'});
  readingWorker?.terminate(); readingWorker = null;
  if (!readingRequests.size) return;
  startReadingWorker();
  for (const waiting of readingRequests.keys()) sendReading(waiting);
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'YTMLS_READING_WORKER' || sender.id !== chrome.runtime.id || sender.tab) return;
  clearTimeout(readingIdleTimer);
  if (!readingWorker) startReadingWorker();
  const id = ++readingSerial;
  readingRequests.set(id, {reply, text: message.text, timer: null});
  sendReading(id);
  return true;
});
