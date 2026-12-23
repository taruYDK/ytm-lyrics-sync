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
