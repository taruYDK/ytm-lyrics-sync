// The stand-in YouTube Music page: its markup, song and covers (used by preview.mjs and try-page.mjs).
export const VIDEO_ID = 'preview0001';
export const LRC = [
  '[00:00.50]夜明け前の街を歩いてく',
  '[00:04.00]まだ誰も知らない歌を',
  '[00:07.50]胸の奥で鳴らしながら',
  '[00:11.00]運命なんて信じないけど',
  '[00:14.50]Hold on, the light is coming',
  '[00:18.00]君の声が聞こえる気がした',
  '[00:21.50]遠くで揺れる信号の青',
  '[00:25.00]ひとつずつ数えて',
  '[00:28.50]明日へ続く道を',
  '[00:32.00]二人で選んだ',
  "[00:35.50]Don't let go of this moment",
  '[00:39.00]何度でも思い出して',
  '[00:42.50]この空の色を'
].join('\n');
// PREVIEW_LRC='<lrc>' and PREVIEW_START=<seconds> change the stand-in song's lyrics and where it starts.
// PREVIEW_TAB=queue opens the page on Up Next: the lyrics tab is never shown.
export const PREVIEW_LRC = process.env.PREVIEW_LRC || LRC;
export let COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="544" height="544"><defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5e7e"/><stop offset=".5" stop-color="#7b3fe4"/><stop offset="1" stop-color="#1fb6c9"/></linearGradient>
<radialGradient id="s" cx=".3" cy=".3" r=".6"><stop offset="0" stop-color="#ffd36e" stop-opacity=".9"/><stop offset="1" stop-color="#ffd36e" stop-opacity="0"/></radialGradient></defs>
<rect width="544" height="544" fill="url(#g)"/><rect width="544" height="544" fill="url(#s)"/><circle cx="380" cy="360" r="110" fill="#0b1030" opacity=".55"/></svg>`;
// PREVIEW_COVER=yellow: a bright, busy yellow cover (sky, field, figures) to judge glass over light artwork.
const YELLOW_COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="544" height="544"><rect width="544" height="544" fill="#f4e04a"/>
<rect width="544" height="190" fill="#9fd3f0"/><path d="M0 200q140-40 272 0t272-10v354H0z" fill="#d9c93a"/>
<circle cx="270" cy="300" r="90" fill="#f6b73c"/><rect x="230" y="330" width="80" height="170" fill="#6b4a2a"/>
<circle cx="120" cy="380" r="50" fill="#5a6ea8"/><circle cx="430" cy="420" r="40" fill="#222"/><text x="300" y="90" font-size="44" font-weight="900" fill="#7a2a14">NOTTEKE!</text></svg>`;
if (process.env.PREVIEW_COVER === 'yellow') COVER = YELLOW_COVER;
// PREVIEW_COVER=red: an almost all-red cover, to judge how the moving background tones down a glaring one.
if (process.env.PREVIEW_COVER === 'red') {
  COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="544" height="544"><rect width="544" height="544" fill="#e8101c"/><circle cx="380" cy="160" r="90" fill="#ff3b30"/><rect x="60" y="360" width="200" height="120" fill="#b0000d"/><text x="40" y="300" font-size="64" font-weight="900" fill="#fff">RED</text></svg>`;
}
export const LIGHT_COVER = COVER.replace('#ff5e7e', '#fff3c4')
  .replace('#7b3fe4', '#ffd9e6')
  .replace('#1fb6c9', '#cdeffd');

// PREVIEW_GUIDE=full: the wide side menu (≡) instead of the narrow one.
const ICON =
  '<yt-icon class="guide-icon"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><circle cx="12" cy="12" r="7"/></svg></yt-icon>';
// The real structure of YouTube Music's wide side menu (from 診断情報 → Guide layout).
const entry = (title, sub, active) =>
  `<ytmusic-guide-entry-renderer${active ? ' active' : ''}><tp-yt-paper-item>${ICON}<div class="title-column"><div class="title-group"><yt-formatted-string class="title">${title}</yt-formatted-string></div>${sub ? `<div class="subtitle-group"><yt-formatted-string class="subtitle">${sub}</yt-formatted-string></div>` : ''}</div></tp-yt-paper-item></ytmusic-guide-entry-renderer>`;
const FULL_GUIDE = `<tp-yt-app-drawer id="guide" slot="guide" opened persistent><div id="contentContainer"><div id="guide-wrapper"><div id="guide-content"><ytmusic-guide-renderer id="guide-renderer"><div id="sections">
<ytmusic-guide-section-renderer><div id="items" class="scroller">${entry('ホーム', '', true)}${entry('探索')}${entry('ライブラリ')}</div></ytmusic-guide-section-renderer>
<ytmusic-guide-section-renderer><div id="items" class="scroller">${entry('高評価', '自動プレイリスト')}${entry('ドライブ用', 'あなた')}${entry('作業用 BGM', 'あなた')}${entry('アニソン', 'あなた')}</div></ytmusic-guide-section-renderer>
</div></ytmusic-guide-renderer></div></div></div></tp-yt-app-drawer>`;
const miniEntry = (icon, title, active) =>
  `<ytmusic-guide-entry-renderer${active ? ' active' : ''}><tp-yt-paper-item class="mini">${ICON}<div class="title-column"><div class="title-group"><yt-formatted-string class="title">${title}</yt-formatted-string></div></div></tp-yt-paper-item></ytmusic-guide-entry-renderer>`;
// The narrow side menu: the same element type as the wide one, with the id #mini-guide-renderer.
const MINI_GUIDE = `<div id="mini-col"><ytmusic-guide-renderer id="mini-guide-renderer"><div id="sections"><ytmusic-guide-section-renderer><div id="items" class="scroller">${miniEntry('', 'ホーム', true)}${miniEntry('', '探索')}${miniEntry('', 'ライブラリ')}</div></ytmusic-guide-section-renderer></div></ytmusic-guide-renderer></div>`;
const FULL = process.env.PREVIEW_GUIDE === 'full';

export function page(light) {
  return `<!doctype html><html${light ? '' : ' dark'}><head><meta charset="utf-8"><title>YouTube Music</title>
<style>
 html,body{margin:0;height:100%;background:#030303;color:#fff;font-family:Roboto,Arial,sans-serif;overflow:hidden}
 ytmusic-app{display:block;height:100%}
 ytmusic-nav-bar{position:fixed;top:0;left:0;right:0;height:64px;display:flex;align-items:center;padding:0 24px;background:#030303;z-index:3}
 tp-yt-app-drawer{position:fixed;left:0;top:0;bottom:0;width:240px;z-index:2;display:block} #contentContainer,#guide-wrapper{height:100%} #guide-content{height:100%;padding-top:64px;box-sizing:border-box}
 ytmusic-guide-renderer{display:block;height:calc(100% - 96px)} #sections{height:100%;overflow:auto} #items{padding:0 8px}
 ytmusic-guide-entry-renderer{display:block} ytmusic-guide-renderer tp-yt-paper-item{display:flex;align-items:center;gap:24px;padding:0 24px;height:48px;font-size:14px}
 ytmusic-guide-renderer yt-icon{width:24px;height:24px;display:inline-flex;color:#fff} ytmusic-guide-renderer .title-column{display:flex;flex-direction:column}
 ytmusic-guide-renderer .subtitle{font-size:12px;color:#aaa} ytmusic-guide-entry-renderer[active] tp-yt-paper-item{background:#ffffff1f}
 ytmusic-guide-section-renderer{display:block;border-top:1px solid #333;padding:8px 0}
 ytmusic-player-page{position:fixed;top:64px;left:${FULL ? 240 : 72}px;right:0;bottom:72px;display:flex;gap:48px;padding:24px 48px;box-sizing:border-box}
 #player{flex:1;display:flex;align-items:center;justify-content:center}
 #song-image img{width:min(40vw,480px);aspect-ratio:1;border-radius:8px}
 #side-panel{width:min(38vw,560px);display:flex;flex-direction:column;min-height:0}
 tp-yt-paper-tabs{display:flex;gap:0;border-bottom:1px solid #333}
 tp-yt-paper-tab{display:inline-flex;align-items:center;justify-content:center;flex:1 1 auto;box-sizing:border-box;height:48px;padding:0 12px;overflow:hidden;font-weight:500;color:#aaa;cursor:pointer}
 .tab-content{display:flex;align-items:center;justify-content:center;flex:1 1 auto;height:100%}
 tp-yt-paper-tab[aria-selected="true"]{color:#fff;border-bottom:2px solid #fff}
 #tab-renderer{flex:1;min-height:0;overflow:auto;display:block}
 ytmusic-player-bar{position:fixed;left:0;right:0;bottom:0;height:72px;overflow:visible;background:#212121;display:flex;align-items:center;gap:16px;padding:0 16px;z-index:4}
 ytmusic-player-bar .thumbnail-image-wrapper img{width:40px;height:40px;border-radius:2px}
 .middle-controls{display:flex;align-items:center;gap:12px;flex:1}
 .middle-controls-buttons{display:flex;gap:8px;align-items:center}
 ytmusic-search-box{display:block;margin-left:140px;width:480px;height:40px}
 ytmusic-search-box .search-box{height:100%;box-sizing:border-box;border:1px solid #ffffff26;border-radius:8px;background:#ffffff1a;display:flex;align-items:center;padding:0 14px}
 ytmusic-search-box input{flex:1;background:none;border:0;color:#fff;font-size:15px;outline:none}
 #mini-col{position:fixed;left:0;top:64px;bottom:0;width:72px;z-index:3}
 #mini-guide-renderer{display:block;height:calc(100% - 96px)} #mini-guide-renderer #sections{height:100%} #mini-guide-renderer #items{padding:6px 8px}
 #mini-guide-renderer tp-yt-paper-item{display:flex;flex-direction:column;align-items:center;gap:2px;height:auto;padding:10px 0}
 #mini-guide-renderer yt-icon{width:24px;height:24px;display:inline-flex;color:#fff}
 ytmusic-mini-guide-entry-renderer{display:block;width:56px;margin:0 8px}
 tp-yt-paper-item{display:block;text-align:center;font-size:10px;padding:8px 0;border-radius:8px;line-height:1.6}
 ytmusic-mini-guide-entry-renderer[active] tp-yt-paper-item{background:#ffffff1f}
 #progress-bar{position:absolute;left:0;right:0;top:-6px;height:14px;display:block;cursor:pointer}
 #sliderContainer{position:relative;height:100%}
 #sliderBar{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:block}
 #progressContainer{position:relative;height:2px;background:var(--paper-slider-container-color,#ffffff33)}
 #secondaryProgress,#primaryProgress{position:absolute;inset:0;transform-origin:left}
 #secondaryProgress{background:var(--paper-slider-secondary-color,#ffffff55);transform:scaleX(.7)}
 #primaryProgress{background:var(--paper-slider-active-color,red);transform:scaleX(.4)}
 #sliderKnob{position:absolute;left:40%;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;opacity:0;transition:opacity .2s}
 #progress-bar:hover #sliderKnob{opacity:1}
 #sliderKnobInner{width:100%;height:100%;border-radius:50%;background:var(--paper-slider-knob-color,red)}
 ytmusic-player-bar .title{font-weight:500}.byline{color:#aaa;font-size:14px}
</style></head><body><ytmusic-app>
<ytmusic-nav-bar><yt-icon-button id="guide-button"><button>≡</button></yt-icon-button>YouTube Music<ytmusic-settings-button style="margin-left:auto"><button id="button">A</button></ytmusic-settings-button><ytmusic-search-box><div class="search-box"><input id="input" placeholder="曲、アルバム、アーティスト、ポッドキャストを検索"></div></ytmusic-search-box></ytmusic-nav-bar>
${FULL ? FULL_GUIDE : MINI_GUIDE}
<ytmusic-player-page player-page-open_ player-ui-state="PLAYER_PAGE_OPEN">
 <div id="player" style="flex-direction:column;gap:16px"><ytmusic-av-toggle playback-mode="ATV_PREFERRED" style="display:flex;justify-content:center"><div id="av-id" class="av-toggle"><button class="song-button">曲</button><button class="video-button">動画</button></div></ytmusic-av-toggle><ytmusic-player><div id="song-image"><img src="https://i.ytimg.com/vi/${VIDEO_ID}/cover.svg"></div>
  <div id="movie_player"><video class="html5-main-video" muted autoplay src="/preview.wav"></video></div></ytmusic-player></div>
 <div id="side-panel"><tp-yt-paper-tabs id="tabs">
  <tp-yt-paper-tab role="tab" aria-selected="false"><div class="tab-content">次のコンテンツ</div></tp-yt-paper-tab>
  <tp-yt-paper-tab role="tab" aria-selected="true"><div class="tab-content">歌詞</div></tp-yt-paper-tab>
  <tp-yt-paper-tab role="tab" aria-selected="false"><div class="tab-content">関連</div></tp-yt-paper-tab></tp-yt-paper-tabs>
  <ytmusic-tab-renderer id="tab-renderer" page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"><div class="lyrics-placeholder"></div></ytmusic-tab-renderer></div>
</ytmusic-player-page>
<ytmusic-player-bar class="ytmusic-app"><tp-yt-paper-slider id="progress-bar"><div id="sliderContainer"><tp-yt-paper-progress id="sliderBar"><div id="progressContainer"><div id="secondaryProgress"></div><div id="primaryProgress"></div></div></tp-yt-paper-progress><div id="sliderKnob"><div id="sliderKnobInner"></div></div></div></tp-yt-paper-slider><div class="thumbnail-image-wrapper"><img class="image" src="https://i.ytimg.com/vi/${VIDEO_ID}/cover.svg"></div>
 <div class="middle-controls"><div class="content-info-wrapper"><div class="title ytmusic-player-bar">夜明けのうた</div><div class="byline ytmusic-player-bar">Preview Artist • Preview Album • 2026</div></div>
 <div class="middle-controls-buttons"><ytmusic-like-button-renderer like-status="INDIFFERENT"><div id="button-shape-like"><button aria-pressed="false">like</button></div></ytmusic-like-button-renderer></div></div>
 <div class="left-controls"><tp-yt-paper-icon-button class="previous-button" title="前の曲"></tp-yt-paper-icon-button><tp-yt-paper-icon-button id="play-pause-button" title="一時停止"></tp-yt-paper-icon-button><tp-yt-paper-icon-button class="next-button" title="次の曲"></tp-yt-paper-icon-button></div>
 <div id="right-controls"><tp-yt-paper-icon-button class="shuffle" title="シャッフル"></tp-yt-paper-icon-button><tp-yt-paper-icon-button class="repeat" title="リピートオフ"></tp-yt-paper-icon-button><tp-yt-paper-icon-button class="toggle-player-page-button"></tp-yt-paper-icon-button></div></ytmusic-player-bar>
</ytmusic-app>
<script>
 const start = performance.now() - ${'${START}'} * 1000;
 const p = document.getElementById('movie_player');
 p.getVideoData = () => ({video_id: '${VIDEO_ID}', title: '夜明けのうた', author: 'Preview Artist'});
 p.getCurrentTime = () => (performance.now() - start) / 1000;
 p.getDuration = () => 200; p.getPlayerState = () => 1; p.getPlaybackRate = () => 1;
 // Tabs select on click or tap, like YouTube Music's paper-tabs.
 for (const t of document.querySelectorAll('tp-yt-paper-tab')) for (const type of ['click', 'tap']) t.addEventListener(type, () => {
  for (const o of document.querySelectorAll('tp-yt-paper-tab')) o.setAttribute('aria-selected', String(o === t));
 });
 const v = document.querySelector('video'); v.addEventListener('loadedmetadata', () => { v.currentTime = ${'${START}'}; v.play().catch(() => {}); }, {once: true});
 document.querySelector('#button-shape-like button').addEventListener('click', () => { const r = document.querySelector('ytmusic-like-button-renderer'); r.setAttribute('like-status', r.getAttribute('like-status') === 'LIKE' ? 'INDIFFERENT' : 'LIKE'); });
 { const sh = document.querySelector('.shuffle'); sh.addEventListener('click', () => sh.classList.toggle('on')); }
 { const r = document.querySelector('.repeat'), modes = ['リピートオフ', 'すべてリピート', '1 曲リピート']; let m = 0; r.addEventListener('click', () => { m = (m + 1) % 3; r.title = modes[m]; }); }
 document.querySelector('.song-button').addEventListener('click', () => document.querySelector('ytmusic-av-toggle').setAttribute('playback-mode', 'ATV_PREFERRED'));
 document.querySelector('.video-button').addEventListener('click', () => document.querySelector('ytmusic-av-toggle').setAttribute('playback-mode', 'OMV_PREFERRED'));
 p.pauseVideo = () => v.pause(); p.playVideo = () => v.play(); p.getPlayerState = () => v.paused ? 2 : 1;
 document.getElementById('play-pause-button').addEventListener('click', () => v.paused ? v.play() : v.pause());
 document.querySelector('.toggle-player-page-button').addEventListener('click', () => { const pg = document.querySelector('ytmusic-player-page'); pg.hidden = !pg.hidden; });
 navigator.mediaSession.metadata = new MediaMetadata({title: '夜明けのうた', artist: 'Preview Artist'});
</script></body></html>`;
}
