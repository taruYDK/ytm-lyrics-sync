import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test("YouTube Music's one rule that made every change style the whole page is kept to its dialogs", () => {
  const heavy =
    ':has(> [role="dialog"]:not([aria-hidden="true"]) .ytwChannelBlocksViewModelHost) [dialog]:not(:has(.ytwChannelBlocksViewModelHost))';
  const others = [':has(> .yt-icon-shape)', '.a:has(.b) [dialog]', undefined, '[dialog]'];
  const sheet = () => ({cssRules: [heavy, ...others].map(selectorText => ({selectorText}))});
  const early = sheet();
  const late = sheet();
  const heard = {};
  const document = {styleSheets: [early], addEventListener: (type, run, capture) => (heard[type] = {run, capture})};
  vm.runInNewContext(read('extension/page/light-styles.js'), {document});
  assert.equal(heard.load.capture, true);
  heard.load.run({target: {tagName: 'LINK', sheet: late}});
  for (const {cssRules} of [early, late]) {
    assert.deepEqual(
      cssRules.map(rule => rule.selectorText),
      [`ytmusic-popup-container${heavy}`, ...others]
    );
  }
  // Neither another site's stylesheet nor a picture stops it.
  heard.load.run({
    target: {
      tagName: 'LINK',
      sheet: {
        get cssRules() {
          throw new Error('SecurityError');
        }
      }
    }
  });
  heard.load.run({target: {tagName: 'IMG'}});
  const main = JSON.parse(read('extension/manifest.json')).content_scripts.find(part => part.world === 'MAIN');
  assert.equal(main.run_at, 'document_start');
  assert.ok(main.js.includes('page/light-styles.js'));
});
