let readingWorker = null;
let readingSerial = 0;
let readingIdleTimer;
// Whether this worker has answered once (its dictionary is loaded).
let readingWorkerReady = false;
// Requests in the order they were sent: the worker answers them one after another.
const readingRequests = new Map();
const READING_TIMEOUT_MS = 30000;
// Only the oldest waiting request is timed: it is the one the worker is on. The ones behind it
// have not had their turn yet, so their wait is not counted against them.
let readingHeadTimer = 0;
let readingHeadId = 0;
function timeReadingHead() {
  clearTimeout(readingHeadTimer);
  readingHeadTimer = 0;
  const head = readingRequests.keys().next();
  readingHeadId = head.done ? 0 : head.value;
  if (readingHeadId) readingHeadTimer = setTimeout(() => timeOutReading(readingHeadId), READING_TIMEOUT_MS);
}
function stopReadingWorker() {
  readingWorker?.terminate();
  readingWorker = null;
  clearTimeout(readingHeadTimer);
  readingHeadTimer = 0;
  readingHeadId = 0;
  for (const request of readingRequests.values()) request.reply({ok: false, error: '読み仮名処理が中断されました'});
  readingRequests.clear();
}
function startReadingWorker() {
  readingWorker = new Worker('readings-worker.js');
  readingWorkerReady = false;
  readingWorker.onmessage = event => {
    // Ready only once it has answered properly: a failed dictionary load answers ok:false.
    if (event.data?.ok !== false) readingWorkerReady = true;
    const request = readingRequests.get(event.data.id);
    if (!request) return;
    readingRequests.delete(event.data.id);
    request.reply(event.data);
    timeReadingHead();
    if (!readingRequests.size) readingIdleTimer = setTimeout(stopReadingWorker, 300000);
  };
  // The worker itself failed: every request waiting on it fails.
  readingWorker.onerror = stopReadingWorker;
}
// The oldest request ran out of time. Before the worker has answered anything it is still loading
// its dictionary, which every request waits for: then they all fail together (a restart would only
// load it again from the start). Otherwise the worker is stuck on that one request: only it fails,
// the worker is started again, and the requests behind it are sent to the new one.
function timeOutReading(id) {
  const request = readingRequests.get(id);
  if (!request || id !== readingHeadId) return;
  if (!readingWorkerReady) {
    stopReadingWorker();
    return;
  }
  readingRequests.delete(id);
  request.reply({ok: false, error: '読み仮名処理が時間内に終わりませんでした'});
  readingWorker?.terminate();
  readingWorker = null;
  if (!readingRequests.size) {
    timeReadingHead();
    return;
  }
  startReadingWorker();
  for (const [waiting, entry] of readingRequests) readingWorker.postMessage({id: waiting, text: entry.text});
  timeReadingHead();
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'YTMLS_READING_WORKER' || sender.id !== chrome.runtime.id || sender.tab) return;
  clearTimeout(readingIdleTimer);
  if (!readingWorker) startReadingWorker();
  const id = ++readingSerial;
  readingRequests.set(id, {reply, text: message.text});
  readingWorker.postMessage({id, text: message.text});
  if (!readingHeadId) timeReadingHead();
  return true;
});
