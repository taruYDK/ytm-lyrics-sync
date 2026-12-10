// The extension's round and pill buttons move on springs, the way iOS controls do: one action each,
// press in and settle back.
//   Hover: the button swells a little and wobbles. Width and height have their own springs
//   (ω 17 / ζ .42 across, ω 12 / ζ .34 down), so the two settle out of step and the button moves
//   like a drop of liquid, not like rubber.
//   Press: in quickly. Let go: back on the hover springs (still under the pointer) or the press
//   spring (ω 16, ζ .6) when the pointer has left.
// Only the `scale` property is animated (Web Animations), so each button's own CSS transitions
// (colours, fades, its transform) stay as they are. Wide buttons move less: the swell and the
// press are a few pixels at most, not a share of their width.
(() => {
  'use strict';
  if (globalThis.__ytmlsButtonSprings) return;
  globalThis.__ytmlsButtonSprings = true;
  const SELECTOR = [
    // Mac-style toolbar: transport, volume, account, star, menu; album 再生 / シャッフル.
    'html.ytmls-am .ytmls-am-btn', 'html.ytmls-am .ytmls-am-pill',
    // Above the lyrics: 歌詞候補 and the others, the round "…", the help buttons.
    '#ytmls-tools > .ytmls-tool-button', '#ytmls-more > summary.ytmls-tool-button', '#ytmls-helpful > button.ytmls-tool-button',
    // YouTube Music's player bar (narrow window): resync and timing.
    'ytmusic-player-bar #ytmls-resync-button', 'ytmusic-player-bar #ytmls-track-offset-button',
    // Tool panes and the timing pane: round ×, pins, their buttons.
    '#ytmls-tools-pane > .ytmls-pane-x', '.ytmls-track-offset-close', '.ytmls-candidate-pin',
    ':is(#ytmls-tools-pane, #ytmls-track-offset-popover) :is(.ytmls-tools-secondary, .ytmls-tools-close, .ytmls-tool-button:not(summary), .ytmls-track-offset-quick button, .ytmls-track-offset-add, .ytmls-track-offset-reset-all, .ytmls-track-offset-delete)',
    // Fullscreen lyrics.
    '#ytmls-fullscreen :is(.ytmls-full-transport button, .ytmls-full-size button, .ytmls-full-close, .ytmls-full-return)',
    // アップデートあり's ×, the settings sheet's ×.
    '#ytmls-update-notice .ytmls-update-close', '#ytmls-settings-overlay .ytmls-settings-close',
  ].join(', ');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Position of a spring released from 0 towards 1 after t seconds.
  const springAt = (w, z, t) => {
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t));
  };
  // Seconds until it stays within .4% of the end.
  const settle = (w, z) => Math.min(1.6, -Math.log(.004) / (z * w));
  const PRESS = [16, .6], ACROSS = [17, .42], DOWN = [12, .34];
  const running = new WeakMap();

  function currentScale(el) {
    const value = getComputedStyle(el).scale;
    if (!value || value === 'none') return [1, 1];
    const [x, y = x] = value.split(/\s+/).map(Number);
    return [Number.isFinite(x) ? x : 1, Number.isFinite(y) ? y : 1];
  }
  function amounts(el) {
    const width = el.offsetWidth || 34;
    return {hover: 1 + Math.min(.06, 4 / width), press: 1 - Math.min(.14, 7 / width)};
  }
  function play(el, frames, duration, rest) {
    running.get(el)?.cancel();
    const animation = el.animate(frames, {duration, fill: 'forwards', easing: 'linear'});
    running.set(el, animation);
    // Back at rest: nothing kept on the button.
    if (rest) animation.onfinish = () => { if (running.get(el) === animation) { animation.cancel(); running.delete(el); } };
  }
  // From where the button is now to `to`, each axis on its own spring.
  function springTo(el, to, springX, springY = springX) {
    const [fx, fy] = currentScale(el);
    if (Math.abs(fx - to) < .001 && Math.abs(fy - to) < .001 && to === 1) { running.get(el)?.cancel(); running.delete(el); return; }
    const seconds = Math.max(settle(...springX), settle(...springY));
    const steps = Math.max(2, Math.round(seconds * 60));
    const frames = [];
    for (let i = 0; i <= steps; i++) {
      const t = seconds * i / steps;
      const x = i === steps ? to : fx + (to - fx) * springAt(springX[0], springX[1], t);
      const y = i === steps ? to : fy + (to - fy) * springAt(springY[0], springY[1], t);
      frames.push({scale: `${x.toFixed(4)} ${y.toFixed(4)}`});
    }
    play(el, frames, seconds * 1000, to === 1);
  }
  function pressIn(el) {
    const [fx, fy] = currentScale(el), to = amounts(el).press;
    play(el, [{scale: `${fx} ${fy}`}, {scale: `${to} ${to}`}], 90, false);
  }

  // Every button here is a <button> or a <summary>: anything else (list rows, lyrics, the page)
  // is passed over before the long selector is tried, as the pointer crosses a long playlist.
  const button = event => {
    const near = event.target?.nodeType === 1 ? event.target.closest('button, summary') : null;
    return near?.matches(SELECTOR) ? near : null;
  };
  const usable = el => !el.disabled && el.getAttribute('aria-disabled') !== 'true';
  // No springs with the system's reduced motion or the extension's own motion switch (見た目と動き).
  const still = () => reduced.matches || document.documentElement.classList.contains('ytmls-extra-motion-disabled');
  // Straight back to rest, nothing kept on the button.
  const rest = el => { running.get(el)?.cancel(); running.delete(el); };
  let pressed = null, pressedBy = '';
  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse' || still()) return;
    const el = button(event);
    if (!el || !usable(el) || el.contains(event.relatedTarget) || el === pressed) return;
    springTo(el, amounts(el).hover, ACROSS, DOWN);
  }, true);
  // Leaving always settles, also a button that turned disabled while under the pointer, or after
  // motion was switched off.
  document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse') return;
    const el = button(event);
    if (!el || el.contains(event.relatedTarget) || el === pressed) return;
    if (still()) rest(el); else springTo(el, 1, PRESS);
  }, true);
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || still()) return;
    const el = button(event);
    if (!el || !usable(el)) return;
    pressed = el; pressedBy = event.pointerType; pressIn(el);
  }, true);
  const release = () => {
    const el = pressed;
    if (!el) return;
    pressed = null;
    if (!el.isConnected) return;
    if (still()) { rest(el); return; }
    // Swells again only under a mouse: a finger or pen leaves no hover (and no pointerout to undo
    // it), and a button that the press made disabled is not hovered for.
    if (pressedBy === 'mouse' && usable(el) && el.matches(':hover')) springTo(el, amounts(el).hover, ACROSS, DOWN);
    else springTo(el, 1, PRESS);
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  addEventListener('blur', release);
  // Keyboard focus swells the button the way hovering does (the pills grew on :focus-visible
  // before the springs).
  document.addEventListener('focusin', event => {
    if (still()) return;
    const el = button(event);
    if (el && usable(el) && el !== pressed && el.matches(':focus-visible')) springTo(el, amounts(el).hover, ACROSS, DOWN);
  }, true);
  document.addEventListener('focusout', event => {
    const el = button(event);
    if (!el || el === pressed || el.matches(':hover')) return;
    if (still()) rest(el); else springTo(el, 1, PRESS);
  }, true);
})();
