  // ---------- shared controls (also used by the Now Playing screen in content.js) ----------
  const bridge = globalThis.ytmlsBridge;
  const volumeState = {volume: null, muted: false, holdUntil: 0};
  const lastSnapshot = {videoId: '', at: 0, time: NaN, duration: NaN, state: NaN, rate: 1};
  // When the song last changed (not the first song seen: that one may be resumed part way), and the
  // previous song's length (see playbackPosition).
  let songChange = {at: 0, prevDuration: NaN, prevTime: NaN, prevAt: 0, prevRate: 1, prevPlaying: false}, lastSongId = '';
  bridge?.listen?.(message => {
    if (message?.type !== 'snapshot') return;
    const payload = message.payload || {};
    const id = String(payload.videoId || '');
    if (id && lastSongId && id !== lastSongId) {
      songChange = {at: performance.now(), prevDuration: lastSnapshot.duration, prevTime: lastSnapshot.time,
        prevAt: lastSnapshot.at, prevRate: lastSnapshot.rate, prevPlaying: lastSnapshot.state === 1};
    }
    if (id && id !== lastSongId) shuffleJumpedFor = ''; // a song played again later can end into the next one
    if (id) lastSongId = id;
    lastSnapshot.videoId = id;
    lastSnapshot.at = performance.now();
    lastSnapshot.time = Number(payload.currentTime);
    lastSnapshot.duration = Number(payload.duration);
    lastSnapshot.state = Number(payload.playerState);
    lastSnapshot.rate = Number(payload.playbackRate) > 0 ? Number(payload.playbackRate) : 1;
    try {
      // The extension switched off: no shuffling (and the list shows YouTube Music's order).
      if (!extensionEnabled) { if (root.classList.contains('ytmls-shuffle-on')) clearShuffleOrder(); }
      else {
        shuffleAtSongEnd();
        // About once a second: the shuffled order follows the queue (songs played, added, removed).
        if (performance.now() - shuffleShownAt > 1000 && (shuffleMode || root.classList.contains('ytmls-shuffle-on'))) showShuffleOrder();
      }
    } catch (_) {}
    if (Number(payload.playerState) === 1 && !volumePlayStartedAt) volumePlayStartedAt = performance.now();
    // The extension switched off: YouTube Music keeps its own volume (nothing put back or saved).
    // Off when the page opened: no putting back later either (switching on mid-session must not
    // replace the volume being listened to).
    if (!extensionEnabled) { volumeRestoreDone = true; return; }
    restoreVolumeOnce(payload);
    if (performance.now() < volumeState.holdUntil) return;
    if (Number.isFinite(payload.volume)) volumeState.volume = payload.volume;
    if (typeof payload.muted === 'boolean') volumeState.muted = payload.muted;
    volumeFading = payload.fading === true;
    noteVolumeForSaving();
  });

  // ---------- The volume kept by the extension itself ----------
  // YouTube Music does not reliably start at the volume set last (player.setVolume is not saved, and
  // its own saved copy is not always what it reads at start). So the extension keeps the volume in
  // chrome.storage.local and puts it back once, on the first snapshot after the page opens. Saved from
  // the snapshots, so a change from any slider (this one or YouTube Music's) counts; written about
  // 400ms after the change. Not while a fade-out pause runs (its dip could show in the player
  // volume, since YouTube Music follows the media element's volume).
  const VOLUME_KEY = 'ytmlsVolumeV1';
  let volumeRestoreDone = false, volumeRestoreReady = false, volumeTouchedByUser = false;
  let volumeSaveTimer = 0, volumeLastSaved = '', volumeDirtySince = 0, volumeFading = false;
  // YouTube Music applies its own starting volume late (when the first song loads or starts, which
  // can be long after the page opened, and it may ignore a volume set before that). So the saved
  // volume is held, and sent again (at most twice a second) whenever the player shows another one,
  // until playback has started and 4 seconds have passed; nothing is saved meanwhile. Touching a
  // volume control (this one or YouTube Music's) ends the hold at once.
  const volumeForeignValues = new Set();
  let volumeStartValue = null, volumeRestored = null, volumeRestoredAt = 0, volumeGuardSentAt = 0, volumePlayStartedAt = 0, volumeGuardSends = 0, volumeGuardMuteAt = 0;
  function volumeGuardActive() {
    if (!volumeRestored || volumeTouchedByUser) return false;
    const now = performance.now();
    if (now - volumeRestoredAt > 10 * 60 * 1000) return false; // never for ever
    return !volumePlayStartedAt || now - volumePlayStartedAt < 4000;
  }
  // Only YouTube Music's volume sliders (not its progress bar, also a tp-yt-paper-slider), by pointer,
  // keys or wheel.
  const YTM_VOLUME_SLIDER = 'ytmusic-player-bar :is(#volume-slider, #expand-volume-slider)';
  for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, event => {
    if (event.isTrusted && event.target instanceof Element && event.target.closest(YTM_VOLUME_SLIDER)) volumeTouchedByUser = true;
  }, {capture: true, passive: true});
  globalThis.ytmlsVolumeDiagnostics = () => `now ${volumeState.volume}${volumeState.muted ? ' muted' : ''}, saved ${volumeLastSaved || 'none'}` +
    `, restored ${volumeRestored ? `${volumeRestored.volume}` : 'no'}, hold ${volumeGuardActive() ? 'on' : 'off'}, resent ${volumeGuardSends}` +
    `, touched ${volumeTouchedByUser ? 'yes' : 'no'}, played ${volumePlayStartedAt ? 'yes' : 'no'}`;
  function restoreVolumeOnce(payload) {
    if (volumeRestoreDone || !Number.isFinite(payload.volume)) return;
    volumeRestoreDone = true;
    volumeStartValue = payload.volume;
    // Saving starts only once the saved value is known: after a read error it stays off for this
    // page (the page's starting volume must not overwrite the saved one).
    let readOk = false;
    const ready = () => { if (!readOk) return; volumeRestoreReady = true; noteVolumeForSaving(); };
    try {
      chrome.storage.local.get({[VOLUME_KEY]: null}, data => {
        try {
          if (chrome.runtime.lastError) return;
          readOk = true;
          const saved = data?.[VOLUME_KEY];
          if (!saved || !Number.isFinite(saved.volume)) return;
          volumeLastSaved = `${saved.volume}|${!!saved.muted}`;
          // Someone already moved the volume before the saved one arrived: theirs wins.
          if (volumeTouchedByUser || !bridge) return;
          const volume = Math.round(Math.min(100, Math.max(0, saved.volume)));
          volumeRestored = {volume, muted: typeof saved.muted === 'boolean' ? saved.muted : null};
          volumeRestoredAt = performance.now();
          if (volume !== payload.volume) {
            volumeState.volume = volume;
            volumeState.holdUntil = performance.now() + 700;
            bridge.send({type: 'set-volume', payload: {volume}});
          }
          if (typeof saved.muted === 'boolean' && typeof payload.muted === 'boolean' && saved.muted !== payload.muted) {
            volumeState.muted = saved.muted;
            volumeState.holdUntil = performance.now() + 700;
            volumeGuardMuteAt = performance.now();
            bridge.send({type: 'toggle-mute'});
          }
          syncVolumeControls();
        } finally { ready(); }
      });
    } catch (_) {}
  }
  function noteVolumeForSaving() {
    // Not before the saved volume was put back: the page's starting volume would overwrite it.
    if (!volumeRestoreReady || volumeState.volume === null) return;
    // While held: YouTube Music applies one late starting volume. Two or more other volumes (a drag
    // on a control this file does not watch) are the person's: the hold ends and theirs stays.
    if (volumeGuardActive() && volumeState.volume !== volumeRestored.volume && volumeState.volume !== volumeStartValue) {
      volumeForeignValues.add(volumeState.volume);
      if (volumeForeignValues.size >= 2) volumeTouchedByUser = true;
    }
    if (volumeGuardActive()) {
      const differs = volumeState.volume !== volumeRestored.volume || (volumeRestored.muted !== null && volumeState.muted !== volumeRestored.muted);
      if (differs && bridge && performance.now() - volumeGuardSentAt > 500) {
        volumeGuardSentAt = performance.now();
        volumeGuardSends++;
        if (volumeState.volume !== volumeRestored.volume) bridge.send({type: 'set-volume', payload: {volume: volumeRestored.volume}});
        // Mute is a toggle: sent again only after the last one had time to show, or it would flip back.
        if (volumeRestored.muted !== null && volumeState.muted !== volumeRestored.muted && performance.now() - volumeGuardMuteAt > 1500) {
          volumeGuardMuteAt = performance.now();
          bridge.send({type: 'toggle-mute'});
        }
      }
      return;
    }
    // During a fade-out pause nothing is saved (and the count starts again after it).
    if (volumeFading) { volumeDirtySince = 0; clearTimeout(volumeSaveTimer); volumeSaveTimer = 0; return; }
    // Only a change the person made is saved (a volume control was touched): YouTube Music may apply
    // its own starting volume late, after the hold or with nothing saved yet, and that must never
    // become "the last volume".
    if (!volumeTouchedByUser) { volumeDirtySince = 0; clearTimeout(volumeSaveTimer); volumeSaveTimer = 0; return; }
    const mark = `${volumeState.volume}|${volumeState.muted}`;
    if (mark === volumeLastSaved) { volumeDirtySince = 0; clearTimeout(volumeSaveTimer); volumeSaveTimer = 0; return; }
    if (!volumeDirtySince) volumeDirtySince = performance.now();
    // Snapshots arrive every ~34ms, so a timer started again on each one would never run (the volume
    // was saved only once the snapshots stopped, and a reload soon after a change brought back the
    // old one). Saved 400ms after the first change instead; the timer is never restarted.
    if (performance.now() - volumeDirtySince >= 400) { saveVolumeNow(); return; }
    if (!volumeSaveTimer) volumeSaveTimer = setTimeout(saveVolumeNow, 450);
  }
  function saveVolumeNow() {
    clearTimeout(volumeSaveTimer); volumeSaveTimer = 0;
    volumeDirtySince = 0;
    if (!volumeRestoreReady || volumeGuardActive() || volumeFading || !volumeTouchedByUser) return;
    const {volume, muted} = getVolume();
    if (!Number.isFinite(volume)) return;
    const mark = `${volume}|${muted}`;
    if (mark === volumeLastSaved) return;
    volumeLastSaved = mark;
    try { chrome.storage.local.set({[VOLUME_KEY]: {volume, muted}}); } catch (_) {}
  }
  // Leaving or hiding the page: anything not yet saved is written now.
  window.addEventListener('pagehide', () => { if (volumeDirtySince) saveVolumeNow(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && volumeDirtySince) saveVolumeNow(); });
  function getVolume() {
    if (volumeState.volume !== null) return {volume: volumeState.volume, muted: volumeState.muted};
    const media = currentVideo();
    return media ? {volume: Math.round(media.volume * 100), muted: media.muted} : {volume: 100, muted: false};
  }
  // ---------- Shuffle on / off, like a phone's music app (the extension's own) ----------
  // On: the song playing goes on; the songs after it are put in a random order, and 次のコンテンツ
  // shows them in that order (CSS order on YouTube Music's own rows: the rows are not moved, so
  // they still play when pressed). Next and the end of a song play the next one in that order.
  // Off: the list shows YouTube Music's order again. YouTube Music's own shuffle button is not used
  // (on the web it reorders the queue and starts again from another song).
  const SHUFFLE_MODE_KEY = 'ytmlsShuffleModeV1';
  let shuffleOrder = [];      // song ids (title + artist) still to come, in the shuffled order
  let shuffleJumpedFor = '';  // the song whose end already started the next one
  let shuffleShownAt = 0;
  let shuffleToggledHere = false;
  // The song just started by shuffle, for a few seconds: YouTube Music may not have marked it as
  // playing yet, and it must not be put back into the order as "still to come".
  let shuffleJustPlayed = []; // [{id, until}]
  let shufflePlayed = [];     // songs played since shuffle was turned on (in order)
  let shuffleLastCurrent = '';
  let shuffleRoundEndedOn = ''; // the song playing when a new shuffled round began (not "played" in it)
  function clearShuffleOrder() {
    root.classList.remove('ytmls-shuffle-on');
    for (const box of document.querySelectorAll('.ytmls-shuffle-row, .ytmls-shuffle-other')) { box.style.removeProperty('order'); box.classList.remove('ytmls-shuffle-row', 'ytmls-shuffle-other'); }
    for (const list of document.querySelectorAll('.ytmls-shuffle-list')) list.classList.remove('ytmls-shuffle-list');
  }
  try {
    // (Pressed before the saved value arrived: the press wins.)
    chrome.storage.local.get({[SHUFFLE_MODE_KEY]: false}, data => { if (!chrome.runtime?.lastError && !shuffleToggledHere) { shuffleMode = data?.[SHUFFLE_MODE_KEY] === true; shuffleOrder = []; shufflePlayed = []; showShuffleOrder(); syncShuffleRepeat(); } });
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[SHUFFLE_MODE_KEY]) { shuffleMode = changes[SHUFFLE_MODE_KEY].newValue === true; shuffleOrder = []; shufflePlayed = []; showShuffleOrder(); syncShuffleRepeat(); } });
  } catch (_) {}
  const queueSongId = (item, index) => { const info = queueItemInfo(item, index); return `${info.title}\n${info.byline}`; };
  // The playing row: the one marked selected whose title is the song playing (YouTube Music can
  // mark more than one, e.g. with automix), else the first marked.
  function shuffleCurrentIndex(items) {
    const norm = text => String(text || '').replace(/\s+/g, ' ').trim();
    const marked = items.map((item, index) => index).filter(index => items[index].hasAttribute('selected'));
    if (marked.length === 1) return marked[0];
    const playing = norm(playerBar()?.querySelector('.title')?.textContent);
    const byTitle = index => playing && norm(queueItemInfo(items[index], index).title) === playing;
    // No mark at all (YouTube Music between two songs): the row with the playing song's title.
    if (!marked.length) return items.findIndex((item, index) => byTitle(index));
    return marked.find(byTitle) ?? marked[0];
  }
  // The box of a row that sits directly in the queue's list: YouTube Music can wrap each row (for
  // example in ytmusic-playlist-panel-video-wrapper-renderer), and only the list's own children
  // can be reordered with CSS order.
  function shuffleRowBox(item) {
    // A song with a video version: both rows are in one wrapper; the wrapper is what moves.
    let box = item.closest('ytmusic-playlist-panel-video-wrapper-renderer') || item;
    while (box.parentElement && box.parentElement.querySelectorAll('ytmusic-player-queue-item').length === 1 && box.parentElement.localName !== 'ytmusic-player-queue') box = box.parentElement;
    return box;
  }
  // For 診断情報 (Shuffle): how the queue's rows sit in the page and the order given to them.
  globalThis.ytmlsShuffleDiagnostics = () => {
    const items = shuffleQueueItems();
    const name = el => el ? `${el.localName}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}` : '-';
    const lists = new Map();
    for (const item of items) { const box = shuffleRowBox(item); const list = box.parentElement; lists.set(list, (lists.get(list) || 0) + 1); }
    const shown = items.map((item, index) => ({item, index, top: item.getBoundingClientRect().top})).sort((a, b) => a.top - b.top).slice(0, 6)
      .map(({item, index}) => `${index}:${shuffleRowBox(item).style.order || '-'}${item.hasAttribute('selected') ? '*' : ''}`).join(' ');
    return `on=${shuffleMode} repeat=${repeatMode()} rows=${items.length} order=${shuffleOrder.length} played=${shufflePlayed.length} current=${shuffleCurrentIndex(items)}` +
      ` box=${items[0] ? name(shuffleRowBox(items[0])) : '-'} lists=[${[...lists].map(([list, n]) => `${name(list)}(${n}, ${list ? getComputedStyle(list).display : '-'})`).join(', ')}] top=[${shown}]`;
  };
  // The queue's songs once each: a hidden row (the other version of a song in the same wrapper) is
  // left out, so it is neither counted twice nor played.
  function shuffleQueueItems() {
    const items = typeof queueItems === 'function' ? queueItems() : [];
    const seenBoxes = new Set();
    // Hidden inside its own wrapper (the other version's row: hidden itself or in a hidden part of
    // the wrapper). Whether the whole list is hidden (another tab shown) does not count.
    const hiddenInWrapper = item => {
      const wrapper = item.closest('ytmusic-playlist-panel-video-wrapper-renderer');
      for (let el = item; el && el !== wrapper?.parentElement; el = el.parentElement) {
        if (el.hidden || el.hasAttribute('hidden') || getComputedStyle(el).display === 'none') return true;
        if (!wrapper) break;
      }
      return false;
    };
    // The heading over YouTube Music's suggestions (「自動再生がオフになっています」, 「自動再生中」…): the rows after it
    // are suggestions, not the person's list. (Not the 自動再生 switch at the top of the queue.)
    const queueRoot = items[0]?.closest('ytmusic-player-queue, #contents') || null;
    const suggestionsHeading = queueRoot ? [...queueRoot.querySelectorAll('div, span, yt-formatted-string, h2, h3')].find(el =>
      el.children.length <= 2 && !el.closest('ytmusic-player-queue-item') && !el.querySelector('ytmusic-player-queue-item, tp-yt-paper-toggle-button, [role="switch"]') &&
      /^(自動再生がオフ|自動再生中|自動再生の曲|Autoplay is off|Autoplaying|Up next from autoplay)/i.test(String(el.textContent || '').trim())) || null : null;
    return items.filter(item => {
      if (hiddenInWrapper(item)) return false;
      // Not the suggestions YouTube Music lists under the queue (自動再生 / automix): only the
      // songs of the person's own list are shuffled and played.
      if (item.closest('#automix-contents, [id*="automix" i], ytmusic-automix-section, .automix')) return false;
      if (suggestionsHeading && (suggestionsHeading.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      const box = shuffleRowBox(item);
      if (seenBoxes.has(box)) return false;
      seenBoxes.add(box);
      return true;
    });
  }
  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  // The order kept up to date with the queue: the song playing leaves it, songs gone from the queue
  // leave it, songs added to the queue join it at random places.
  function updateShuffleOrder(items) {
    // The same song twice in the queue: told apart by which time it appears (#2, #3 …).
    const seen = new Map();
    const ids = items.map((item, index) => { const id = queueSongId(item, index); const n = (seen.get(id) || 0) + 1; seen.set(id, n); return n > 1 ? `${id}\n#${n}` : id; });
    const current = shuffleCurrentIndex(items);
    const currentId = current >= 0 ? ids[current] : '';
    shuffleJustPlayed = shuffleJustPlayed.filter(entry => performance.now() < entry.until);
    const just = new Set(shuffleJustPlayed.map(entry => entry.id));
    // The song that was playing before this one: played in this shuffle (it stays out of the order).
    if (currentId && shuffleLastCurrent && shuffleLastCurrent !== currentId && shuffleLastCurrent !== shuffleRoundEndedOn && !shufflePlayed.includes(shuffleLastCurrent)) shufflePlayed.push(shuffleLastCurrent);
    if (currentId && currentId !== shuffleRoundEndedOn) shuffleRoundEndedOn = '';
    if (currentId) shuffleLastCurrent = currentId;
    const played = new Set(shufflePlayed);
    // Every song but the one playing (also those above it in YouTube Music's list), not yet played
    // in this shuffle.
    let after = new Set(ids.filter((id, index) => index !== current && !just.has(id) && !played.has(id)));
    // Every song played and リピート：すべて: a new round, shuffled again (all songs but the one playing).
    if (!after.size && ids.length > 1 && repeatMode() === 'all') {
      shufflePlayed = [];
      shuffleJustPlayed = [];
      // The last song of the round is not counted as played in the next one: the new round starts on
      // top of the list (and that song comes again later in it).
      shuffleRoundEndedOn = currentId;
      after = new Set(ids.filter((id, index) => index !== current));
    }
    shuffleOrder = shuffleOrder.filter(id => id !== currentId && after.has(id));
    const known = new Set(shuffleOrder);
    for (const id of shuffled([...after].filter(id => !known.has(id) && id !== currentId))) {
      shuffleOrder.splice(Math.floor(Math.random() * (shuffleOrder.length + 1)), 0, id);
    }
    return {ids, current};
  }
  function showShuffleOrder() {
    shuffleShownAt = performance.now();
    const items = shuffleQueueItems();
    root.classList.toggle('ytmls-shuffle-on', shuffleMode && items.length > 1);
    if (!shuffleMode) { clearShuffleOrder(); return; }
    const {ids, current} = updateShuffleOrder(items);
    // On top the songs played in this shuffle (in the order they played), then the one playing, then
    // the shuffled order of all the others.
    const place = new Map(shuffleOrder.map((id, index) => [id, index + 1]));
    const playedPlace = new Map(shufflePlayed.map((id, index) => [id, index - shufflePlayed.length - 1]));
    items.forEach((item, index) => {
      const order = index === current ? '0' : String(playedPlace.get(ids[index]) ?? place.get(ids[index]) ?? items.length + 1);
      const box = shuffleRowBox(item);
      if (!box.classList.contains('ytmls-shuffle-row')) box.classList.add('ytmls-shuffle-row');
      if (box.parentElement && !box.parentElement.classList.contains('ytmls-shuffle-list')) box.parentElement.classList.add('ytmls-shuffle-list');
      if (box.style.order !== order) box.style.order = order;
    });
    // Everything else in those lists (the suggestions under the person's songs, their heading, a row
    // dropped from the shuffle) stays where it was: before or after the person's songs, never mixed in.
    const boxes = new Set(items.map(shuffleRowBox));
    for (const list of new Set([...boxes].map(box => box.parentElement).filter(Boolean))) {
      let seenSong = false;
      [...list.children].forEach((child, index) => {
        if (boxes.has(child)) { seenSong = true; return; }
        child.classList.remove('ytmls-shuffle-row');
        child.classList.add('ytmls-shuffle-other');
        const order = String(seenSong ? 100000 + index : index - 100000);
        if (child.style.order !== order) child.style.order = order;
      });
    }
  }
  function nextShuffleItem() {
    const items = shuffleQueueItems();
    if (!shuffleMode || items.length < 2) return null;
    const {ids} = updateShuffleOrder(items);
    const index = shuffleOrder.length ? ids.indexOf(shuffleOrder[0]) : -1;
    return index >= 0 ? {item: items[index], index} : null;
  }
  function playNextShuffled() {
    const next = nextShuffleItem();
    if (!next) return false;
    shuffleJustPlayed.push({id: shuffleOrder.shift(), until: performance.now() + 4000});
    const songBefore = lastSnapshot.videoId;
    shuffleJumpedFor = songBefore;
    playQueueItem(next.item);
    setTimeout(showShuffleOrder, 600);
    // The row's press did not take (the same song 4.5 s later): YouTube Music's own next instead, so
    // 次へ always moves on.
    setTimeout(() => { if (lastSnapshot.videoId === songBefore && shuffleMode) press(barButton('.next-button')); }, 4500);
    return true;
  }
  // "Title — artist" of the song that comes next with shuffle on ('' when off).
  function shuffleNextLabel() {
    const next = nextShuffleItem();
    if (!next) return '';
    const info = queueItemInfo(next.item, next.index);
    const artist = String(info.byline || '').split(/[•·]/)[0].trim();
    return `${info.title}${artist ? ` — ${artist}` : ''}`;
  }
  // A song about to end on its own: the next one in the shuffled order starts instead of the next in
  // YouTube Music's order (just before the end, so that one never starts). Not with repeat-one.
  let shuffleTimeBefore = NaN; // the position one snapshot earlier (to tell playing on from a seek)
  function shuffleAtSongEnd() {
    const before = shuffleTimeBefore;
    shuffleTimeBefore = lastSnapshot.time;
    // The same song started again in place (the id stays): its end may start the next one again.
    if (shuffleJumpedFor && shuffleJumpedFor === lastSnapshot.videoId && Number.isFinite(before) && before - lastSnapshot.time > 5 && lastSnapshot.time < 3) shuffleJumpedFor = '';
    const repeatAll = !shuffleMode && repeatMode() === 'all';
    if (!(shuffleMode || repeatAll) || lastSnapshot.state !== 1 || !lastSnapshot.videoId || shuffleJumpedFor === lastSnapshot.videoId) return;
    if (!Number.isFinite(lastSnapshot.duration) || lastSnapshot.duration < 5 || !Number.isFinite(lastSnapshot.time)) return;
    // A tab in the background gets its timers about once a second, so the window there is wider.
    const lead = document.hidden ? 1.6 : 0.7;
    if (lastSnapshot.time < lastSnapshot.duration - lead) return;
    // Only when the song played into its last moment: a seek to the very end (to hear the ending
    // again) does not start the next song; the song then ends and YouTube Music's next plays.
    if (!(before >= lastSnapshot.duration - lead - (document.hidden ? 2.5 : 0.8) && before <= lastSnapshot.time)) return;
    if (repeatMode() === 'one') return;
    if (repeatAll) {
      // リピート：すべて without shuffle: after the last song of the person's own list, its first song
      // (YouTube Music started the second time round part way down, or went on to the suggestions).
      const items = shuffleQueueItems();
      const current = shuffleCurrentIndex(items);
      if (items.length < 2 || current !== items.length - 1) return;
      shuffleJumpedFor = lastSnapshot.videoId;
      playQueueItem(items[0]);
      return;
    }
    shuffleJumpedFor = lastSnapshot.videoId;
    playNextShuffled();
  }
  // Marks an earlier version left on the rows go.
  document.querySelectorAll('.ytmls-shuffle-next').forEach(item => item.classList.remove('ytmls-shuffle-next'));
  function setVolume(value) {
    const volume = Math.round(Math.min(100, Math.max(0, Number(value) || 0)));
    volumeState.volume = volume;
    if (volume > 0) volumeState.muted = false;
    volumeState.holdUntil = performance.now() + 700;
    volumeTouchedByUser = true;
    if (bridge) bridge.send({type: 'set-volume', payload: {volume}});
    else { const media = currentVideo(); if (media) media.volume = volume / 100; }
    syncVolumeControls();
  }
  function toggleMute() {
    volumeState.muted = !getVolume().muted;
    if (volumeState.volume === null) volumeState.volume = getVolume().volume;
    volumeState.holdUntil = performance.now() + 700;
    volumeTouchedByUser = true;
    if (bridge) bridge.send({type: 'toggle-mute'});
    else { const media = currentVideo(); if (media) media.muted = !media.muted; }
    syncVolumeControls();
  }
  function likeRenderer() {
    return playerBar()?.querySelector('ytmusic-like-button-renderer') || null;
  }
  function likeButton() {
    const renderer = likeRenderer();
    return renderer?.querySelector('#button-shape-like button, #button-shape-like, .like button, tp-yt-paper-icon-button.like, .like') || null;
  }
  function isLiked() {
    const renderer = likeRenderer();
    if (renderer?.getAttribute('like-status')) return renderer.getAttribute('like-status') === 'LIKE';
    const button = likeButton();
    return (button?.querySelector?.('button') || button)?.getAttribute?.('aria-pressed') === 'true';
  }
  function toggleLike() { return press(likeButton()); }
  // Play / pause goes through the player itself (the bridge), like the Space key; without a recent
  // player sample, the <video>. Previous / next / shuffle / repeat press YouTube Music's buttons.
  const transport = {
    play: () => {
      if (bridge && lastSnapshot.videoId && performance.now() - lastSnapshot.at < 1500) {
        bridge.send({type: 'toggle-playback', payload: {videoId: lastSnapshot.videoId}});
        return;
      }
      const media = currentVideo();
      if (media) media.paused ? media.play() : media.pause();
      else press(barButton('#play-pause-button'));
    },
    // Previous restarts the song or goes back one: either shows as another song or the position
    // going back. (Comparing only the song and "under 2 seconds" saw no change for a restart near the
    // start, and the extra tap 1.5 s later then went back a song as well.)
    prev: () => {
      const id = lastSnapshot.videoId, time = lastSnapshot.time;
      return press(barButton('.previous-button'), () => lastSnapshot.videoId !== id || !(lastSnapshot.time >= time - 0.3));
    },
    // With shuffle on, the next song in the shuffled order.
    next: () => { if (shuffleMode && playNextShuffled()) return; pressChanging(barButton('.next-button'), trackState); },
    // Both shuffle buttons (toolbar, fullscreen lyrics): the extension's shuffle on / off.
    shuffle: () => {
      shuffleToggledHere = true;
      shuffleMode = !shuffleMode;
      shuffleOrder = [];
      shufflePlayed = [];
      shuffleLastCurrent = '';
      shuffleRoundEndedOn = '';
      try { chrome.storage.local.set({[SHUFFLE_MODE_KEY]: shuffleMode}); } catch (_) {}
      showShuffleOrder();
      flashButton(ui.shuffle);
      syncShuffleRepeat();
    },
    // YouTube Music's own shuffle (the toolbar): reorders the queue. Its button may not say whether
    // it is on, so what changes on it between the two is learned from our own presses.
    ytmShuffle: () => {
      const el = barButton('.shuffle');
      if (!el) return;
      const before = shuffleSignature(), wasOn = ytmShuffleOn();
      // One click on its own button. (A second "tap" sent when the list had not changed yet turned
      // YouTube Music's shuffle straight back off.)
      press(el);
      shuffleLearned.local = !wasOn;
      flashButton(ui.shuffle);
      syncShuffleRepeat();
      setTimeout(() => {
        const after = shuffleSignature();
        if (after && after !== before) {
          shuffleLearned.on = wasOn ? before : after;
          shuffleLearned.off = wasOn ? after : before;
        }
        syncShuffleRepeat();
      }, 700);
    },
    repeat: () => {
      // The mode as the player bar has it too: YouTube Music may change only its repeat-mode (and the
      // icon), not the button's labels. Read from the labels alone, the click looked untaken and a
      // second press ("tap") followed, so オフ went straight on to 1曲 and すべて was never reached.
      const el = barButton('.repeat');
      pressChanging(el, button => `${repeatMode()}|${stateOf(button)}`);
      flashButton(ui.repeat);
      setTimeout(syncShuffleRepeat, 150); setTimeout(syncShuffleRepeat, 500); setTimeout(syncShuffleRepeat, 1000);
    },
  };

  // A volume control: speaker button (mute) and a slider. Any number can be made; all stay in step.
  const volumeControls = new Set();
  // A small label under a control (the volume while it changes, the time under the pointer on the
  // progress bar). One for the page, fixed over everything: the toolbar's capsules clip what sticks
  // out of them, and the fullscreen lyrics cover the page.
  let tipEl = null, tipTimer = 0, tipOwner = null;
  // beside: put it to the right of the pointer (x), clear of the arrow, instead of centred on x;
  // to the pointer's left when there is no room on the right.
  function showTip(text, x, y, hideAfter = 0, owner = null, beside = false) {
    tipOwner = owner;
    if (!tipEl || !tipEl.isConnected) {
      tipEl = document.createElement('div');
      tipEl.className = 'ytmls-am-tip';
      tipEl.setAttribute('aria-hidden', 'true');
      document.body.append(tipEl);
    }
    if (tipEl.textContent !== text) tipEl.textContent = text;
    tipEl.classList.toggle('is-beside', beside);
    let leftX = Math.min(innerWidth - 24, Math.max(24, x));
    if (beside) {
      const width = tipEl.offsetWidth;
      // Clear of the arrow even when the system enlarges the pointer (Windows display scaling).
      const gap = 30;
      leftX = x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - 12 - width);
    }
    const left = `${Math.round(leftX)}px`, top = `${Math.round(y)}px`;
    if (tipEl.style.left !== left) tipEl.style.left = left;
    if (tipEl.style.top !== top) tipEl.style.top = top;
    if (!tipEl.classList.contains('is-on')) tipEl.classList.add('is-on');
    clearTimeout(tipTimer);
    if (hideAfter) tipTimer = setTimeout(hideTip, hideAfter);
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipEl?.classList.remove('is-on');
  }
  function volumeIcon(volume, muted) {
    return muted || volume === 0 ? ICONS.speakerMuted : volume < 50 ? ICONS.speakerLow : ICONS.speaker;
  }
  function createVolumeControl(className = '') {
    const wrap = document.createElement('div');
    wrap.className = `ytmls-am-volume ${className}`.trim();
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.className = 'ytmls-am-btn ytmls-am-volume-icon';
    mute.addEventListener('click', toggleMute);
    const slider = document.createElement('div');
    slider.className = 'ytmls-am-volume-slider';
    slider.setAttribute('role', 'slider');
    slider.setAttribute('aria-label', '音量');
    slider.setAttribute('aria-valuemin', '0');
    slider.setAttribute('aria-valuemax', '100');
    slider.tabIndex = 0;
    slider.innerHTML = '<span class="ytmls-am-volume-track"><span class="ytmls-am-volume-fill"></span></span><span class="ytmls-am-volume-knob"></span>';
    let dragging = false, hovering = false;
    // The volume as a number under the knob: while the pointer is over the slider or it is dragged,
    // and for a moment after the wheel or a key changed it.
    const tip = (hideAfter = 0) => {
      const rect = slider.getBoundingClientRect();
      if (!rect.width) return;
      const {volume, muted} = getVolume();
      showTip(muted ? '消音' : `${volume}%`, rect.left + rect.width * (muted ? 0 : volume / 100), rect.bottom + 6, hideAfter, slider);
    };
    const fromPointer = event => {
      const rect = slider.getBoundingClientRect();
      setVolume(((event.clientX - rect.left) / Math.max(1, rect.width)) * 100);
      tip();
    };
    slider.addEventListener('pointerenter', () => { hovering = true; tip(); });
    slider.addEventListener('pointerleave', () => { hovering = false; if (!dragging) hideTip(); });
    slider.addEventListener('pointerdown', event => {
      dragging = true; slider.setPointerCapture?.(event.pointerId); slider.classList.add('is-dragging'); fromPointer(event); event.preventDefault();
    });
    slider.addEventListener('pointermove', event => { if (dragging) fromPointer(event); });
    const end = () => { dragging = false; slider.classList.remove('is-dragging'); if (!hovering) tip(700); };
    slider.addEventListener('pointerup', end);
    slider.addEventListener('pointercancel', end);
    slider.addEventListener('keydown', event => {
      const step = {ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5}[event.key];
      if (step === undefined) return;
      event.preventDefault(); event.stopPropagation();
      setVolume(getVolume().volume + step);
      tip(900);
    });
    slider.addEventListener('wheel', event => { event.preventDefault(); setVolume(getVolume().volume + (event.deltaY < 0 ? 4 : -4)); tip(hovering ? 0 : 900); }, {passive: false});
    slider.addEventListener('blur', () => { if (!hovering && !dragging) hideTip(); });
    wrap.append(mute, slider);
    volumeControls.add({wrap, mute, slider});
    syncVolumeControls();
    return wrap;
  }
  function syncVolumeControls() {
    const {volume, muted} = getVolume();
    const shown = muted ? 0 : volume;
    for (const control of volumeControls) {
      if (!control.wrap.isConnected && control.wrap.dataset.mounted) { volumeControls.delete(control); continue; }
      // Each write only when the value changed (this runs with every toolbar refresh).
      if (control.wrap.isConnected && control.wrap.dataset.mounted !== '1') control.wrap.dataset.mounted = '1';
      if (control.slider.style.getPropertyValue('--level') !== String(shown / 100)) control.slider.style.setProperty('--level', String(shown / 100));
      if (control.slider.getAttribute('aria-valuenow') !== String(shown)) control.slider.setAttribute('aria-valuenow', String(shown));
      const valueText = muted ? '消音' : `${volume}%`;
      if (control.slider.getAttribute('aria-valuetext') !== valueText) control.slider.setAttribute('aria-valuetext', valueText);
      const label = muted ? '消音を解除' : '消音';
      if (control.mute.getAttribute('aria-label') !== label) { control.mute.setAttribute('aria-label', label); }
      const icon = volumeIcon(volume, muted);
      if (control.mute.dataset.icon !== icon) { control.mute.dataset.icon = icon; control.mute.innerHTML = icon; }
    }
  }

  globalThis.ytmlsAppleControls = Object.freeze({
    transport, getVolume, setVolume, toggleMute, isLiked, toggleLike,
    hasLike: () => Boolean(likeButton()),
    // Shuffle and repeat as YouTube Music has them now (the fullscreen lyrics show them too).
    repeatMode: () => repeatMode(), shuffleOn: () => shuffleOn(), shuffleNext: () => shuffleNextLabel(),
    // (Its place among all of YouTube Music's rows, hidden ones included, as the look-ahead counts them.)
    shuffleNextIndex: () => { const next = nextShuffleItem(); return next ? queueItems().indexOf(next.item) : -1; },
    shuffleRowOrder: item => Number(shuffleRowBox(item).style.order) || 0,
    // The extension's own shuffle needs only a queue to pick from.
    hasShuffle: () => true, hasRepeat: () => Boolean(barButton('.repeat')),
    createVolumeControl, syncVolumeControls,
    // The small label under a control (the fullscreen lyrics' progress bar uses it too).
    showTip: (text, x, y, hideAfter = 0, owner = null) => showTip(text, x, y, hideAfter, owner), hideTip: () => hideTip(),
    timeWithLyrics: seconds => timeWithLyrics(seconds),
    icons: ICONS,
  });

