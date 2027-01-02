// The try-out page's own player (try-page.mjs): three songs, and the small bar 「確認用」.
(() => {
  'use strict';
  const {songs, clip} = globalThis.tryPage;
  const one = selector => document.querySelector(selector);
  const video = one('video');
  const player = document.getElementById('movie_player');
  const frame = one('ytmusic-player');
  const toggle = one('ytmusic-av-toggle');
  let at = 0;
  // The frames YouTube Music has around the picture, the ones the extension looks for.
  const wrap = (inner, tag, props = {}) => {
    const outer = Object.assign(document.createElement(tag), props);
    inner.before(outer);
    outer.append(inner);
    return outer;
  };
  const layout = wrap(one('ytmusic-player-page'), 'ytmusic-app-layout');
  layout.setAttribute('player-page-open', '');
  one('ytmusic-player-page').slot = 'player-page';
  // The backgrounds of YouTube Music's own bars: they are still there, unseen, over the page's edges.
  for (const id of ['nav-bar-background', 'mini-guide-background', 'player-bar-background']) {
    layout.append(Object.assign(document.createElement('div'), {id}));
  }
  // Opened and closed as on the real page: by the layout's attribute (stand-in.mjs hides the page instead).
  one('.toggle-player-page-button').addEventListener(
    'click',
    event => {
      event.stopImmediatePropagation();
      layout.toggleAttribute('player-page-open');
    },
    true
  );
  const panel = wrap(document.getElementById('player'), 'div', {id: 'main-panel'});
  panel.append(toggle, frame);
  // The switch is not in the column itself but in a box of its own there.
  wrap(toggle, 'div', {className: 'av-holder'});
  document.getElementById('player').remove();
  wrap(player, 'div', {id: 'song-video'});
  wrap(video, 'div', {className: 'html5-video-container'});
  // The box around the two columns, and the other two tabs with something in them.
  const content = wrap(panel, 'div', {className: 'content'});
  content.append(document.getElementById('side-panel'));
  const queue = Object.assign(document.createElement('ytmusic-player-queue'), {id: 'queue'});
  // The list's name with 保存, the switch 自動再生 (shown once the whole list is there), the songs.
  const head = document.createElement('ytmusic-queue-header-renderer');
  head.innerHTML =
    '<div class="container-name"><div class="title">再生中のリスト</div><div class="subtitle">確認用</div></div><div id="buttons">保存</div>';
  const autoplay = Object.assign(document.createElement('div'), {className: 'autoplay', textContent: '自動再生'});
  const list = Object.assign(document.createElement('div'), {id: 'contents'});
  queue.append(list);
  const related = Object.assign(document.createElement('div'), {id: 'related', textContent: 'おすすめ'});
  const renderer = document.getElementById('tab-renderer');
  renderer.append(head, autoplay, queue, related);
  document
    .querySelectorAll('tp-yt-paper-tab')
    .forEach((tab, i) =>
      tab.addEventListener('click', () =>
        renderer.setAttribute('page-type', `MUSIC_PAGE_TYPE_TRACK_${['QUEUE', 'LYRICS', 'RELATED'][i]}`)
      )
    );
  function show(index) {
    at = (index + songs.length) % songs.length;
    const song = songs[at];
    for (const img of document.querySelectorAll('#song-image img, ytmusic-player-bar img.image')) img.src = song.cover;
    one('ytmusic-player-bar .title').textContent = song.title;
    one('ytmusic-player-bar .byline').textContent = `${song.artist} • 確認用 • 2026`;
    navigator.mediaSession.metadata = new MediaMetadata({title: song.title, artist: song.artist});
    list.replaceChildren(
      ...songs.map((item, i) => {
        const row = document.createElement('ytmusic-player-queue-item');
        row.toggleAttribute('selected', i === at);
        row.data = {videoId: item.id, thumbnail: {thumbnails: [{url: item.cover, width: 544}]}};
        row.innerHTML = `<img src="${item.cover}"><div class="song-title">${item.title}</div><div class="byline">${item.artist} • 1:00</div><div class="duration">1:00</div><ytmusic-play-button-renderer></ytmusic-play-button-renderer>`;
        row.querySelector('ytmusic-play-button-renderer').addEventListener('click', () => show(i));
        return row;
      })
    );
    video.currentTime = 0;
    video.play().catch(() => {});
  }
  let volume = 60;
  let muted = false;
  Object.assign(player, {
    getVideoData: () => ({video_id: songs[at].id, title: songs[at].title, author: songs[at].artist}),
    getCurrentTime: () => video.currentTime,
    getDuration: () => video.duration || 60,
    getPlayerState: () => (video.paused ? 2 : 1),
    getPlaybackRate: () => video.playbackRate,
    playVideo: () => video.play(),
    pauseVideo: () => video.pause(),
    seekTo(time) {
      video.currentTime = time;
    },
    getVolume: () => volume,
    isMuted: () => muted,
    setVolume(value) {
      volume = value;
    },
    mute() {
      muted = true;
    },
    unMute() {
      muted = false;
    }
  });
  one('.next-button').addEventListener('click', () => show(at + 1));
  one('.previous-button').addEventListener('click', () => show(video.currentTime > 5 ? at : at - 1));
  video.addEventListener('ended', () => show(at + 1));
  new MutationObserver(() =>
    frame.toggleAttribute('video-mode', toggle.getAttribute('playback-mode').startsWith('OMV'))
  ).observe(toggle, {attributes: true, attributeFilter: ['playback-mode']});
  video.src = clip;
  show(0);

  const bar = document.createElement('div');
  bar.id = 'try-bar';
  const add = (label, press) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', press);
    bar.append(button);
  };
  const zoom = document.createElement('b');
  let scale = 1;
  const showZoom = () => {
    zoom.textContent = `確認用 ${Math.round(devicePixelRatio * 100)}%`;
    if (scale < 1) zoom.textContent += `（縮小表示 ${Math.round(scale * 100)}%）`;
  };
  showZoom();
  addEventListener('resize', showZoom);
  addEventListener('message', ({data}) => {
    if (!data?.tryScale) return;
    scale = data.tryScale;
    showZoom();
  });
  bar.append(zoom);
  add('次の曲', () => show(at + 1));
  add('更新のお知らせ', () => {
    globalThis.tryPage.cutOff();
    globalThis.tryPage.showNotice();
  });
  add('最初から', () => globalThis.tryPage.location.reload());
  document.body.append(bar);
})();
