import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');

test('YouTube Music’s pages: no bars under the rows, shadow on the cover itself, the artist’s photo melts away', () => {
  assert.match(
    css,
    /ytmusic-carousel #items[^{]*#chips\) \{ scrollbar-width: thin; scrollbar-color: transparent transparent; \}/
  );
  assert.match(css, /ytmusic-carousel #items[^{]*#chips\):hover \{ scrollbar-color: rgb\(/);
  assert.match(
    css,
    /:is\(ytmusic-thumbnail-renderer, yt-img-shadow, #thumbnail\) \{ overflow: visible; box-shadow: none !important; \}/
  );
  assert.match(css, /ytmusic-fullbleed-thumbnail-renderer \{ mask-image: linear-gradient\(to top, transparent/);
  assert.match(
    css,
    /ytmusic-immersive-header-renderer \.gradient-container:not\(#_\) \{ background: none !important; \}/
  );
});

test('search’s top result: one corner, and no cut-off glow or shadow in its buttons and small covers', () => {
  assert.match(css, /ytmusic-card-shelf-renderer > \.card-container \{ border-radius: inherit !important; \}/);
  assert.match(
    css,
    /\.actions-container \.ytSpecButtonShapeNextFilled, [^{]*\.undercards-container [^{]*\{ box-shadow: none !important; \}/
  );
});
