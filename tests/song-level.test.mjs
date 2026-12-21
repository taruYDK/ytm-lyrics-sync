import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {featureSource} from './sources.mjs';

const bridge = fs.readFileSync('extension/player-bridge.js', 'utf8');

test('song level: only quiet or un-lowered songs are changed, with a limiter and safe routing', () => {
  assert.match(bridge, /playerConfig\?\.audioConfig\?\.loudnessDb/);
  // The answer must be for this song (right after a change the player can answer for the one before).
  assert.match(bridge, /if \(owner && owner !== videoId\) return null;/);
  // Up to +9 dB, down to -12 dB, and what YouTube Music already lowered is taken off.
  assert.match(bridge, /Math\.min\(2\.818, Math\.max\(\.25, Math\.pow\(10, -levelDb \/ 20\) \/ levelYtFactor\)\)/);
  // Routed only when needed, only for blob: or same-site media, only with a running context.
  assert.match(bridge, /Math\.abs\(20 \* Math\.log10\(want\)\) < \.5 \|\| !media \|\| !levelMediaUsable\(media\) \|\| !levelRoute\(media\)/);
  assert.match(bridge, /src\.startsWith\('blob:'\)/);
  assert.match(bridge, /if \(ctx\.state !== 'running'\) \{/);
  assert.match(bridge, /createDynamicsCompressor\(\)[\s\S]*threshold\.value = -1\.5/);
  // The element's volume is read only when no fade is moving it.
  assert.match(bridge, /if \(!fade && media && !media\.muted && !media\.paused/);
  assert.match(bridge, /message\.type === 'level-config'\) \{\s*levelOn = message\.payload\?\.on !== false;/);
});

test('song level setting is wired through the settings page, backup and the page script', () => {
  const html = fs.readFileSync('extension/popup.html', 'utf8');
  assert.match(html, /id="levelSongsToggle"[^>]*checked/);
  assert.match(html, />曲ごとの音量をそろえる</);
  const popup = fs.readFileSync('extension/popup.js', 'utf8');
  assert.match(popup, /levelSongs: true,/);
  assert.match(popup, /saveSyncSetting\(levelSongsToggle, \{ levelSongs: levelSongsToggle\.checked \}, \{ levelSongs: true \}\)/);
  assert.match(fs.readFileSync('extension/backup.js', 'utf8'), /"levelSongs",/);
  assert.match(fs.readFileSync('extension/backup-validation.js', 'utf8'), /'levelSongs'[,\]]/);
  const space = fs.readFileSync('extension/space-playback.js', 'utf8');
  assert.match(space, /chrome\.storage\.sync\.get\(\{levelSongs: true\}/);
  assert.match(space, /type: 'level-config', payload: \{on: levelOn\}/);
  assert.match(featureSource('lyrics-panel'), /`Song level: /);
});

test('song level goes back to the song\'s own volume when the extension is turned off', () => {
  assert.match(bridge, /else\{clearTimeout\(timer\);timer=null;resetLevel\(\);\}/);
  assert.match(bridge, /function resetLevel\(\) \{[\s\S]*?levelValue = 1;[\s\S]*?setTargetAtTime\(1,/);
});
