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
