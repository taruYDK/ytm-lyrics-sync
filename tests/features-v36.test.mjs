import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('settings page has one switch for the light mode (動きと効果を減らす)', () => {
  const html = read('extension/popup.html');
  assert.match(html, /id="reduceEffectsToggle"/);
  assert.match(html, /<script src="reduce-effects-popup\.js"><\/script>/);
  const js = read('extension/reduce-effects-popup.js');
  assert.match(js, /const key = 'musicGlassLightweight'/);
  // The background picture switch no longer turns the light mode off behind the user's back.
  assert.doesNotMatch(read('extension/music-glass-quick.js'), /musicGlassLightweight/);
  assert.doesNotMatch(read('extension/music-glass-popup-details.js'), /musicGlassLightweight/);
});
