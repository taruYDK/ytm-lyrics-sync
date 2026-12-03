// ---------- 同期なしの歌詞に、その場でタイミングを付ける ----------
// Only lyrics without times were found (or a plain text was added): a 「タイミングを付ける」 button in
// the line above the lyrics opens the 同期歌詞作成モード (lyrics-panel.js) with these lines already
// in, so playing the song and pressing Space on each line makes an LRC kept for this song (and
// exportable with LRC保存).

function unsyncedLyricsRows() {
 if (!STATE.enabled || !STATE.hasLyricsResult || STATE.hasSync || !STATE.lines.length) return [];
 const id = String(getAuthoritativeVideoId() || '');
 if (!id || (STATE.displayedVideoId && STATE.displayedVideoId !== id)) return [];
 return STATE.lines.map(line => String(line?.text || '').trim()).filter(Boolean);
}
function startSyncFromUnsynced() {
 const rows = unsyncedLyricsRows();
 const info = STATE.activeBaseInfo || STATE.activeSearchInfo || getTrackInfo();
 const videoId = String(info?.videoId || getAuthoritativeVideoId() || '');
 if (!rows.length || !info || !videoId) return false;
 const withId = info.videoId ? info : {...info, videoId};
 STATE.localLyricsDrafts[videoId] = rows.join('\n');
 renderSyncLyricsAuthoring(withId, rows);
 return true;
}
function ensureSyncStarter() {
 const bar = panelEl?.querySelector('#ytmls-helpful');
 if (!bar) return;
 let button = bar.querySelector('.ytmls-sync-starter');
 if (!button) {
  button = document.createElement('button');
  button.type = 'button';
  button.className = 'ytmls-tool-button ytmls-sync-starter';
  button.textContent = '♪ タイミングを付ける';
  button.setAttribute('aria-description', '曲を再生しながら、各行の歌い始めで Space を押すと同期歌詞（LRC）を作れます');
  button.addEventListener('click', startSyncFromUnsynced);
  const status = bar.querySelector('.ytmls-fetch-status');
  if (status) status.after(button); else bar.prepend(button);
 }
 const authoring = typeof lyricsToolsPaneMode !== 'undefined' && lyricsToolsPaneMode === 'sync-author' && lyricsToolsPaneEl && !lyricsToolsPaneEl.hidden;
 const hidden = authoring || !unsyncedLyricsRows().length;
 if (button.hidden !== hidden) button.hidden = hidden;
}
