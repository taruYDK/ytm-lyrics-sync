import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const context = vm.createContext({STATE: {}});
vm.runInContext(read('src/content/language-filter.js'), context);
const note = (...lines) => context.isNoWordsNote({lines: lines.map(text => ({text}))});

test('a song without words: the line that says so is no lyrics', () => {
  for (const text of [
    '此歌曲为没有填词的纯音乐，请您欣赏',
    '纯音乐，请欣赏',
    '純音樂，請欣賞',
    '[Instrumental Only]',
    'Instrumental',
    '♪ Instrumental ♪',
    '（インスト）',
    'This song is instrumental.'
  ]) {
    assert.equal(note(text), true, text);
  }
  assert.equal(
    note('Epilogue - YOASOBI', '作曲 : Ayase', '编曲：Ayase', '纯音乐，请欣赏'),
    true,
    'with title and credits'
  );
  assert.equal(context.isNoWordsNote({lines: [{words: [{text: '[Instru'}, {text: 'mental]'}]}]}), true);
});

test('real lyrics stay, also with an instrumental part or few lines', () => {
  assert.equal(note('夜明け前の街を歩いてく', '[Instrumental]', 'まだ誰も知らない歌を', '胸の奥で'), false);
  assert.equal(note('ラララ'), false);
  assert.equal(note('纯音乐般的你', '我爱你'), false);
  assert.equal(note('Instrumental love is all I need'), false);
  assert.equal(note(), false);
  assert.equal(context.isNoWordsNote(null), false);
});

test('every provider goes through it, and lyrics kept by an earlier version too', () => {
  const search = read('src/content/track-search.js');
  assert.match(search, /const result = await provider\.run\(\);\s*return isNoWordsNote\(result\) \? null : result;/);
  assert.match(
    search,
    /function cachedLyricsToShow\(cachedResult, info\) \{\s*if \(isNoWordsNote\(cachedResult\)\) return null;/
  );
});
