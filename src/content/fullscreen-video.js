// ---------- 全画面歌詞の後ろの動画 ----------
// 曲／動画 and 歌詞 beside the volume, and the soft change between the artwork's look and the video's.
// The video itself is the page's, seen through the view (apple-shell.css, ytmls-am-video-full).
function createFullscreenVideoButtons(box) {
  const row = fullscreenNowPart('div', 'ytmls-full-video');
  row.hidden = true;
  const add = (parent, label, press) => {
    const button = fullscreenNowPart('button', '', {type: 'button', 'aria-pressed': 'false'}, label);
    button.addEventListener('click', press);
    parent.append(button);
    return button;
  };
  // YouTube Music's own switch on the page underneath is pressed; the marks follow what it does.
  const choose = side => {
    const toggle = fullscreenAvToggle();
    const button = toggle?.querySelector(`.${side}-button`);
    if (!button || ytmAvSelected(button) || ytmAvDisabled(toggle, button)) return;
    button.click();
    for (const wait of [0, 250, 900]) setTimeout(() => updateFullscreenVideoButtons(box), wait);
  };
  // Only the video, without the lyrics and their shade. For this opening of the view.
  // Before the switch (it is there only over the video): the switch stays where it is when pressed.
  box.nowLyrics = add(row, '歌詞', () => {
    box.dataset.lyricsOff = String(box.dataset.lyricsOff !== 'true');
    updateFullscreenVideoButtons(box);
    // 動画の形：左だけ: the video takes the whole window without the lyrics.
    globalThis.ytmlsFullscreenVideoSync?.(false);
  });
  box.nowLyrics.className = 'ytmls-full-lyrics-switch';
  const sides = fullscreenNowPart('div', 'ytmls-full-av', {role: 'group', 'aria-label': '曲と動画'});
  box.nowSong = add(sides, '曲', () => choose('song'));
  box.nowVideo = add(sides, '動画', () => choose('video'));
  row.append(sides);
  // The same glass bead as on the page's switch: it glides, and can be dragged.
  box.videoButtonsGone = new AbortController();
  attachGlassSegment(sides, {settleMs: 1000, signal: box.videoButtonsGone.signal});
  box.nowVideoRow = row;
  // Under the lyrics and under the controls, each fading by itself.
  for (const name of ['lyrics', 'controls']) {
    box.append(fullscreenNowPart('div', `ytmls-full-shade ytmls-full-shade-${name}`, {'aria-hidden': 'true'}));
  }
  return row;
}
// The page's switch, where a press would change what is behind the lyrics: null otherwise.
function fullscreenAvToggle() {
  const root = document.documentElement;
  if (!root.classList.contains('ytmls-am-page-open')) return null;
  if (STATE.showAvToggle === false || innerWidth < 936) return null;
  const toggle = ytmPart('ytmusic-player-page')?.querySelector('ytmusic-av-toggle');
  const [song, video] = ['.song-button', '.video-button'].map(name => toggle?.querySelector(name));
  return song && video && !ytmAvUnavailable(toggle, song, video) ? toggle : null;
}
function updateFullscreenVideoButtons(box) {
  if (!box.nowVideoRow || box.inert) return;
  const toggle = fullscreenAvToggle();
  updateFullscreenNoLyrics(box);
  const shown = document.documentElement.matches('.ytmls-am-video-full.ytmls-am-page-open');
  setHiddenIfNew(box.nowSong.parentElement, !toggle);
  setHiddenIfNew(box.nowLyrics, !shown || box.dataset.noLyrics === 'true');
  setHiddenIfNew(box.nowVideoRow, !toggle && box.nowLyrics.hidden);
  if (toggle) {
    for (const [button, side] of [
      [box.nowSong, 'song'],
      [box.nowVideo, 'video']
    ]) {
      setAttributeIfNew(button, 'aria-pressed', String(ytmAvSelected(toggle.querySelector(`.${side}-button`))));
    }
  }
  setAttributeIfNew(box.nowLyrics, 'aria-pressed', String(box.dataset.lyricsOff !== 'true'));
}

// video.js calls this just before the page changes over, and what it gives back just after: a copy of
// the look that goes lies over the new one and fades away. null: no view open, or no motion.
globalThis.ytmlsFullscreenVideoChange = (toVideo, still) => {
  const box = practiceFullscreen;
  if (!box || box.inert) return null;
  // The buttons are in another place now: the bead is there at once, its lifted drop not left behind.
  const settle = () => {
    updateFullscreenVideoButtons(box);
    box.nowSong.parentElement.glassSegment?.sync(false);
  };
  if (!playerFeedbackEnabled()) return settle;
  box.videoFade?.();
  const copies = [toVideo ? copyFullscreenBackground(box) : copyFullscreenVideo(box, still)];
  const cover = toVideo && box.querySelector('.ytmls-full-cover');
  const at = cover && !cover.hidden && cover.getBoundingClientRect();
  if (at?.width) {
    const melted = box.melt ? ' is-melted' : '';
    const picture = fullscreenNowPart('img', '', {alt: ''});
    picture.src = cover.currentSrc || cover.src;
    const copy = fullscreenNowPart('div', `ytmls-full-cover-copy${melted}`, {'aria-hidden': 'true'});
    copy.append(picture);
    const colors = box.melt && coverColors(cover);
    if (colors) {
      const glow = fullscreenNowPart('div', 'ytmls-full-melt-glow is-copy', {'aria-hidden': 'true'});
      glow.append(colors);
      copies.push(glow);
    }
    const soft = box.meltForm === 'blur' && blurredCover(cover);
    if (soft) copy.append(soft);
    for (const side of ['left', 'top', 'width', 'height']) copy.style[side] = `${at[side]}px`;
    copies.push(copy);
  }
  const list = box.querySelector('.ytmls-full-list');
  const was = list.getBoundingClientRect().left;
  return () => {
    settle();
    box.append(...copies);
    const timing = {duration: 520, easing: 'ease'};
    const motions = copies.map(el => el.animate([{opacity: 1}, {opacity: 0}], {...timing, fill: 'forwards'}));
    // The title and the controls are in another place there: they come up in it.
    motions.push(box.querySelector('.ytmls-full-now').animate([{opacity: 0}, {opacity: 1}], timing));
    // Beside the artwork the lyrics start further right than over the video: they glide there.
    const dx = was - list.getBoundingClientRect().left;
    if (dx) motions.push(list.animate([{translate: `${dx}px`}, {translate: '0px'}], timing));
    const end = () => {
      if (box.videoFade !== end) return;
      box.videoFade = null;
      for (const motion of motions) motion.cancel();
      for (const el of copies) el.remove();
    };
    box.videoFade = end;
    motions[0].finished.then(end, end);
  };
};
// With the shades as they are now (歌詞 off or the controls faded: without them).
function copyFullscreenVideo(box, still) {
  const copy = fullscreenNowPart('div', 'ytmls-full-look is-video', {'aria-hidden': 'true'});
  if (still) copy.append(still);
  // In its frame beside the lyrics (動画の形：左だけ): only that, there are no shades.
  if (document.documentElement.matches('.ytmls-am-video-side')) {
    const at = document.querySelector('ytmusic-player-page #main-panel > ytmusic-player').getBoundingClientRect();
    copy.classList.add('is-side');
    for (const side of ['left', 'top', 'width', 'height']) copy.style[side] = `${at[side]}px`;
    return copy;
  }
  for (const shade of box.querySelectorAll(':scope > .ytmls-full-shade')) {
    const same = shade.cloneNode();
    same.style.opacity = getComputedStyle(shade).opacity;
    copy.append(same);
  }
  return copy;
}
function copyFullscreenBackground(box) {
  const copy = fullscreenNowPart('div', 'ytmls-full-look', {'aria-hidden': 'true'});
  const moving = [...box.querySelectorAll(':scope > .ytmls-am-ambient.is-ready > canvas')].at(-1);
  const from = moving || box.querySelector('.ytmls-full-backdrop');
  if (!from?.width) return copy;
  const canvas = document.createElement('canvas');
  canvas.width = from.width;
  canvas.height = from.height;
  canvas.getContext('2d')?.drawImage(from, 0, 0);
  if (!moving) canvas.style.opacity = '0.65';
  copy.append(canvas);
  return copy;
}
