import test from 'node:test';
import assert from './assert.mjs';
import {
  applySharedReadings,
  japaneseReadingRanges,
  sharedReadingsIn,
  wordsOfNewReading
} from '../src/core/readings.mjs';

// 'ことば/ヨミ ことば/ヨミ' as the dictionary gives it.
const sentence = words => {
  const tokens = words.split(' ').map(word => {
    const [surface_form, reading] = word.split('/');
    return {surface_form, reading: reading || surface_form};
  });
  const text = tokens.map(token => token.surface_form).join('');
  return {text, tokens, automatic: japaneseReadingRanges(text, tokens)};
};
const entry = (text, reading) => ({text, start: 0, end: text.length, reading});
const changed = (words, reading) => {
  const {text, tokens, automatic} = sentence(words);
  return wordsOfNewReading(text, reading, automatic, tokens)?.map(word => `${word.text}=${word.reading}`) ?? null;
};
const read = (words, entries) => {
  const {text, tokens, automatic} = sentence(words);
  return applySharedReadings(text, automatic, entries, tokens).map(r => text.slice(r.start, r.end) + '=' + r.reading);
};

test('ふりがなをすべての曲に: only the words whose reading changed are taken from the line', () => {
  assert.deepEqual(changed('宇宙/ウチュウ 旅行/リョコウ へ', 'そらりょこうへ'), ['宇宙=そら']);
  assert.deepEqual(changed('君/キミ と 行く/イク 道/ミチ', 'きみとゆくみち'), ['行く=ゆく'], 'with its own kana');
  assert.deepEqual(changed('取り替える/トリカエル 夜/ヨル', 'とりかえるよ'), ['夜=よ']);
  assert.deepEqual(changed('翔/ショウ が 来る/クル', 'しょうがくる'), [], 'nothing changed');
  assert.equal(changed('今日/キョウ は 晴れ/ハレ', 'きょうわはれ'), null, 'the line’s own kana changed: no words');
});

test('ふりがなをすべての曲に: a word is used where it stands by itself, in any song', () => {
  assert.deepEqual(read('遠い/トオイ 宇宙/ウチュウ', [entry('宇宙', 'そら')]), ['遠=とお', '宇宙=そら']);
  assert.deepEqual(read('君/キミ 行く/イク', [entry('行く', 'ゆく')]), ['君=きみ', '行=ゆ']);
  assert.deepEqual(read('行動/コウドウ', [entry('行', 'くだり')]), ['行動=こうどう']);
  assert.deepEqual(read('翔ぶ/トブ', [entry('翔', 'しょう')]), ['翔=と']);
  assert.deepEqual(
    read('愛/アイ 華/ハナ が', [entry('愛華', 'まなか')]),
    ['愛華=まなか'],
    'a name the dictionary splits'
  );
  assert.deepEqual(
    read('宇宙船/ウチュウセン', [entry('宇宙', 'そら'), entry('宇宙船', 'ふね')]),
    ['宇宙船=ふね'],
    'the longer word first'
  );
  assert.deepEqual(
    applySharedReadings('Love lovely LOVE', [], [entry('love', 'ラヴ')], null).map(r => r.start),
    [0, 12]
  );
  assert.deepEqual(applySharedReadings('Love', [], [entry('love', 'ラヴ')], null, false), [], 'カタカナ読み off');
  assert.deepEqual(applySharedReadings('宇宙', [], [entry('宇宙', 'そら')], null), [], 'ふりがな off');
});

test('ふりがなをすべての曲に: the editor finds the words a line takes from every song', () => {
  const {text, tokens} = sentence('遠い/トオイ 宇宙/ウチュウ');
  const all = [entry('宇宙', 'そら'), entry('夜', 'よ')];
  assert.deepEqual(sharedReadingsIn(text, all, tokens), [all[0]]);
});
