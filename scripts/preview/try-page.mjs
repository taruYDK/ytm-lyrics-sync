// One HTML file to try the extension's screens by hand, in any Chrome or Edge, without installing it.
// Usage: NODE_PATH=$(npm root -g) node scripts/preview/try-page.mjs [out.html]
// The extension's own files go in as they are; only what needs a real extension or YouTube Music is
// stood in for (try-page-shim.js, try-page-frame.js, try-page-player.js). The page sends nothing anywhere.
// Needs the network for Roboto, ffmpeg for the moving picture and Playwright for the readings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {VIDEO_ID, LRC, COVER, LIGHT_COVER, page} from './stand-in.mjs';
import {openStyles} from '../open-selectors.cjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '../../extension');
const out = path.resolve(process.argv[2] || path.resolve(here, '../../out/try-page.html'));
const read = file => fs.readFileSync(path.join(ext, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
// Every change made to the extension's files is one of these; one that no longer fits stops the build.
function swap(text, from, to) {
  if (!text.includes(from)) throw new Error(`見つかりません: ${from}`);
  return text.replaceAll(from, to);
}

// ---------- songs ----------
// Each line's letters in four parts with their own times, so the light runs along the words.
const stamp = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const byWord = lrc =>
  lrc.replace(/^\[(\d+):([\d.]+)\](.+)$/gm, (_, m, s, text) => {
    const start = Number(m) * 60 + Number(s);
    const parts = /^[\x20-\x7e]+$/.test(text) ? text.match(/\S+\s*/g) : text.match(/.{1,3}/gu);
    return `[${stamp(start)}]${parts.map((part, i) => `<${stamp(start + (i * 2.9) / parts.length)}>${part}`).join('')}<${stamp(start + 2.9)}>`;
  });
const image = svg => 'data:image/svg+xml,' + encodeURIComponent(svg);
const songs = [
  {id: VIDEO_ID, title: '夜明けのうた', artist: 'Preview Artist', lrc: byWord(LRC), cover: image(COVER)},
  {
    id: 'preview0002',
    title: '白い朝（明るいジャケット）',
    artist: 'Preview Artist',
    lrc: LRC.split('\n')
      .reverse()
      .map((line, i) => line.replace(/^\[.*?\]/, `[${stamp(0.5 + i * 3.5)}]`))
      .join('\n'),
    cover: image(LIGHT_COVER)
  },
  {
    id: 'preview0003',
    title: '歌詞のない曲',
    artist: 'Preview Artist',
    cover: image(COVER.replace('#7b3fe4', '#1c7a4a'))
  }
];
const saved = Object.fromEntries(
  songs.filter(s => s.lrc).map(s => [s.id, {rawLrc: s.lrc, title: s.title, artist: s.artist, updatedAt: Date.now()}])
);

// ---------- a moving picture, 60 seconds ----------
const clipFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ytmls-try-')), 'clip.webm');
execFileSync('ffmpeg', [
  ...['-v', 'error', '-f', 'lavfi', '-i'],
  'gradients=s=1280x720:r=15:d=60:c0=0x1b2450:c1=0xc2607a:c2=0xf5b26b:c3=0x2a7f9e:n=4:speed=0.004',
  ...[
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libvpx',
    '-b:v',
    '450k',
    '-g',
    '30',
    '-deadline',
    'realtime',
    '-cpu-used',
    '6',
    clipFile
  ]
]);
const clip = 'data:video/webm;base64,' + fs.readFileSync(clipFile).toString('base64');

// ---------- Roboto, the letters YouTube Music itself brings (Japanese ones are the computer's own) ----------
const get = async (url, headers) => {
  const reply = await fetch(url, {headers});
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
  return Buffer.from(await reply.arrayBuffer());
};
const fontCss = String(
  await get('https://fonts.googleapis.com/css2?family=Roboto:wght@400..800', {
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  })
);
const latin = fontCss.slice(fontCss.lastIndexOf('@font-face'));
const fontUrl = /url\((https:[^)]+)\)/.exec(latin)[1];
const roboto = latin.replace(fontUrl, 'data:font/woff2;base64,' + (await get(fontUrl)).toString('base64'));

// ---------- readings: asked once of the real extension ----------
const words = JSON.parse(read('vendor/readings/english.json'));
const english = Object.fromEntries(
  [...new Set(LRC.toLowerCase().match(/[a-z]+(?:'[a-z]+)*/g))].filter(w => w in words).map(w => [w, words[w]])
);
const tokens = {};
{
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ytmls-try-'));
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const tab = await context.newPage();
  await tab.goto(`chrome-extension://${new URL(worker.url()).host}/popup/popup.html`);
  const texts = new Set([
    '歌詞',
    ...songs.flatMap(s => [s.title, ...LRC.split('\n').map(l => l.replace(/^\[.*?\]/, ''))])
  ]);
  for (const text of texts) {
    const reply = await tab.evaluate(t => chrome.runtime.sendMessage({type: 'YTMLS_JAPANESE_TOKENS', text: t}), text);
    if (reply?.ok) tokens[text] = reply.tokens;
  }
  await context.close();
}

// ---------- the extension's files ----------
const inline = code => code.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const mine = file => fs.readFileSync(path.join(here, file), 'utf8');
const script = code => `<script>${inline(code)}</script>`;
// Several files as one world: they share their names, and get the stand-ins instead of the browser's own.
const world = (role, files, edit = code => code) =>
  script(
    `(function (chrome, location, fetch, importScripts) {\n${files.map(file => edit(read(file), file)).join('\n;\n')}\n})(tryPage.chrome('${role}'), tryPage.location, () => Promise.reject(new Error('確認用ページでは通信しません')), () => {});`
  );
// The covers are in the file itself, not at an https address; and the bar's button for the notice.
const swaps = {
  'page/content.js': [
    ['event.origin === origin && ', ''],
    ['\nfunction runtimeAvailable(', '\ntryPage.showNotice = () => runtimeAvailable();\nfunction runtimeAvailable(']
  ],
  'popup/popup-embed.js': [["'https://music.youtube.com')", "'*')"]],
  'popup/backup-view.js': [
    ['frame?.contentWindow?.ytmlsBackupPage', 'frame && tryFrame.backup'],
    ["event.target.contentWindow.addEventListener('ytmls", "addEventListener('ytmls"]
  ],
  'backup/backup-embed.js': [
    ['window.parent.ytmlsBackupView?.close()', "window.parent.postMessage({tryBackup: 'close'}, '*')"]
  ],
  'page/music-glass.js': [["url.protocol === 'https:' &&", "url.protocol === 'data:' ||"]],
  'page/apple-shell.js': [
    ['/^https:\\/\\//.test(', '/^data:/.test('],
    ['/^https:/.test(', '/^data:/.test(']
  ]
};
const forPage = (code, file) => (swaps[file] || []).reduce((text, [a, b]) => swap(text, a, b), code);

// The settings and backup pages are in the file too: a frame given one of their addresses gets its text.
const opener = pages => `{
  const pages = ${json(pages)};
  const src = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
    ...src,
    set(value) {
      const html = pages[/^about:ytmls\\/([^?#]*)/.exec(value)?.[1]];
      if (html) this.srcdoc = html;
      else src.set.call(this, value);
    }
  });
}`;
const shown = {...manifest, version_name: `${manifest.version_name || manifest.version}（確認用）`};
function framed(name, folder, inner = {}) {
  let html = read(name);
  html = html.replace(
    /<link rel="stylesheet" href="([^"]+)" \/>/g,
    (_, href) => `<style>${read(folder + href)}</style>`
  );
  html = html.replace(/src="(\.\.\/icons\/[^"]+)"/g, (_, src) => {
    return `src="data:image/png;base64,${fs.readFileSync(path.join(ext, folder, src)).toString('base64')}"`;
  });
  html = html.replaceAll('href="../backup/backup.html', 'href="about:ytmls/backup/backup.html');
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) =>
    script(
      forPage(read(path.posix.join(folder, src)), path.posix.join(folder, src)).replace(/\blocation\./g, 'tryLocation.')
    )
  );
  const start = `var tryFrame = {manifest: ${json(shown)}, inBackup: ${folder === 'backup/'}};
var tryLocation = {search: '?embedded=1', hash: '', protocol: 'chrome-extension:', hostname: 'try-page'};
${opener(inner)}`;
  return html.replace(
    '<head>',
    () => `<head><base href="about:srcdoc">${script(start)}${script(mine('try-page-frame.js'))}`
  );
}
const settings = framed('popup/popup.html', 'popup/', {'backup/backup.html': framed('backup/backup.html', 'backup/')});

const [early, bridge, main, look] = manifest.content_scripts;
// As in the package (open-selectors.cjs).
const styles = [...main.css, ...look.css].map(file => `<style>${openStyles(read(file))}</style>`).join('\n');
const data = {
  songs,
  clip,
  tokens,
  english,
  manifest: shown,
  seed: {local: {ytmlsLocalLyricsV200: saved}, sync: {}}
};
const setup = `var tryPage = ${json(data)};
${opener({'popup/popup.html': settings})}
tryPage.location = {href: 'https://music.youtube.com/watch', origin: 'https://music.youtube.com', hostname: 'music.youtube.com', protocol: 'https:', pathname: '/watch', search: '', hash: '', assign() {}, reload: () => parent.postMessage({tryAgain: true}, '*')};`;

// ---------- the page ----------
let html = page(false).replaceAll('${START}', '0');
html = swap(html, '<title>YouTube Music</title>', '<title>歌詞シンクロの確認用ページ</title>');
html = swap(html, '</button></yt-icon-button>YouTube Music<', '</button></yt-icon-button>確認用<');
html = swap(html, `https://i.ytimg.com/vi/${VIDEO_ID}/cover.svg`, songs[0].cover);
html = swap(html, ' src="/preview.wav"', ' playsinline');
// (Put in by a function: in a plain text a $ and the mark after it would mean something to replace().)
html = html.replace(
  '<head>',
  () => `<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' data: blob:; frame-src 'none'; form-action 'none'">
<style>${roboto}</style>
${script(setup)}${script(mine('try-page-shim.js'))}
${world('page', early.js)}${world('page', bridge.js)}`
);
html = html.replace(
  '</head>',
  () => `<style>
/* The page's boxes as on the real page (its 診断情報 at 1912x994): the page is a
   plain block, its two columns are side by side only inside .content, and #main-panel's space at the
   sides comes on top of its width. */
#nav-bar-background{position:fixed;inset:0 0 auto;height:64px;z-index:5;background:#030303}#mini-guide-background{position:fixed;left:0;top:0;width:72px;height:100%;z-index:3;background:#030303}
#player-bar-background{position:fixed;inset:auto 0 0;height:72px;z-index:4;background:#212121}
ytmusic-app-layout{display:block}ytmusic-player-page{display:block;top:64px;bottom:72px;left:72px;padding:0;overflow:hidden}ytmusic-player-page{z-index:2}
ytmusic-player-page>.content{position:relative;display:flex;height:100%;box-sizing:border-box;padding:64px 96px 0}
#main-panel{flex:1;position:relative;display:flex;flex-direction:column;align-items:center;height:100%;box-sizing:content-box;min-width:0;padding:0 max(0px,calc(((100vw - 192px)*.64 - 96px - (100vh - 360px))/2))}.av-holder{display:flex;justify-content:center;padding-bottom:64px}
#main-panel:has(>ytmusic-player[video-mode]){padding:0}
#main-panel>ytmusic-player{display:block;position:relative;flex:none;margin:auto 0;width:100%;max-width:800px;aspect-ratio:1}#main-panel>ytmusic-player[video-mode]{aspect-ratio:16/9;max-width:none}
#side-panel{position:relative;flex:none;box-sizing:border-box;width:36%;max-width:800px;margin-left:96px}
#tab-renderer{position:relative;flex:none;height:100%;flex-shrink:1}ytmusic-queue-header-renderer{display:flex;justify-content:space-between;align-items:center;padding:16px 0}#tab-renderer>.autoplay{padding:8px}#tab-renderer:not([page-type$=QUEUE])>:is(ytmusic-queue-header-renderer,.autoplay){display:none}#queue #contents>*{display:flex;gap:12px;align-items:center;padding:8px}#queue img{width:40px;border-radius:4px}#queue .duration{margin-left:auto}
#tab-renderer:not([page-type$=QUEUE])>#queue,#tab-renderer:not([page-type$=RELATED])>#related{display:none}
#song-image img{width:100%}#song-video,#movie_player,.html5-video-container{position:absolute;inset:0}video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
ytmusic-player[video-mode] #song-image{display:none}ytmusic-player:not([video-mode],[is-advertisement-playing]) #song-video{visibility:hidden}ytmusic-player[is-advertisement-playing] #song-image{display:none}
#try-bar{position:fixed;left:12px;top:62px;z-index:99999;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;border-radius:10px;background:#fff;color:#111;font:12px/1.4 sans-serif;box-shadow:0 4px 18px #0008;opacity:.85}
#try-bar button{border:0;border-radius:6px;padding:4px 8px;background:#e6e6ea;color:#111;font:inherit;cursor:pointer}
body:has(#ytmls-fullscreen,#ytmls-settings-overlay) #try-bar{display:none}
</style>${styles}</head>`
);
html = html.replace(
  '</body>',
  () =>
    `${script(mine('try-page-player.js'))}
${world('background', ['shared/settings-schema.js', 'shared/backup-validation.js', 'shared/backup-download.js', 'background/storage-broker.js'])}
${world('page', [...main.js, ...look.js], forPage)}
</body>`
);
fs.mkdirSync(path.dirname(out), {recursive: true});
// The page lies in a frame: in a narrow view (an app's side panel, a phone) it stays as wide as a small
// window and is shown smaller, instead of falling apart. From 1100px on it is not scaled at all.
html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>歌詞シンクロの確認用ページ</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#030303}iframe{display:block;border:0;transform-origin:0 0}</style></head><body><iframe title="確認用ページ" allow="autoplay; fullscreen"></iframe>
${script(`const text = ${json(html)};
const frame = document.querySelector('iframe');
const fit = () => {
  const scale = Math.min(1, innerWidth / 1100);
  frame.style.width = innerWidth / scale + 'px';
  frame.style.height = innerHeight / scale + 'px';
  frame.style.transform = scale < 1 ? 'scale(' + scale + ')' : '';
  frame.contentWindow.postMessage({tryScale: scale}, '*');
};
frame.addEventListener('load', () => { fit(); frame.focus(); });
addEventListener('resize', fit);
addEventListener('message', event => { if (event.source === frame.contentWindow && event.data?.tryAgain) frame.srcdoc = text; });
fit();
frame.srcdoc = text;`)}</body></html>`;
fs.writeFileSync(out, html);
console.log(`${out}（${(html.length / 1e6).toFixed(1)} MB、読み ${Object.keys(tokens).length} 行）`);
