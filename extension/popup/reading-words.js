// 覚えたふりがな: the words whose reading is used in every song (ふりがなを編集 → すべての曲), as a list to add
// to, correct and delete from. They are kept with the readings of the songs, under a name no song has.
(() => {
  'use strict';
  const KEY = 'ytmlsManualReadingsV256';
  const ID = YTMLSSettings.SHARED_READINGS_ID;
  const row = document.getElementById('readingWords');
  const pane = row && ytmlsSettingsView({id: 'readingWordsView', title: '覚えたふりがな', back: '歌詞の見た目'});
  if (!pane) return;
  const count = document.getElementById('readingWordsCount');
  const part = (tag, className, props) => Object.assign(document.createElement(tag), {className, ...props});
  const field = (name, placeholder, maxLength) => {
    const input = part('input', 'word-field', {type: 'text', placeholder, maxLength, autocomplete: 'off'});
    input.setAttribute('aria-label', name);
    input.spellcheck = false;
    return input;
  };

  const body = part('div', 'words-body');
  const form = part('form', 'settings-group words-add');
  const newWord = field('言葉', '言葉（例：宇宙）', 100);
  const newReading = field('読み', '読み（例：そら）', 200);
  const add = part('button', 'update-check-button words-button', {type: 'submit', textContent: '足す'});
  form.append(newWord, newReading, add);
  const said = part('div', 'words-said');
  const status = part('p', 'hint');
  status.setAttribute('role', 'status');
  const undo = part('button', 'update-check-button words-button', {
    type: 'button',
    textContent: '元に戻す',
    hidden: true
  });
  said.append(status, undo);
  const list = part('div', 'settings-group words-list');
  const note = part('p', 'hint words-note');
  body.append(form, said, list, note);
  pane.view.append(body);

  let entries = []; // as stored: the newest last
  let saving = Promise.resolve();
  let waiting = 0; // saves under way
  const say = (message, before = null) => {
    status.textContent = message;
    undo.hidden = !before;
    undo.onclick = () => save(() => before, '元に戻しました').then(done => done && render());
  };
  const stored = map => map?.[ID]?.entries || [];
  const load = () =>
    chrome.storage.local
      .get(KEY)
      .then(data => {
        entries = stored(data[KEY]);
        render();
      })
      .catch(() => say('読み込めませんでした。設定を開き直してください。'));

  // One after another, each on top of what the one before left (a × pressed while a reading is being typed
  // saves the reading and deletes the word): change makes the new list from the one there is by then.
  function save(change, message, canUndo = false) {
    waiting++;
    const run = async () => {
      const before = entries;
      const next = change(before);
      try {
        const answer = await chrome.runtime.sendMessage({
          type: 'YTMLS_USER_DATA',
          action: 'entry',
          key: KEY,
          videoId: ID,
          expectedEntries: entries,
          entry: next.length
            ? {
                entries: next,
                title: 'すべての曲のふりがな',
                artist: next.map(entry => entry.text).join('・'),
                updatedAt: Date.now()
              }
            : null
        });
        if (!answer?.ok) throw new Error(answer?.error);
        entries = next;
        say(message, canUndo ? before : null);
        return true;
      } catch (_) {
        // Changed on another screen meanwhile, or not saved: the list shows what is stored.
        await load();
        say('保存できませんでした。もう一度お試しください。');
        return false;
      } finally {
        waiting--;
        showCount();
      }
    };
    saving = saving.then(run, run);
    return saving;
  }

  const hiragana = text => text.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  // '' when the two go together, else what to change.
  function wrong(word, reading) {
    if (!word) return '言葉を入れてください。';
    if (!/[\p{Script=Han}々〆ヶA-Za-z]/u.test(word)) return '漢字か英語の入った言葉を入れてください。';
    if (!reading) return '読みを入れてください。';
    // 行く＝ゆく, not ゆ.
    const own = word.match(/[ぁ-ゖァ-ヶー]+$/)?.[0];
    if (own && !hiragana(reading).endsWith(hiragana(own))) return `読みは「${own}」まで入れてください。`;
    return '';
  }
  const tidy = input => input.value.replace(/\s+/g, ' ').trim();
  const same = (entry, word) => entry.text.toLowerCase() === word.toLowerCase();

  function showCount() {
    count.textContent = entries.length ? `${entries.length}語` : 'なし';
    list.hidden = !entries.length;
    note.textContent = entries.length
      ? '歌詞に出る形で覚えます（「行く」と「行った」は別の言葉です）。'
      : 'まだありません。よく出る名前などを、先に入れておけます。';
  }
  function wordRow(entry) {
    const line = part('div', 'word-row');
    const reading = field(`「${entry.text}」の読み`, '', 200);
    reading.value = entry.reading;
    let now = entry;
    reading.addEventListener('change', async () => {
      const next = {...now, reading: tidy(reading)};
      const problem = wrong(now.text, next.reading);
      if (problem || next.reading === now.reading) {
        reading.value = now.reading;
        if (problem) say(problem);
        return;
      }
      const was = now;
      now = next;
      await save(all => all.map(other => (same(other, was.text) ? next : other)), '保存しました');
    });
    const remove = part('button', 'word-remove', {type: 'button'});
    remove.setAttribute('aria-label', `「${entry.text}」を消す`);
    remove.innerHTML =
      '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    remove.addEventListener('click', async () => {
      const others = all => all.filter(other => !same(other, entry.text));
      if (!(await save(others, `「${entry.text}」を消しました`, true))) return;
      const beside = line.nextElementSibling || line.previousElementSibling;
      line.remove();
      (beside?.querySelector('.word-remove') || newWord).focus({preventScroll: true});
    });
    line.append(part('span', 'word-text', {textContent: entry.text}), reading, remove);
    return line;
  }
  function render() {
    list.replaceChildren(...entries.map(wordRow).reverse());
    showCount();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const word = tidy(newWord);
    const reading = tidy(newReading);
    const problem = wrong(word, reading) || (entries.length >= 2000 ? 'これ以上は覚えられません。' : '');
    if (problem) {
      say(problem);
      (word && /漢字|言葉/.test(problem) === false ? newReading : newWord).focus();
      return;
    }
    const known = entries.some(entry => same(entry, word));
    const entry = {text: word, start: 0, end: word.length, reading};
    const next = all => [...all.filter(other => !same(other, word)), entry];
    if (!(await save(next, known ? `「${word}」の読みを直しました` : `「${word}」を覚えました`))) return;
    newWord.value = newReading.value = '';
    render();
    newWord.focus();
  });
  // From the word on to its reading with Enter (not the Enter that ends typing in Japanese).
  newWord.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || newReading.value) return;
    event.preventDefault();
    newReading.focus();
  });
  row.addEventListener('click', () => {
    say('');
    render();
    body.scrollTop = 0;
    pane.open(row);
  });
  // Saved in the lyrics' own editor, restored or deleted meanwhile.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY] || waiting) return;
    const next = stored(changes[KEY].newValue);
    if (JSON.stringify(next) === JSON.stringify(entries)) return;
    entries = next;
    undo.hidden = true;
    render();
  });
  load();
})();
