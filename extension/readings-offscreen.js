let readingWorker = null, readingSerial = 0, readingIdleTimer;
// Whether the worker has answered once (its dictionary loaded). The first load can take long on a
// slow computer, so requests wait longer until then.
let readingWorkerReady = false;
const READING_TIMEOUT_MS = 30000, READING_FIRST_LOAD_TIMEOUT_MS = 120000;
const readingRequests = new Map();
// Ends the worker and every request waiting on it: only when it is gone (an error, or idle).
function stopReadingWorker() {
  readingWorker?.terminate(); readingWorker = null; readingWorkerReady = false;
  for (const request of readingRequests.values()) { clearTimeout(request.timer); request.reply({ok:false,error:'読み仮名処理が中断されました'}); }
  readingRequests.clear();
}
// A request taking too long: the worker is taken as stuck and ended (the next request starts a new
// one); a stuck worker used to stay, and every later request timed out until a reload.
function timeOutReadingRequest(id) {
  const request = readingRequests.get(id);
  if (!request) return;
  readingRequests.delete(id);
  request.reply({ok:false,error:'読み仮名処理に時間がかかりすぎました'});
  stopReadingWorker();
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'YTMLS_READING_WORKER' || sender.id !== chrome.runtime.id || sender.tab) return;
  clearTimeout(readingIdleTimer);
  if (!readingWorker) {
    readingWorker = new Worker('readings-worker.js');
    readingWorker.onmessage = event => {
      // Ready only once it has answered with readings (an error answer, such as the dictionary
      // failing to load, keeps the long first-load wait for the next try).
      if (event.data?.ok !== false) readingWorkerReady = true;
      const request = readingRequests.get(event.data.id);
      if (!request) return;
      clearTimeout(request.timer); readingRequests.delete(event.data.id); request.reply(event.data);
      if (!readingRequests.size) readingIdleTimer = setTimeout(stopReadingWorker, 300000);
    };
    readingWorker.onerror = stopReadingWorker;
  }
  const id = ++readingSerial;
  readingRequests.set(id, {reply, timer:setTimeout(() => timeOutReadingRequest(id), readingWorkerReady ? READING_TIMEOUT_MS : READING_FIRST_LOAD_TIMEOUT_MS)});
  readingWorker.postMessage({id,text:message.text});
  return true;
});
