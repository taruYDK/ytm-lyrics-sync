// ダウンロード済みの ✓ が、ページへ戻るたびに増えないこと（YouTube Music 本体の不具合の直し）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../extension/page/download-marks.js', import.meta.url), 'utf8');
const type = badge => badge.musicInlineBadgeRenderer.icon.iconType;
const copy = value => JSON.parse(JSON.stringify(value));

// A row as YouTube Music makes it: its own mark is known only as the very same object.
function page() {
  const OWN = {musicInlineBadgeRenderer: {icon: {iconType: 'CHECK_CIRCLE_FILLED'}}};
  class Row {
    data = {badges: [{musicInlineBadgeRenderer: {icon: {iconType: 'MUSIC_EXPLICIT_BADGE'}}}]};
    transferState = '';
    set(path, badges) {
      assert.equal(path, 'data.badges');
      this.data.badges = badges;
    }
    onTransferStateChange() {
      const badges = this.data.badges || [];
      const at = badges.indexOf(OWN);
      if (this.transferState === 'TRANSFER_STATE_COMPLETE') {
        if (at === -1) badges.unshift(OWN);
      } else if (at > -1) badges.splice(at, 1);
      this.set('data.badges', [...badges]);
    }
    to(state) {
      this.transferState = state;
      this.onTransferStateChange();
    }
  }
  const row = new Row();
  const heard = new Set();
  const navigation = {
    addEventListener: (_, run) => heard.add(run),
    removeEventListener: (_, run) => heard.delete(run)
  };
  let shown = null;
  vm.runInNewContext(code, {document: {querySelector: () => shown}, navigation});
  return {
    row,
    heard,
    leave: () => [...heard].forEach(run => run()),
    show: () => (shown = {polymerController: row})
  };
}

test('a downloaded song keeps one mark however often its page is come back to', () => {
  const {row, heard, leave, show} = page();
  leave(); // no rows on this page yet: asked again at the next one
  assert.equal(heard.size, 1);
  show();
  row.to('TRANSFER_STATE_COMPLETE');
  for (let i = 0; i < 5; i++) {
    leave();
    row.data = copy(row.data);
    row.to('TRANSFER_STATE_COMPLETE');
    assert.deepEqual(row.data.badges.map(type), ['CHECK_CIRCLE_FILLED', 'MUSIC_EXPLICIT_BADGE']);
  }
  assert.equal(heard.size, 0, 'mended once');
  // Taken off the device: the mark goes, also one that is a copy; the others stay.
  row.data = copy(row.data);
  row.to('TRANSFER_STATE_UNKNOWN');
  assert.deepEqual(row.data.badges.map(type), ['MUSIC_EXPLICIT_BADGE']);
});
