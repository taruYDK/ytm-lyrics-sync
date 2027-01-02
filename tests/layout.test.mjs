import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
const root = new URL('../extension/', import.meta.url);
test('extension layout contains manifest resources and local page/script dependencies', () => {
  const m = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
  const files = [
    ...Object.values(m.icons),
    m.action.default_popup,
    m.background.service_worker,
    ...m.content_scripts.flatMap(c => [...(c.js || []), ...(c.css || [])]),
    ...m.web_accessible_resources.flatMap(r => r.resources)
  ];
  // Every page and script in the folders (vendor/ is other people's code).
  const sources = fs
    .readdirSync(root, {recursive: true})
    .map(name => name.replaceAll('\\', '/'))
    .filter(name => /\.(html|js)$/.test(name) && !name.startsWith('vendor/'));
  assert.ok(sources.length > 30, 'the folders were read');
  for (const name of sources) {
    const text = fs.readFileSync(new URL(name, root), 'utf8');
    for (const match of text.matchAll(
      /(?:src|href)=["']([^"']+)["']|(?:importScripts|new Worker)\(\s*((?:["'][^"']+["'],?\s*)+)|chrome\.runtime\.getURL\(["']([^"']+)["']/g
    )) {
      // A page's and a worker's own paths start at its folder; getURL's start at the extension's root.
      const near = match[1] ? [match[1]] : match[2] ? [...match[2].matchAll(/["']([^"']+)["']/g)].map(m => m[1]) : [];
      for (const file of near) {
        if (!/^(?:https?:|#|data:)/.test(file) && !file.includes('${')) files.push(new URL(file, new URL(name, root)));
      }
      if (match[3]) files.push(match[3]);
    }
  }
  for (const file of files) assert.ok(fs.existsSync(new URL(file, root)), String(file));
  assert.equal(m.version, JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('docs: every setting on the settings page is explained in docs/SETTINGS.md', () => {
  const html = fs.readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  const plain = text => text.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const listed = plain(fs.readFileSync(new URL('../docs/SETTINGS.md', import.meta.url), 'utf8'));
  const names = [...html.matchAll(/<(label|span|div) class="label"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => plain(m[2]));
  assert.ok(names.length > 25, `found ${names.length} names`);
  // Not a setting: the line that says whether a new version is out.
  for (const name of names) if (name !== '新しいバージョン') assert.ok(listed.includes(`|${name}`), `missing: ${name}`);
});

test('docs: SETTINGS.md has the settings in the order of the settings screen', () => {
  const html = fs.readFileSync(new URL('../extension/popup/popup.html', import.meta.url), 'utf8');
  const text = fs.readFileSync(new URL('../docs/SETTINGS.md', import.meta.url), 'utf8').replace(/\s+/g, '');
  const names = [...html.matchAll(/<label class="label" for="\w+"[^>]*>([\s\S]*?)<\/label>/g)].map(([, name]) =>
    name.replace(/<[^>]*>|\s+/g, '')
  );
  const found = names.map(name => text.indexOf(`|${name}|`));
  assert.ok(found.length > 25 && !found.includes(-1));
  for (let i = 1; i < found.length; i++) assert.ok(found[i] > found[i - 1], `${names[i]} after ${names[i - 1]}`);
});

test('docs: the links between the pages of explanation lead somewhere', () => {
  const root = new URL('../', import.meta.url);
  const pages = ['README.md', 'CLAUDE.md', 'CHANGELOG.md', '.github/CONTRIBUTING.md'].concat(
    fs.readdirSync(new URL('docs/', root)).flatMap(name => (name.endsWith('.md') ? [`docs/${name}`] : []))
  );
  for (const page of pages) {
    // Without the code samples (`…`): RELEASING.md shows the shape of a link there.
    const text = fs.readFileSync(new URL(page, root), 'utf8').replace(/```[\s\S]*?```|`[^`\n]*`/g, '');
    for (const [, link] of text.matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g)) {
      assert.ok(fs.existsSync(new URL(link, new URL(page, root))), `${page}: ${link}`);
    }
  }
});

test('Fullscreen lyrics over the video: only the video of the page shows, and the usual view is untouched', () => {
  const css = fs.readFileSync(new URL('styles/apple-shell.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const end = css.indexOf('.ytmls-full-shade {');
  const part = css.slice(css.indexOf('html.ytmls-am-video-full.ytmls-am-page-open #ytmls-fullscreen {'), end);
  // The shades after them are not drawn without the video either.
  assert.match(css.slice(end), /^\.ytmls-full-shade \{[^}]*display: none;/);
  const rules = [...part.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
  assert.ok(rules.length > 8);
  // Every rule only while the video covers the window: a song with only a cover keeps the usual view
  // (and so does a closed Now Playing page, where the mark stays but no video is behind).
  for (const [selector] of rules)
    assert.match(
      selector,
      /^(@media[^{]*)?\s*html(\.ytmls-am-video-full\.ytmls-am-page-open|\.ytmls-full-over-video )/,
      selector
    );
  // … and that second mark is all three at once.
  const video = fs.readFileSync(new URL('../src/apple-shell/video.js', import.meta.url), 'utf8');
  assert.match(
    video,
    /const all = \['ytmls-am-video-full', 'ytmls-am-page-open', 'ytmls-fullscreen-open'\];[\s\S]{0,120}all\.every\(/
  );
  // The page is hidden only while the view is open (not while it fades away), all but its video.
  const hidden = rules.filter(([, body]) => /visibility: hidden !important/.test(body));
  assert.ok(hidden.length >= 2);
  for (const [selector] of hidden) assert.match(selector, /ytmls-fullscreen-open|ytmls-full-over-video/);
  assert.ok(rules.some(([selector, body]) => /ytmusic-player\[video-mode\]$/.test(selector) && /visible/.test(body)));
  // The page is not skipped as a whole there (style.css does that for the usual view): the video is in it.
  assert.ok(
    rules.some(
      ([selector, body]) =>
        /ytmls-fullscreen-still body > ytmusic-app$/.test(selector) && /content-visibility: visible/.test(body)
    )
  );
});

test('the lyrics reach to the left only within the space between the columns: never under the artwork', () => {
  const css = fs.readFileSync(new URL('../extension/styles/style.css', import.meta.url), 'utf8');
  const [, from, share, most] = css.match(
    /--ytmls-side-extension: clamp\(0px, calc\(\(100vw - (\d+)px\) \* ([\d.]+)\), (\d+)px\);/
  );
  // Measured on YouTube Music: the window's width, the space between the picture's column and the lyrics'.
  for (const [width, space] of [
    [1500, 56],
    [1600, 64],
    [1700, 64],
    [1912, 96],
    [2300, 96]
  ]) {
    const reach = Math.min(Number(most), Math.max(0, (width - from) * share));
    assert.ok(space - reach >= 20, `${width}: ${reach}`);
  }
});
