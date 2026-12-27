// After a reload the song is put back at its place (src/content/after-reload.js), but YouTube Music starts
// it from 0:00: a bit of its beginning was heard first. From the page's first moment the song is silent
// until it is at that place, and it is sent there as soon as it can be. MAIN world: the player's own
// methods, and the volume YouTube Music sets meanwhile is kept for later (only the media element is held;
// its volume setting never changes).
(() => {
  'use strict';
  let note = null;
  try {
    note = JSON.parse(sessionStorage.getItem('ytmlsBeforeReload') || 'null');
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') note = null;
  } catch (_) {}
  // The same rules as after-reload.js: not near its end, not an old note.
  const target = Number(note?.time) || 0;
  if (!(Date.now() - note?.at < 2 * 60 * 1000) || target <= 2) return;
  if (note.duration && target > note.duration - 3) return;

  // From the song's first sound: it is never silent longer than this.
  const LONGEST_MS = 3000;
  const GIVE_UP_MS = 60000;
  const RISE_MS = 120;
  const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const EVENTS = ['loadstart', 'loadedmetadata', 'play', 'playing', 'seeked', 'timeupdate'];
  let held = null;
  let ending = false;
  let sent = false;
  let longest = 0;

  function hold(media) {
    if (held?.media === media) return;
    if (held) letGo(held);
    held = {media, wanted: own.get.call(media)};
    const mine = held;
    // What YouTube Music (or a fade) sets is noted, and put back at the end.
    Object.defineProperty(media, 'volume', {
      configurable: true,
      get: () => mine.wanted,
      set: value => {
        const volume = Number(value);
        if (volume >= 0 && volume <= 1) mine.wanted = volume;
      }
    });
    own.set.call(media, 0);
  }
  function letGo(which) {
    delete which.media.volume;
    own.set.call(which.media, which.wanted);
  }
  // softly: a short rise, so the sound does not start with a click.
  function end(softly) {
    if (ending) return;
    ending = true;
    clearTimeout(longest);
    clearTimeout(giveUp);
    for (const type of EVENTS) document.removeEventListener(type, look, true);
    for (const type of ['pointerdown', 'keydown']) removeEventListener(type, pressed, true);
    if (!held) return;
    const mine = held;
    const from = performance.now();
    const step = () => {
      const part = softly ? Math.min(1, (performance.now() - from) / RISE_MS) : 1;
      if (part >= 1) letGo(mine);
      else {
        own.set.call(mine.media, mine.wanted * part);
        setTimeout(step, 15);
      }
    };
    step();
  }
  const pressed = event => {
    if (event.type === 'keydown' && (event.repeat || event.ctrlKey || event.metaKey || event.key === 'F5')) return;
    end(false);
  };
  function look(event) {
    const media = event.target;
    if (!(media instanceof HTMLVideoElement) || !media.closest('#movie_player')) return;
    // An advertisement is heard, and the song after it is left to after-reload.js.
    if (document.querySelector('ytmusic-player')?.hasAttribute('is-advertisement-playing')) {
      end(false);
      return;
    }
    hold(media);
    if (!longest && !media.paused) longest = setTimeout(end, LONGEST_MS, true);
    if (!(media.duration > 0) || (note.duration && Math.abs(media.duration - note.duration) >= 3)) return;
    if (media.currentTime > target - 2) {
      if (!media.seeking && media.readyState >= 3) end(true);
      return;
    }
    if (sent) return;
    try {
      const player = document.getElementById('movie_player');
      if (player.getVideoData()?.video_id !== note.videoId) return;
      sent = true;
      player.seekTo(target, true);
    } catch (_) {}
  }
  for (const type of EVENTS) document.addEventListener(type, look, true);
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, pressed, true);
  const giveUp = setTimeout(end, GIVE_UP_MS, false);
})();
