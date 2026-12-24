// Screenshots of the extension on a stand-in YouTube Music page (no network needed).
// Usage: node scripts/preview/preview.mjs [outDir] [scene...]
// Scenes: panel, menu, morph, fold, drag, wall, tap, candidates, readings, timing, fullscreen, popup, backup, light
// PREVIEW_EVAL='<js>' runs in the page before the scenes and prints the result.
// PREVIEW_ZOOM=1.25 opens the browser itself at 125% (see below).
// PREVIEW_SEED='<json>' adds entries to chrome.storage.local before the page opens.
import {createRequire} from 'node:module';
let chromium;
try {
  ({chromium} = createRequire(import.meta.url)('playwright'));
} catch (_) {
  console.error(
    'Playwright が見つかりません。NODE_PATH=$(npm root -g) を付けて実行するか、playwright を入れてください。'
  );
  process.exit(1);
}
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {VIDEO_ID, PREVIEW_LRC, COVER, LIGHT_COVER, page} from './stand-in.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const extDir = path.join(root, 'extension');
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'ytmls-preview'));
const wanted = new Set(process.argv.slice(3));
const want = name => !wanted.size || wanted.has(name);
fs.mkdirSync(outDir, {recursive: true});

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ytmls-profile-'));
// PREVIEW_ZOOM=1.25: the browser itself at 125%, as on a Windows screen set so (1600 px wide window).
// PREVIEW_SCALE only enlarges the picture: parts and letters are then rounded to other pixels than on a
// real screen, so a part's place to the pixel can only be judged with PREVIEW_ZOOM.
const ZOOM = Number(process.env.PREVIEW_ZOOM) || 0;
const context = await chromium.launchPersistentContext(userData, {
  headless: true,
  channel: 'chromium',
  ...(ZOOM
    ? {viewport: null}
    : {viewport: {width: 1440, height: 900}, deviceScaleFactor: Number(process.env.PREVIEW_SCALE) || 1}),
  args: [
    `--disable-extensions-except=${extDir}`,
    `--load-extension=${extDir}`,
    ...(ZOOM ? [`--force-device-scale-factor=${ZOOM}`, '--window-size=1600,900'] : [])
  ]
});
let light = false;
// 200 seconds of silence, so the page has a real <video> clock (8 kHz, 8-bit mono WAV).
const WAV = (() => {
  const n = 8000 * 200;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  return b;
})();
await context.route('https://music.youtube.com/**', route =>
  route.request().url().endsWith('/preview.wav')
    ? route.fulfill({contentType: 'audio/wav', body: WAV})
    : route.fulfill({
        contentType: 'text/html',
        body: page(light)
          .replaceAll('${START}', String(Number(process.env.PREVIEW_START) || 19.2))
          .replace(
            ...(process.env.PREVIEW_TAB === 'queue'
              ? [
                  'aria-selected="false"><div class="tab-content">次のコンテンツ',
                  'aria-selected="true"><div class="tab-content">次のコンテンツ'
                ]
              : ['', ''])
          )
          .replace(
            ...(process.env.PREVIEW_TAB === 'queue'
              ? [
                  'aria-selected="true"><div class="tab-content">歌詞',
                  'aria-selected="false"><div class="tab-content">歌詞'
                ]
              : ['', ''])
          )
          .replace(
            ...(process.env.PREVIEW_TAB === 'queue'
              ? ['page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"', 'page-type="MUSIC_PAGE_TYPE_QUEUE"']
              : ['', ''])
          )
      })
);
await context.route('https://i.ytimg.com/**', route =>
  route.fulfill({
    contentType: 'image/svg+xml',
    headers: {'access-control-allow-origin': '*'},
    body: light ? LIGHT_COVER : COVER
  })
);
await context.route(
  url => !/^(https:\/\/(music\.youtube\.com|i\.ytimg\.com)|chrome-extension:|data:|blob:)/.test(url.href),
  route => route.abort()
);

let worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
const extId = new URL(worker.url()).host;
await worker.evaluate(
  async ({id, lrc, seed}) => {
    await chrome.storage.local.set({
      ytmlsLocalLyricsV200: {
        [id]: {rawLrc: lrc, title: '夜明けのうた', artist: 'Preview Artist', updatedAt: Date.now()}
      },
      ...seed
    });
  },
  {id: VIDEO_ID, lrc: PREVIEW_LRC, seed: JSON.parse(process.env.PREVIEW_SEED || '{}')}
);

const shots = [];
async function open() {
  const tab = await context.newPage();
  await tab.goto(`https://music.youtube.com/watch?v=${VIDEO_ID}`);
  // PREVIEW_TAB=queue, or a song without lyrics (PREVIEW_LRC=' '): no lyric line to wait for.
  if (process.env.PREVIEW_TAB === 'queue' || !PREVIEW_LRC.trim()) await tab.waitForTimeout(4000);
  else await tab.waitForSelector('#ytmls-panel .ytmls-line.ytmls-active', {timeout: 20000});
  await tab.waitForTimeout(1500);
  return tab;
}
async function shot(tab, name, clip) {
  const file = path.join(outDir, `${name}.png`);
  await tab.screenshot({path: file, clip});
  shots.push(file);
}

// Opens or closes the lyrics "…" menu, clicking only when it is not already in that state (a
// click on an open menu closes it, so blind toggling left later scenes with the menu shut).
async function menu(tab, open) {
  // A closing menu keeps `open` until its fold has finished: wait for that first.
  await tab
    .waitForFunction(() => !document.querySelector('#ytmls-more')?.dataset.closing, null, {timeout: 3000})
    .catch(() => {});
  if ((await tab.evaluate(() => Boolean(document.querySelector('#ytmls-more')?.open))) !== open) {
    await tab.click('#ytmls-more summary').catch(() => {});
  }
  await tab
    .waitForFunction(
      want =>
        Boolean(document.querySelector('#ytmls-more')?.open) === want &&
        !document.querySelector('#ytmls-more')?.dataset.closing,
      open,
      {timeout: 3000}
    )
    .catch(() => {});
  await tab.waitForTimeout(open ? 500 : 200);
}

const tab = await open();
if (process.env.PREVIEW_SCRIPT) {
  await (
    await import(path.resolve(process.env.PREVIEW_SCRIPT))
  ).run(tab, (...a) => console.log(...a.map(x => (typeof x === 'string' ? x : JSON.stringify(x)))));
}
if (process.env.PREVIEW_EVAL) console.log(JSON.stringify(await tab.evaluate(process.env.PREVIEW_EVAL), null, 1));
if (want('panel')) await shot(tab, 'panel');
if (want('menu')) {
  await menu(tab, true);
  await shot(tab, 'menu');
  await menu(tab, false);
}
if (want('drag')) {
  // Hold Medium, slide to Large, release: the bead follows and the size changes.
  await menu(tab, true);
  const box = async label => await tab.locator('.ytmls-size-presets button', {hasText: label}).boundingBox();
  const mid = await box('中');
  const big = await box('大');
  const y = mid.y + mid.height / 2;
  await tab.mouse.move(mid.x + mid.width / 2, y);
  await tab.mouse.down();
  await tab.waitForTimeout(260);
  for (let i = 1; i <= 6; i++) {
    await tab.mouse.move(mid.x + mid.width / 2 + ((big.x - mid.x) * i) / 10, y);
    await tab.waitForTimeout(16);
  }
  await shot(tab, 'drag-moving', {x: mid.x - 140, y: mid.y - 30, width: 340, height: 90});
  for (let i = 7; i <= 10; i++) {
    await tab.mouse.move(mid.x + mid.width / 2 + ((big.x - mid.x) * i) / 10, y);
    await tab.waitForTimeout(16);
  }
  await tab.waitForTimeout(300);
  await shot(tab, 'drag-holding', {x: mid.x - 140, y: mid.y - 30, width: 340, height: 90});
  await tab.mouse.up();
  await tab.waitForTimeout(700);
  await shot(tab, 'drag-released', {x: mid.x - 140, y: mid.y - 30, width: 340, height: 90});
  console.log(
    'pressed after drag:',
    await tab.evaluate(() => document.querySelector('.ytmls-size-presets button[aria-pressed="true"]')?.textContent)
  );
  await menu(tab, false);
}
if (want('wall')) {
  // Quick slide (no hold) from Medium past the right end: rubber band and squash, then the bounce back.
  await menu(tab, true);
  const mid = await tab.locator('.ytmls-size-presets button', {hasText: '中'}).boundingBox();
  const y = mid.y + mid.height / 2;
  const x0 = mid.x + mid.width / 2;
  const clip = {x: mid.x - 140, y: mid.y - 30, width: 380, height: 90};
  await tab.mouse.move(x0, y);
  await tab.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await tab.mouse.move(x0 + i * 22, y);
    await tab.waitForTimeout(16);
  }
  await tab.waitForTimeout(250);
  await shot(tab, 'wall-pulled', clip);
  await tab.mouse.up();
  for (const t of [60, 140, 600]) {
    await tab.waitForTimeout(t);
    await shot(tab, `wall-release-${t}`, clip);
  }
  console.log(
    'pressed after wall:',
    await tab.evaluate(() => document.querySelector('.ytmls-size-presets button[aria-pressed="true"]')?.textContent)
  );
  await menu(tab, false);
}
if (want('tap')) {
  // A light tap (quick press, no movement) selects a size and slides the bead there.
  await menu(tab, true);
  const small = await tab.locator('.ytmls-size-presets button', {hasText: '小'}).boundingBox();
  await tab.mouse.click(small.x + small.width / 2, small.y + small.height / 2, {delay: 40});
  await tab.waitForTimeout(800);
  console.log(
    'after tap:',
    JSON.stringify(
      await tab.evaluate(() => ({
        pressed: document.querySelector('.ytmls-size-presets button[aria-pressed="true"]')?.textContent,
        bead: document.querySelector('.ytmls-seg-thumb')?.style.transform,
        target: document.querySelector('.ytmls-size-presets button[aria-pressed="true"]')?.offsetLeft
      }))
    )
  );
  await menu(tab, false);
}
if (want('morph')) {
  // Frames of the menu growing out of "その他", the timing popover out of its button, and shrinking back.
  const frames = async (name, clip, open) => {
    // Animations started during the scene run 4x slower so the frames are evenly spaced (names keep real time).
    // Every animation that starts during the scene runs 4x slower, so the frames are evenly spaced
    // (names keep real time). The extension runs in its own world, so watch document.getAnimations().
    await tab.evaluate(() => {
      const seen = new WeakSet(document.getAnimations());
      window.__ytmlsSlow = true;
      window.__t0 = performance.now();
      const loop = () => {
        if (!window.__ytmlsSlow) return;
        for (const a of document.getAnimations()) {
          if (!seen.has(a)) {
            seen.add(a);
            a.playbackRate = 0.25;
          }
        }
        requestAnimationFrame(loop);
      };
      loop();
    });
    await open();
    for (const t of [30, 90, 160, 260, 600]) {
      await tab.waitForFunction(ms => performance.now() - window.__t0 >= ms * 4, t, {polling: 16});
      await shot(tab, `${name}-${t}`, clip);
      if (process.env.PREVIEW_DEBUG) {
        console.log(
          name,
          t,
          await tab.evaluate(() =>
            JSON.stringify({
              pane: document.getElementById('ytmls-tools-pane')?.hidden,
              full: !!document.getElementById('ytmls-fullscreen'),
              anims: document
                .getAnimations()
                .map(a => a.effect?.target?.id || a.effect?.target?.className)
                .slice(0, 4)
            })
          )
        );
      }
    }
    await tab.evaluate(() => {
      window.__ytmlsSlow = false;
      for (const a of document.getAnimations()) if (a.playbackRate !== 1) a.playbackRate = 1;
    });
  };
  const menuClip = {x: 1060, y: 120, width: 330, height: 600};
  await frames('morph-pane-open', {x: 840, y: 120, width: 560, height: 360}, () =>
    tab.evaluate(() =>
      [...document.querySelectorAll('#ytmls-tools .ytmls-tool-button')]
        .find(b => b.textContent.includes('候補'))
        ?.click()
    )
  );
  await tab.waitForTimeout(300);
  await frames('morph-pane-close', {x: 840, y: 120, width: 560, height: 360}, () =>
    tab.evaluate(() =>
      [...document.querySelectorAll('#ytmls-tools-pane button')].find(b => b.textContent.trim() === '閉じる')?.click()
    )
  );
  await tab.waitForTimeout(300);
  await frames('morph-menu-open', menuClip, () => tab.click('#ytmls-more summary'));
  await frames('morph-menu-close', menuClip, () => tab.click('#ytmls-more summary'));
  await tab.waitForTimeout(400);
  await frames('morph-timing-open', {x: 260, y: 260, width: 400, height: 640}, () =>
    tab.evaluate(() => document.querySelector('#ytmls-track-offset-button')?.click())
  );
  await tab.keyboard.press('Escape');
  await tab.waitForTimeout(400);
  await tab.waitForTimeout(300);
  const whole = {x: 0, y: 0, width: 1440, height: 900};
  await menu(tab, true);
  await frames('morph-full-open', whole, () =>
    tab.evaluate(() =>
      [...document.querySelectorAll('#ytmls-practice-controls button')]
        .find(b => b.textContent.includes('全画面'))
        ?.click()
    )
  );
  await tab.waitForTimeout(600);
  await frames('morph-full-close', whole, () =>
    tab.evaluate(() => document.querySelector('.ytmls-full-close')?.click())
  );
}
if (want('candidates')) {
  await tab.evaluate(() =>
    [...document.querySelectorAll('#ytmls-tools .ytmls-tool-button')].find(b => b.textContent.includes('候補'))?.click()
  );
  await tab.waitForTimeout(500);
  await shot(tab, 'candidates');
  await tab.evaluate(() => document.querySelector('#ytmls-tools-pane .ytmls-tools-close')?.click());
}
if (want('readings')) {
  await tab.evaluate(() => document.getElementById('ytmls-reading-edit')?.click());
  await tab.waitForTimeout(500);
  await shot(tab, 'readings');
  await tab.evaluate(() => document.querySelector('#ytmls-tools-pane > .ytmls-pane-x')?.click());
  await tab.waitForTimeout(300);
}
if (want('timing')) {
  await tab.evaluate(() => document.querySelector('#ytmls-track-offset-button')?.click());
  await tab.waitForTimeout(500);
  await shot(tab, 'timing');
  await tab.keyboard.press('Escape');
}
if (want('fullscreen')) {
  await tab.evaluate(() => {
    if (typeof openPracticeFullscreen === 'function') openPracticeFullscreen();
  });
  await tab.evaluate(() => {
    const more = document.querySelector('#ytmls-more');
    if (more) more.open = true;
    [...document.querySelectorAll('#ytmls-practice-controls button')]
      .find(b => b.textContent.includes('全画面'))
      ?.click();
  });
  await tab.waitForTimeout(1200);
  await shot(tab, 'fullscreen');
  await tab.keyboard.press('Escape');
}
await tab.close();
if (want('light')) {
  light = true;
  const t = await open();
  await shot(t, 'light');
  await t.close();
  light = false;
}
for (const scheme of ['light', 'dark']) {
  if (want('popup')) {
    const p = await context.newPage();
    await p.emulateMedia({colorScheme: scheme});
    await p.setViewportSize({width: 640, height: 600});
    await p.goto(`chrome-extension://${extId}/popup/popup.html`);
    await p.waitForTimeout(800);
    await shot(p, `popup-${scheme}`);
    await p.close();
  }
  if (want('fold') && scheme === 'dark') {
    // A disclosure in the settings popup opening and closing (4x slower; names keep real time).
    const p = await context.newPage();
    await p.emulateMedia({colorScheme: scheme});
    await p.setViewportSize({width: 640, height: 600});
    await p.goto(`chrome-extension://${extId}/popup/popup.html`);
    await p.waitForTimeout(800);
    for (const phase of ['open', 'close']) {
      await p.evaluate(() => {
        const seen = new WeakSet(document.getAnimations());
        window.__slow = true;
        window.__t0 = performance.now();
        const loop = () => {
          if (!window.__slow) return;
          for (const a of document.getAnimations()) {
            if (!seen.has(a)) {
              seen.add(a);
              a.playbackRate = 0.25;
            }
          }
          requestAnimationFrame(loop);
        };
        loop();
        document.querySelector('.help-details > summary').click();
      });
      for (const t of [40, 120, 220, 600]) {
        await p.waitForFunction(ms => performance.now() - window.__t0 >= ms * 4, t, {polling: 16});
        await shot(p, `fold-${phase}-${t}`, {x: 158, y: 290, width: 482, height: 200});
      }
      await p.evaluate(() => {
        window.__slow = false;
      });
    }
    await p.close();
  }
  if (want('backup')) {
    const p = await context.newPage();
    await p.emulateMedia({colorScheme: scheme});
    await p.goto(`chrome-extension://${extId}/backup/backup.html`);
    await p.waitForTimeout(800);
    await shot(p, `backup-${scheme}`);
    await p.close();
  }
}
await context.close();
fs.rmSync(userData, {recursive: true, force: true});
console.log(shots.join('\n'));
