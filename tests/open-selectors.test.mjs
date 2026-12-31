import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {openStyles, openSelector, specificity, split} = createRequire(import.meta.url)('../scripts/open-selectors.cjs');
const styles = new URL('../extension/styles/', import.meta.url);

test('a list in a selector is written out, with the strength it had', () => {
  assert.deepEqual(openSelector('html.a :is(.b, .c)'), ['html.a .b', 'html.a .c']);
  assert.deepEqual(openSelector('.a :is(#b, .c, i)::after'), [
    '.a #b::after',
    '.a :where(.c):not(#_)::after',
    '.a :where(i):not(#_)::after'
  ]);
  assert.deepEqual(openSelector(':is(a, .b)'), [':where(a):not(._)', '.b']);
  // A tag cannot follow a class, and a path keeps its own meaning (.b may be above .a).
  assert.deepEqual(openSelector('.a:is(i, b):hover'), ['.a:where(i):not(_):hover', '.a:where(b):not(_):hover']);
  assert.deepEqual(openSelector('.a :is(.b i, .c u)'), [
    '.a :where(.b i):not(._):not(_)',
    '.a :where(.c u):not(._):not(_)'
  ]);
  assert.deepEqual(openSelector(':where(.a, .b)'), [':where(.a)', ':where(.b)']);
  // Lists inside :not() and :has(), and commas in strings, stay.
  for (const same of ['.a:not(:is(.b, .c) *)', '.a:has(:is(b, i))', '[title=":is(a, b)"]'])
    assert.deepEqual(openSelector(same), [same]);
  assert.equal(
    openStyles('/* :is(a, b) { */ @media (width > 1px) { .x:is(.y, .z) { color: red; } }'),
    '/* :is(a, b) { */ @media (width > 1px) { .x.y,\n.x.z { color: red; } }'
  );
});

test('every selector of the extension keeps its strength in the package', () => {
  let opened = 0;
  for (const name of fs.readdirSync(styles)) {
    const css = fs.readFileSync(new URL(name, styles), 'utf8');
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, list] of plain.matchAll(/([^{};]+)\{/g)) {
      if (list.trim().startsWith('@')) continue;
      for (const selector of split(list, ',')) {
        const result = openSelector(selector);
        if (result.length > 1) opened++;
        for (const one of result) assert.deepEqual(specificity(one), specificity(selector), selector);
      }
    }
    // Only selectors change: what is in the braces stays, and so does their number.
    const bodies = text => text.replace(/\/\*[\s\S]*?\*\//g, '').match(/\{[^{}]*\}/g);
    assert.deepEqual(bodies(openStyles(css)), bodies(css), name);
  }
  assert.ok(opened > 200);
  assert.match(fs.readFileSync(new URL('../scripts/package.cjs', import.meta.url), 'utf8'), /openStyles\(/);
});

test('no ::before or other pseudo-element stands in a list: it would fit nothing there', () => {
  for (const file of ['popup/popup.css', ...fs.readdirSync(styles).map(name => 'styles/' + name)]) {
    const css = fs.readFileSync(new URL('../' + file, styles), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const found of css.matchAll(/:(?:is|where)\(/g)) {
      let end = found.index + found[0].length;
      for (let depth = 1; depth; end++) depth += css[end] === '(' ? 1 : css[end] === ')' ? -1 : 0;
      assert.doesNotMatch(css.slice(found.index, end), /::|:before|:after/, file);
    }
  }
});
