// 歌詞シンクロ - download marks
// MAIN world. YouTube Music puts a ✓ on the rows of downloaded songs. Back on a page it was on before, the row's
// data is a copy, and the ✓ in it is not known as its own: one more was put on at every return (✓✓✓✓✓✓✓). Here the
// ones already there are taken out before it puts on its own.
(() => {
  'use strict';
  const ROW = 'ytmusic-responsive-list-item-renderer';
  const METHOD = 'onTransferStateChange';
  const isMark = badge => badge?.musicInlineBadgeRenderer?.icon?.iconType === 'CHECK_CIRCLE_FILLED';
  function mend() {
    // The working part of a row; all rows share what it is made from.
    const working = document.querySelector(ROW)?.polymerController;
    const made = working && Object.getPrototypeOf(working);
    const original = made?.[METHOD];
    if (typeof original !== 'function') return false;
    made[METHOD] = function (...args) {
      try {
        const badges = this.data?.badges;
        if (Array.isArray(badges) && badges.some(isMark)) {
          const others = badges.filter(badge => !isMark(badge));
          if (this.transferState === 'TRANSFER_STATE_COMPLETE') badges.splice(0, badges.length, ...others);
          else this.set('data.badges', others);
        }
      } catch (_) {
        // As YouTube Music does it.
      }
      return original.apply(this, args);
    };
    return true;
  }
  // The first ✓ is right; only a return adds more. So there is time until the first page is left.
  const navigation = globalThis.navigation;
  const onLeaving = () => {
    if (mend()) navigation.removeEventListener('currententrychange', onLeaving);
  };
  navigation?.addEventListener?.('currententrychange', onLeaving);
})();
