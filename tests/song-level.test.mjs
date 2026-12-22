import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import {featureSource, SETTINGS} from './sources.mjs';

const bridge = fs.readFileSync('extension/page/player-bridge.js', 'utf8');

test('song level: only quiet or un-lowered songs are changed, with a limiter and safe routing', () => {
  assert.match(bridge, /playerConfig\?\.audioConfig\?\.loudnessDb/);
  // The answer must be for this song (right after a change the player can answer for the one before).
  assert.match(bridge, /if \(owner && owner !== videoId\) return null;/);
  // Up to +9 dB, down to -12 dB, and what YouTube Music already lowered is taken off.
  assert.match(bridge, /Math\.min\(2\.818, Math\.max\(\.25, Math\.pow\(10, -levelDb \/ 20\) \/ levelYtFactor\)\)/);
  // Routed only when needed, only for blob: or same-site media, only with a running context.
  assert.match(
    bridge,
    /Math\.abs\(20 \* Math\.log10\(want\)\) >= 0\.5 && levelMediaUsable\(media\) && levelRoute\(media\)/
  );
  assert.match(bridge, /src\.startsWith\('blob:'\)/);
  assert.match(bridge, /if \(ctx\.state !== 'running'\) \{/);
  assert.match(bridge, /createDynamicsCompressor\(\)[\s\S]*threshold\.value = -1\.5/);
  // The element's volume is read only when no fade is moving it.
  assert.match(bridge, /if \(fade \|\| !media \|\| media\.muted \|\| media\.paused[^)]*\) return;/);
  assert.match(bridge, /'level-config': payload => \{ levelOn = payload\?\.on !== false;/);
});

test('song level setting is wired through the settings page, backup and the page script', () => {
  const html = fs.readFileSync('extension/popup/popup.html', 'utf8');
  assert.match(html, /id="levelSongsToggle"[^>]*checked/);
  assert.match(html, />曲ごとの音量をそろえる</);
  assert.ok(SETTINGS.spec('levelSongs'));
  const space = fs.readFileSync('extension/page/space-playback.js', 'utf8');
  assert.match(space, /watchSetting\('levelSongs',/);
  assert.match(space, /type: 'level-config', payload: \{on: levelOn\}/);
  assert.match(featureSource('lyrics-panel'), /`Song level: /);
});

test("song level goes back to the song's own volume when the extension is turned off", () => {
  assert.match(bridge, /else \{ clearTimeout\(timer\); timer = null; resetLevel\(\); \}/);
  assert.match(
    bridge,
    /function resetLevel\(\) \{[^}]*if \(levelValue !== 1\) setLevel\(1, 0\.1\);\s*\}[\s\S]*?function setLevel\(value, seconds\) \{\s*levelValue = value;[\s\S]*?setTargetAtTime\(value,/
  );
});
