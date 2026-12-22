// ---------- Where the time goes (for the diagnostics) ----------
// Chrome reports every animation frame that took longer than 50ms, with the scripts that ran in it
// (which file and function) and the time spent on style and layout. The last 20 seconds are kept,
// so "全体が重い" reports can say whether this extension, YouTube Music or the drawing is the cause.
// Nothing is measured until 診断情報 is opened (perfProbeStart): normal playback pays nothing.
// Chrome keeps the recent slow frames itself, so the first copy still shows them.
const perfProbeFrames = [];
globalThis.ytmlsPerfOn = false;
// Time this extension's own regular work takes (per second over the last 20 seconds), measured
// around each loop: apple-shell.js and the content script add to it through ytmlsPerfAdd.
const perfProbeOwn = new Map();
globalThis.ytmlsPerfAdd = (name, ms) => {
  const now = performance.now();
  const slot = Math.floor(now / 1000);
  let entry = perfProbeOwn.get(name);
  if (!entry) {
    entry = {slots: new Map(), max: 0};
    perfProbeOwn.set(name, entry);
  }
  entry.slots.set(slot, (entry.slots.get(slot) || 0) + ms);
  if (ms > entry.max) entry.max = ms;
  for (const key of entry.slots.keys()) if (key < slot - 20) entry.slots.delete(key);
};
function perfProbeOwnText() {
  const slot = Math.floor(performance.now() / 1000);
  const rows = [...perfProbeOwn]
    .map(([name, entry]) => {
      let total = 0;
      for (const [key, ms] of entry.slots) if (key >= slot - 20) total += ms;
      return [name, total / 20, entry.max];
    })
    .filter(row => row[1] > 0)
    .sort((a, b) => b[1] - a[1]);
  return `own=[${rows.map(([name, perSecond, max]) => `${name}: ${perSecond.toFixed(1)}ms/s max ${Math.round(max)}ms`).join(' ; ') || 'none'}]`;
}
function perfProbeStart() {
  if (globalThis.ytmlsPerfOn) return;
  globalThis.ytmlsPerfOn = true;
  if (typeof PerformanceObserver !== 'function') return;
  const keep = entry => {
    perfProbeFrames.push(entry);
    const cutoff = performance.now() - 20000;
    while (perfProbeFrames.length && (perfProbeFrames[0].startTime < cutoff || perfProbeFrames.length > 400)) {
      perfProbeFrames.shift();
    }
  };
  try {
    new PerformanceObserver(list => list.getEntries().forEach(keep)).observe({
      type: 'long-animation-frame',
      buffered: true
    });
  } catch (_) {
    try {
      new PerformanceObserver(list => list.getEntries().forEach(keep)).observe({type: 'longtask', buffered: true});
    } catch (__) {}
  }
}
// Things that could pile up song after song (a report said it gets heavier after changing songs).
function perfProbeCounts() {
  const q = selector => document.querySelectorAll(selector).length;
  const heap = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)}MB` : '-';
  const segments = typeof glassSegmentAttachCount === 'number' ? glassSegmentAttachCount : '-';
  const ambient = typeof globalThis.ytmlsAmbientStats === 'function' ? globalThis.ytmlsAmbientStats() : 'ambient=-';
  return `counts=[nodes=${q('*')} ours=${q('[id^="ytmls"], [class*="ytmls"]')} canvases=${q('canvas')} imgs=${q('img')} lyricLines=${q('.ytmls-line')} thumbs=${q('.ytmls-seg-thumb')} lenses=${q('.ytmls-seg-lens')} segmentsAttached=${segments} ${ambient} heap=${heap} songs=${perfProbeSongs.size}]`;
}
const perfProbeSongs = new Set();
// Songs played in this tab (one cheap look every few seconds), to compare the counts after several songs.
setInterval(() => {
  if (document.hidden || !globalThis.ytmlsPerfOn) return;
  try {
    const id = typeof getAuthoritativeVideoId === 'function' ? getAuthoritativeVideoId() : '';
    if (id) perfProbeSongs.add(id);
  } catch (_) {}
}, 4000);
function perfProbeDiagnostics() {
  if (!globalThis.ytmlsPerfOn) {
    perfProbeStart();
    return `measuring=started (診断情報を開いたまま 20 秒ほど使ってからもう一度コピー) ${perfProbeFramesText()} ${perfProbeCounts()}`;
  }
  return `${perfProbeFramesText()} ${perfProbeOwnText()} ${perfProbeCounts()}`;
}
function perfProbeFramesText() {
  const cutoff = performance.now() - 20000;
  const frames = perfProbeFrames.filter(entry => entry.startTime >= cutoff);
  if (!frames.length) return 'slowFrames20s=0';
  const total = frames.reduce((sum, entry) => sum + entry.duration, 0);
  // A frame: tasks and scripts, then (from renderStart) animation-frame callbacks, then (from
  // styleAndLayoutStart) style and layout, then painting (not timed here).
  const end = entry => entry.startTime + entry.duration;
  const layout = frames.reduce(
    (sum, entry) => sum + (entry.styleAndLayoutStart ? Math.max(0, end(entry) - entry.styleAndLayoutStart) : 0),
    0
  );
  const render = frames.reduce(
    (sum, entry) =>
      sum +
      (entry.renderStart && entry.styleAndLayoutStart ? Math.max(0, entry.styleAndLayoutStart - entry.renderStart) : 0),
    0
  );
  const bySource = new Map();
  let scriptTotal = 0;
  for (const entry of frames) {
    for (const script of entry.scripts || []) {
      const file =
        String(script.sourceURL || '')
          .replace(/^.*\//, '')
          .replace(/[?#].*$/, '') || '?';
      const owner = /^chrome-extension:/.test(script.sourceURL || '') ? 'ext' : 'page';
      const key = `${owner}:${file}:${script.sourceFunctionName || script.invoker || '?'}`;
      bySource.set(key, (bySource.get(key) || 0) + script.duration);
      scriptTotal += script.duration;
    }
  }
  const top = [...bySource]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([key, ms]) => `${key}=${Math.round(ms)}`)
    .join(' ');
  const worst = Math.max(...frames.map(entry => entry.duration));
  return `slowFrames20s=${frames.length} total=${Math.round(total)}ms worst=${Math.round(worst)}ms scripts=${Math.round(scriptTotal)}ms rafCallbacks=${Math.round(render)}ms styleLayout=${Math.round(layout)}ms top=[${top || 'none'}]`;
}

// A one-line hint for the diagnostics when frames kept coming late (5 or more in 20 seconds): what
// most likely made them slow, and the setting that would make it lighter. Worked out from the same
// numbers (YouTube Music's scripts or this extension's, the drawing, this extension's own loops).
function perfProbeHint() {
  if (!globalThis.ytmlsPerfOn) return '-';
  const cutoff = performance.now() - 20000;
  const frames = perfProbeFrames.filter(entry => entry.startTime >= cutoff);
  if (frames.length < 5) return '重さは問題ありません';
  let page = 0;
  let ext = 0;
  let layout = 0;
  let total = 0;
  for (const entry of frames) {
    total += entry.duration;
    if (entry.styleAndLayoutStart) layout += Math.max(0, entry.startTime + entry.duration - entry.styleAndLayoutStart);
    for (const script of entry.scripts || []) {
      if (/^chrome-extension:/.test(script.sourceURL || '')) ext += script.duration;
      else page += script.duration;
    }
  }
  // A song change always costs a few late frames. Short ones, a small part of the 20 seconds: no reason to
  // send anyone to turn a setting off.
  const worst = Math.max(...frames.map(entry => entry.duration));
  if (worst < 200 && total < 2000) return '一時的に少し重くなりましたが、問題ない範囲です（曲の変わり目など）';
  const slot = Math.floor(performance.now() / 1000);
  const rows = [...perfProbeOwn]
    .map(([name, entry]) => {
      let sum = 0;
      for (const [key, ms] of entry.slots) if (key >= slot - 20) sum += ms;
      return [name, sum];
    })
    .sort((a, b) => b[1] - a[1]);
  const own = rows[0];
  // Chrome does not name an extension's own scripts in its slow frames, so they looked like no work at
  // all and YouTube Music got the blame: count what this extension measured itself. (tick:… are parts of
  // the content tick, already in it.)
  ext = Math.max(
    ext,
    rows.filter(([name]) => !name.startsWith('tick:')).reduce((sum, row) => sum + row[1], 0)
  );
  const songChange = rows
    .filter(([name]) => name === 'tick:detectImmediateTrackTransition' || name === 'tick:checkTrackChange')
    .reduce((sum, row) => sum + row[1], 0);
  if (songChange > page && songChange > layout) {
    return '曲が替わるときの拡張機能の処理が重い → この診断情報を開発者へ送ってください';
  }
  if (page > ext * 3 && page > layout) return 'YouTube Music 自身の処理が重い（拡張機能の設定では軽くなりにくい）';
  if (layout > total * 0.4 && layout > page) {
    return '画面の描き直しが多い → 設定の「画面のアニメーション」をオフ、または「ぼかしたジャケットを背景に敷く」を「止まった」に';
  }
  const name = own?.[0] || '';
  if (/background|ambient/i.test(name)) {
    return '動く背景が重い → 設定の「ぼかしたジャケットを背景に敷く」を「止まった」か「使わない」に';
  }
  if (/lyrics tracking|word/i.test(name)) {
    return '歌詞を追う処理が重い → 設定の「歌っている単語を光らせる」か「行ごとの歌詞を左から塗る」をオフに';
  }
  return ext > page
    ? '拡張機能の処理が重い → 設定の「画面のアニメーション」をオフにすると軽くなります'
    : 'YouTube Music 自身の処理が重い（拡張機能の設定では軽くなりにくい）';
}
