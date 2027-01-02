// ---------- 歌詞候補：押す前に中身を見る ----------
// With the pointer on a candidate, a card under the list shows three of its lines: the one it would be at
// now and the next two (its first ones before the singing starts, or when it has no times). So lyrics of
// another song, or ones out of time, can be told without switching to them. It lies over the lyrics and
// moves nothing; the pointer goes through it.
const PEEK_LINES = 3;
const PEEK_WAIT_MS = 150; // not for a pointer only passing over the list
let candidatePeekEl = null;
let candidatePeekId = '';
let candidatePeekTimer = 0;

// Which lines to show, and which of them is being sung (-1: none yet, or no times).
function candidatePeekLines(result, now, duration) {
  const lines = (result?.lines || []).filter(line => editableLineText(line).trim());
  let at = -1;
  if (result?.syncLevel && result.syncLevel !== 'none' && Number.isFinite(now)) {
    lines.forEach((line, index) => {
      if (line.time != null && playbackTimeForLyricsTime(line.time, duration) <= now) at = index;
    });
  }
  const from = Math.max(0, Math.min(at, lines.length - PEEK_LINES));
  return {texts: lines.slice(from, from + PEEK_LINES).map(line => editableLineText(line).trim()), current: at - from};
}
function hideCandidatePeek() {
  clearTimeout(candidatePeekTimer);
  candidatePeekTimer = 0;
  candidatePeekId = '';
  if (candidatePeekEl) delete candidatePeekEl.dataset.shown;
}
// The song came to the next line: all go up by one, the one sung fades away over the top.
function rollCandidatePeek(card, sung) {
  if (!playerFeedbackEnabled()) return;
  const timing = {duration: 380, easing: 'cubic-bezier(.3, .8, .3, 1)'};
  const lines = [...card.children];
  lines.forEach((line, i) => {
    const last = i === lines.length - 1;
    line.animate([{transform: 'translateY(100%)', ...(last && {opacity: 0})}, {transform: 'none'}], timing);
  });
  const old = panelPart('p', {className: 'ytmls-peek-sung', textContent: sung});
  card.append(old);
  const gone = () => old.remove();
  old
    .animate([{}, {transform: 'translateY(-60%)', opacity: 0}], {...timing, duration: 260, fill: 'forwards'})
    .finished.then(gone, gone);
}
// Also asked by the tick while it shows: the line moves on with the song.
function drawCandidatePeek() {
  if (!candidatePeekId) return;
  const candidate = STATE.lyricCandidates.find(item => item.id === candidatePeekId);
  const pane = lyricsToolsPaneEl;
  if (!candidate || pane?.hidden || lyricsToolsPaneMode !== 'candidates' || pane.dataset.morphing === 'closing') {
    hideCandidatePeek();
    return;
  }
  const media = getVideoElement();
  const {texts, current} = candidatePeekLines(
    candidate.result,
    getAuthoritativePlaybackTime(media),
    getAuthoritativeDuration(media)
  );
  if (!candidatePeekEl) {
    // No height of its own (liquid-glass.css): the card hangs from it, under the list however tall that is.
    candidatePeekEl = panelPart('div', {className: 'ytmls-candidate-peek'}, panelPart('div', {}));
    candidatePeekEl.setAttribute('aria-hidden', 'true');
  }
  if (candidatePeekEl.previousElementSibling !== pane) pane.after(candidatePeekEl);
  const signature = JSON.stringify([candidatePeekId, texts, current]);
  if (candidatePeekEl.signature !== signature) {
    const [id, before] = JSON.parse(candidatePeekEl.signature || '[]');
    // Not the last line of three made the current one: the lines stay where they are then.
    const onward = id === candidatePeekId && texts.length > 1 && before[1] === texts[0] && before[0] !== texts[0];
    candidatePeekEl.signature = signature;
    candidatePeekEl.firstElementChild.replaceChildren(
      ...texts.map((textContent, index) => {
        const line = panelPart('p', {textContent});
        if (index === current) line.dataset.now = 'true';
        return line;
      })
    );
    if (onward && candidatePeekEl.dataset.shown === 'true')
      rollCandidatePeek(candidatePeekEl.firstElementChild, before[0]);
  }
  // As wide as the list, whichever look of the page set that.
  const card = candidatePeekEl.firstElementChild;
  const list = pane.getBoundingClientRect();
  const from = candidatePeekEl.getBoundingClientRect();
  const room = panelEl.getBoundingClientRect().bottom - from.top;
  const height = card.offsetHeight;
  setPropIfChanged(card.style, 'left', `${list.left - from.left}px`);
  setPropIfChanged(card.style, 'width', `${list.width}px`);
  // A list down to the foot of a small window leaves no room for it.
  if (room > height + 8) setAttrIfChanged(candidatePeekEl, 'data-shown', 'true');
  else delete candidatePeekEl.dataset.shown;
}
function peekCandidate(row) {
  const id = row?.dataset.candidateId || '';
  if (!id) {
    hideCandidatePeek();
    return;
  }
  if (id === candidatePeekId) return;
  const open = candidatePeekEl?.dataset.shown === 'true';
  clearTimeout(candidatePeekTimer);
  candidatePeekId = id;
  if (open) drawCandidatePeek();
  else candidatePeekTimer = setTimeout(drawCandidatePeek, PEEK_WAIT_MS);
}
// On the pane, not on the rows: they are made again whenever a candidate is found.
function watchCandidatePeek(pane) {
  const rowOf = event => event.target.closest?.('.ytmls-candidate-row');
  pane.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') peekCandidate(rowOf(event));
  });
  pane.addEventListener('pointerleave', hideCandidatePeek);
  pane.addEventListener('focusin', event => {
    if (event.target.matches?.(':focus-visible')) peekCandidate(rowOf(event));
  });
  pane.addEventListener('focusout', event => {
    if (!pane.contains(event.relatedTarget) && !pane.matches(':hover')) hideCandidatePeek();
  });
}
