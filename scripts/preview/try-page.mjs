// One HTML file to try the extension's screens by hand, in any Chrome or Edge, without installing it.
// Usage: NODE_PATH=$(npm root -g) node scripts/preview/try-page.mjs [out.html]
// The extension's own files go in as they are; only what needs a real extension or YouTube Music is
// stood in for (try-page-shim.js, try-page-player.js). Nothing is sent anywhere but Google Fonts (Roboto,
// the letters YouTube Music itself uses). Needs ffmpeg for the moving picture and Playwright for the readings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {VIDEO_ID, LRC, COVER, LIGHT_COVER, page} from './stand-in.mjs';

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
const script = code => `<script>${inline(code)}</script>`;
// Several files as one world: they share their names, and get the stand-ins instead of the browser's own.
const world = (role, files, edit = code => code) =>
  script(
    `(function (chrome, location, fetch, importScripts) {\n${files.map(file => edit(read(file), file)).join('\n;\n')}\n})(tryPage.chrome('${role}'), tryPage.location, () => Promise.reject(new Error('確認用ページでは通信しません')), () => {});`
  );
// The covers are in the file itself, not at an https address; and the bar's button for the notice.
const swaps = {
  'page/content.js': [
    ['\nfunction runtimeAvailable(', '\ntryPage.showNotice = () => runtimeAvailable();\nfunction runtimeAvailable(']
  ],
  'page/music-glass.js': [["url.protocol === 'https:' &&", "url.protocol === 'data:' ||"]],
  'page/apple-shell.js': [
    ['/^https:\\/\\//.test(', '/^data:/.test('],
    ['/^https:/.test(', '/^data:/.test(']
  ]
};
const forPage = (code, file) => (swaps[file] || []).reduce((text, [a, b]) => swap(text, a, b), code);

function framed(name, folder) {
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
      read(path.posix.join(folder, src))
        .replace(/\blocation\./g, 'tryLocation.')
        .replaceAll("'https://music.youtube.com')", "'*')")
    )
  );
  const start = `var chrome = window.chrome = parent.tryPage.chrome('page'); window.tryPage = parent.tryPage; tryPage.openFramesIn(window); var tryLocation = {search: '?embedded=1', hash: '', protocol: 'chrome-extension:', hostname: 'try-page'};`;
  return html.replace('<head>', `<head><base href="about:srcdoc">${script(start)}`);
}
const pages = {
  'popup/popup.html': framed('popup/popup.html', 'popup/'),
  'backup/backup.html': framed('backup/backup.html', 'backup/')
};

const [early, bridge, main, look] = manifest.content_scripts;
const styles = [...main.css, ...look.css].map(file => `<style>${read(file)}</style>`).join('\n');
const data = {
  pages,
  songs,
  clip,
  tokens,
  english,
  manifest: {...manifest, version_name: `${manifest.version_name || manifest.version}（確認用）`},
  seed: {local: {ytmlsLocalLyricsV200: saved}, sync: {videoStyle: 'full'}}
};
const setup = `var tryPage = ${JSON.stringify(data).replaceAll('<', '\\u003c')};
tryPage.location = {href: 'https://music.youtube.com/watch', origin: 'https://music.youtube.com', hostname: 'music.youtube.com', protocol: 'https:', pathname: '/watch', search: '', hash: '', assign() {}, reload: () => location.reload()};`;

// ---------- the page ----------
let html = page(false).replaceAll('${START}', '0');
html = swap(html, '<title>YouTube Music</title>', '<title>歌詞シンクロの確認用ページ</title>');
html = swap(html, '</button></yt-icon-button>YouTube Music<', '</button></yt-icon-button>確認用<');
html = swap(html, `https://i.ytimg.com/vi/${VIDEO_ID}/cover.svg`, songs[0].cover);
html = swap(html, ' src="/preview.wav"', ' playsinline');
html = html.replace(
  '<head>',
  `<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; frame-src 'none'; form-action 'none'">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700;800&display=swap">
${script(setup)}${script(fs.readFileSync(path.join(here, 'try-page-shim.js'), 'utf8'))}
${world('page', early.js)}${world('page', bridge.js)}`
);
html = html.replace(
  '</head>',
  `<style>
ytmusic-app-layout{display:block}ytmusic-player-page{top:0!important;bottom:0!important;left:0!important;padding:72px 48px 0!important}
#main-panel{flex:1;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:0}ytmusic-av-toggle{margin-bottom:16px}
#main-panel>ytmusic-player{display:block;position:relative;width:min(100%,calc(100vh - 260px));aspect-ratio:1;max-width:560px}#main-panel>ytmusic-player[video-mode]{width:100%;aspect-ratio:16/9;max-width:none}
#song-image img{width:100%}#song-video,#movie_player,.html5-video-container{position:absolute;inset:0}video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
ytmusic-player[video-mode] #song-image{display:none}ytmusic-player:not([video-mode]) #song-video{visibility:hidden}
#try-bar{position:fixed;left:12px;top:62px;z-index:99999;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;border-radius:10px;background:#fff;color:#111;font:12px/1.4 sans-serif;box-shadow:0 4px 18px #0008;opacity:.85}
#try-bar button{border:0;border-radius:6px;padding:4px 8px;background:#e6e6ea;color:#111;font:inherit;cursor:pointer}
body:has(#ytmls-fullscreen,#ytmls-settings-overlay) #try-bar{display:none}
</style>${styles}</head>`
);
html = html.replace(
  '</body>',
  () =>
    `${script(fs.readFileSync(path.join(here, 'try-page-player.js'), 'utf8'))}
${world('background', ['shared/settings-schema.js', 'shared/backup-validation.js', 'shared/backup-download.js', 'background/storage-broker.js'])}
${world('page', [...main.js, ...look.js], forPage)}
</body>`
);
fs.mkdirSync(path.dirname(out), {recursive: true});
fs.writeFileSync(out, html);
console.log(`${out}（${(html.length / 1e6).toFixed(1)} MB、読み ${Object.keys(tokens).length} 行）`);
