import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../extension/styles/style.css', import.meta.url), 'utf8');

test('lyrics: every box filled letter by letter has room for what a letter reaches past it, and takes no more place', () => {
  // The fill is a background cut to the letters: it ends at its box (y, j, t and f were cut off).
  const rule = part => {
    const at = css.indexOf(part);
    assert.ok(at > 0, part);
    return css.slice(css.lastIndexOf('}', at), css.indexOf('}', at));
  };
  const sides = rule('padding-inline: 0.08em;');
  assert.match(sides, /margin-inline: -0\.08em;/);
  assert.match(sides, /:is\(#ytmls-panel, #ytmls-fullscreen\)/);
  for (const box of ['.ytmls-word', '.ytmls-line-text', '.ytmls-reading-plain', '.ytmls-ruby > :is(rb, rt)']) {
    assert.ok(sides.includes(box), box);
  }
  const above = rule('padding-block: 0.12em;');
  assert.match(above, /margin-block: -0\.12em;/);
  // A word with furigana would draw its line lower.
  assert.match(above, /\.ytmls-word:not\(\[data-reading-parts='true'\]\)/);
  assert.doesNotMatch(above, /ruby/);
});

test('fullscreen lyrics: room at both sides for a word or line that grows, and nothing to scroll to sideways', () => {
  const shell = readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  const rule = shell.split('\n#ytmls-fullscreen.ytmls-full-mac > .ytmls-full-list {')[1].split('}')[0];
  // The list cuts off what passes its edge: a long held word (it grows) lost its first strokes.
  assert.match(rule, /--ytmls-full-room: 40px;/);
  assert.match(rule, /padding: 22vh 5% 22vh var\(--ytmls-full-room\);/);
  assert.match(
    rule,
    /margin-inline: calc\(-1 \* var\(--ytmls-full-room\)\) calc\(-5% - var\(--ytmls-full-wider, 3vw\)\);/
  );
  assert.match(rule, /overflow-x: hidden;/);
  // The narrow layout keeps the room (its own padding above and below only).
  const narrow = shell.split('\n  #ytmls-fullscreen.ytmls-full-mac > .ytmls-full-list {')[1].split('}')[0];
  assert.match(narrow, /--ytmls-full-room: 24px;\s*--ytmls-full-wider: 0px;\s*padding-block: 14vh;/);
});
