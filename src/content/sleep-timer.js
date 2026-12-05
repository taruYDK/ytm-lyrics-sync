// ---------- Sleep timer (その他 → ツール → スリープタイマー) ----------
// Stops playback after a number of minutes, or when the song playing ends. It lasts for this page
// only (nothing is saved): reloading the page ends it.
const SLEEP_TIMER_MINUTES = [15, 30, 45, 60, 90];
let sleepTimer = null; // {mode: 'minutes', endsAt} | {mode: 'track'}
let sleepTimerInterval = 0;
let sleepTimerFadeOn = true; // 止めるときに音を小さく (fade-pause.js keeps it current)

function sleepTimerRemainingText() {
 if (!sleepTimer) return '';
 if (sleepTimer.mode === 'track') return 'この曲の終わりまで';
 const seconds = Math.max(0, Math.ceil((sleepTimer.endsAt - Date.now()) / 1000));
 if (seconds >= 60) return `残り ${Math.ceil(seconds / 60)}分`;
 return `残り ${seconds}秒`;
}
function setSleepTimer(next) {
 sleepTimer = next;
 clearInterval(sleepTimerInterval); sleepTimerInterval = 0;
 // Four times a second: close enough to a song's end (YouTube Music moves on by itself at the end).
 if (sleepTimer) sleepTimerInterval = setInterval(checkSleepTimer, 250);
 updateSleepTimerControls();
}
function sleepTimerFire() {
 setSleepTimer(null);
 const media = getVideoElement();
 if (media && !media.paused) {
  // Through the player, which lets the sound fade out first (player-bridge.js); the media element
  // directly if that has not stopped it a little later.
  const id = getAuthoritativeVideoId();
  if (id) requestPlayerToggle(id, 'long');
  // Only when the player did not stop it and nobody started it again meanwhile (a press of play
  // after the timer fired, or the next song, is left alone).
  let resumed = false;
  const noteResume = () => { resumed = true; };
  if (id && typeof media.addEventListener === 'function') media.addEventListener('pause', () => media.addEventListener('play', noteResume, {once: true}), {once: true});
  setTimeout(() => {
   const still = getVideoElement();
   if (resumed || still !== media || String(getAuthoritativeVideoId() || '') !== String(id || '')) return;
   if (!still.paused) { try { still.pause(); } catch (_) {} }
  }, id ? 2000 : 0);
 }
 if (typeof showSleepTimerNotice === 'function') showSleepTimerNotice('スリープタイマーで再生を止めました');
}
function checkSleepTimer() {
 if (!sleepTimer) return;
 if (sleepTimer.mode === 'minutes') {
  if (Date.now() >= sleepTimer.endsAt) sleepTimerFire();
 } else {
  const media = getVideoElement();
  const time = getAuthoritativePlaybackTime(media), duration = getAuthoritativeDuration(media);
  // Early enough for the fade-out (about a second, player-bridge.js) to end before the song does:
  // later, YouTube Music started the next song during the fade and it was heard for a moment.
  const lead = sleepTimerFadeOn ? 1.6 : 0.45;
  // (A very short song: its last moment, whatever the lead.)
  const near = duration > lead + 1 ? duration - lead : duration - Math.min(0.3, duration / 3);
  if (media && !media.paused && Number.isFinite(time) && Number.isFinite(duration) && duration > 0 && time >= near) sleepTimerFire();
 }
 updateSleepTimerControls();
}
function showSleepTimerNotice(text) {
 if (!panelEl) return;
 let note = panelEl.querySelector('#ytmls-sleep-notice');
 if (!note) { note = document.createElement('div'); note.id = 'ytmls-sleep-notice'; note.setAttribute('role', 'status'); panelEl.prepend(note); }
 note.textContent = text; note.hidden = false;
 clearTimeout(note.hideTimer);
 note.hideTimer = setTimeout(() => { note.hidden = true; }, 6000);
}
function updateSleepTimerControls() {
 const button = lyricsToolsEl?.querySelector('#ytmls-sleep-timer');
 if (button) {
  const label = sleepTimer ? `スリープタイマー（${sleepTimerRemainingText()}）` : 'スリープタイマー';
  setTextIfChanged(button, label);
  setAttrIfChanged(button, 'aria-pressed', String(Boolean(sleepTimer)));
 }
 if (lyricsToolsPaneMode === 'sleep') {
  const status = lyricsToolsPaneEl?.querySelector('.ytmls-sleep-status');
  setTextIfChanged(status, sleepTimer ? `再生を止めるまで：${sleepTimerRemainingText()}` : 'タイマーは止まっています。');
  for (const b of lyricsToolsPaneEl.querySelectorAll('[data-sleep]')) {
   const on = Boolean(sleepTimer) && (b.dataset.sleep === 'track' ? sleepTimer.mode === 'track' : sleepTimer.mode === 'minutes' && Number(b.dataset.sleep) === sleepTimer.minutes);
   setAttrIfChanged(b, 'aria-pressed', String(on));
  }
  const stop = lyricsToolsPaneEl?.querySelector('.ytmls-sleep-stop');
  if (stop) stop.disabled = !sleepTimer;
 }
}
function openSleepTimerPane() {
 if (!lyricsToolsPaneEl) return;
 closeLyricsToolsPane();
 lyricsToolsPaneMode = 'sleep';
 const pane = lyricsToolsPaneEl; pane.hidden = false;
 const heading = document.createElement('div'); heading.className = 'ytmls-tools-heading'; heading.textContent = 'スリープタイマー';
 const status = document.createElement('p'); status.className = 'ytmls-sleep-status'; status.setAttribute('role', 'status');
 const choices = document.createElement('div'); choices.className = 'ytmls-sleep-choices';
 const choose = (button, next) => button.addEventListener('click', () => setSleepTimer(next()));
 for (const minutes of SLEEP_TIMER_MINUTES) {
  const b = practiceButton(choices, `${minutes}分`, () => {}); b.dataset.sleep = String(minutes);
  choose(b, () => ({mode: 'minutes', minutes, endsAt: Date.now() + minutes * 60000}));
 }
 const track = practiceButton(choices, 'この曲が終わったら', () => {}); track.dataset.sleep = 'track';
 choose(track, () => ({mode: 'track'}));
 const actions = document.createElement('div'); actions.className = 'ytmls-reading-actions';
 const stop = practiceButton(actions, 'タイマーを止める', () => setSleepTimer(null)); stop.classList.add('ytmls-sleep-stop');
 const close = practiceButton(actions, '閉じる', closeLyricsToolsPane); close.classList.add('ytmls-tools-close');
 const note = document.createElement('p'); note.className = 'ytmls-sleep-note'; note.textContent = 'ページを再読み込みすると、タイマーは止まります。';
 pane.append(heading, status, choices, note, actions);
 updateSleepTimerControls();
}
function ensureSleepTimerControl() {
 const group = lyricsToolsEl?.querySelector('#ytmls-storage-menu');
 if (!group || group.querySelector('#ytmls-sleep-timer')) return;
 const button = practiceButton(group, 'スリープタイマー', () => {
  const more = lyricsToolsEl.querySelector('#ytmls-more'); if (more) closeMoreMenu(more);
  openSleepTimerPane();
 });
 button.id = 'ytmls-sleep-timer'; button.dataset.icon = 'moon';
 group.prepend(button); // the first of the ツール
 updateSleepTimerControls();
}
