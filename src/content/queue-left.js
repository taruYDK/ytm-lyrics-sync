// ---------- 次のコンテンツ：残りの曲数と時間 ----------
// In the head of the list, beside its name (style.css draws it from data-ytmls-left, so nothing is put
// into YouTube Music's own element): 残り 8 曲・30 分, the songs after this one and the time until the last of
// them ends. Only the list that was chosen, not the suggestions under it (#automix-contents).
let queueLeftAt = 0;

function queueLeftTime(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return [hours ? `${hours} 時間` : '', minutes % 60 ? `${minutes % 60} 分` : ''].filter(Boolean).join(' ');
}
// songs: the seconds of each song after this one (null: not known). rest: what is left of this one.
// more: YouTube Music has loaded only the first part of the list (50 songs or so).
function queueLeftText(songs, rest, more) {
  if (!songs.length) return '';
  if (more) return `残り ${songs.length} 曲以上`;
  const known = songs.every(seconds => seconds > 0);
  const time = known ? `・${queueLeftTime(songs.reduce((sum, seconds) => sum + seconds, rest))}` : '';
  return `残り ${songs.length} 曲${time}`;
}
function queueLeftNow(head) {
  // A list that has no end: repeated, or a radio (RD…; RDCLAK… are YouTube Music's own playlists).
  if (typeof outroRepeatMode === 'function' && !['', 'off'].includes(String(outroRepeatMode() || ''))) return '';
  const list = new URLSearchParams(location.search).get('list') || '';
  if (/^RD(?!CLAK)/.test(list)) return '';
  const items = [...document.querySelectorAll('ytmusic-player-queue #contents ytmusic-player-queue-item')].filter(
    item => !item.closest('#counterpart-renderer')
  );
  const at = items.findIndex(item => item.hasAttribute('selected'));
  if (at < 0) return '';
  const songs = items.slice(at + 1).map(item => prefetchDuration(item.querySelector('.duration')?.textContent));
  const media = getVideoElement();
  const rest = getAuthoritativeDuration(media) - getAuthoritativePlaybackTime(media);
  // The switch 自動再生, beside the list's name, is hidden until the whole list is there.
  const autoplay = head.parentElement?.querySelector(':scope > .autoplay');
  return queueLeftText(songs, rest > 0 ? rest : 0, Boolean(autoplay?.hidden));
}
// With the regular tick, about once a second while the list is on screen.
function updateQueueLeft() {
  const now = performance.now();
  if (now - queueLeftAt < 900) return;
  // The lyrics are looked at, not the list. Asked first, and of the page (closed, or under the fullscreen
  // lyrics): measuring one out of sight (offsetParent) styled and laid out all of it, three times a second.
  if (isLyricsViewVisible()) return;
  const head = document.querySelector(
    'html:not(.ytmls-fullscreen-open) ytmusic-app-layout[player-page-open] ytmusic-player-page ytmusic-queue-header-renderer'
  );
  if (!head?.offsetParent) return;
  queueLeftAt = now;
  setDataIfNew(head, 'ytmlsLeft', STATE.enabled ? queueLeftNow(head) : '');
}
