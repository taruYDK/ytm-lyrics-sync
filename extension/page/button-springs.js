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
    'html.ytmls-am .ytmls-am-btn',
    'html.ytmls-am .ytmls-am-pill',
    // Above the lyrics: 歌詞候補 and the others, the round "…", the help buttons.
    '#ytmls-tools > .ytmls-tool-button',
    '#ytmls-more > summary.ytmls-tool-button',
    '#ytmls-helpful > button.ytmls-tool-button',
    // YouTube Music's player bar (narrow window): resync and timing.
    'ytmusic-player-bar #ytmls-resync-button',
    'ytmusic-player-bar #ytmls-track-offset-button',
    // Tool panes and the timing pane: round ×, pins, their buttons.
    '#ytmls-tools-pane > .ytmls-pane-x',
    '.ytmls-track-offset-close',
    '.ytmls-candidate-pin',
    // .ytmls-tools-primary: 保存 / 検索 in 歌詞を編集・歌詞を追加・歌詞を検索 (ふりがなを編集's 保存 is a .ytmls-tool-button).
    ':is(#ytmls-tools-pane, #ytmls-track-offset-popover) :is(.ytmls-tools-primary, .ytmls-tools-secondary, .ytmls-tools-close, .ytmls-tool-button:not(summary), .ytmls-stepper > button, .ytmls-track-offset-add, .ytmls-track-offset-reset-all, .ytmls-track-offset-delete)',
    // Fullscreen lyrics.
    '#ytmls-fullscreen :is(.ytmls-full-transport button, .ytmls-full-close, .ytmls-full-return)',
    // アップデートあり's ×, the settings sheet's ×.
    '#ytmls-update-notice .ytmls-update-close',
    '#ytmls-settings-overlay .ytmls-settings-close'
  ].join(', ');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Position of a spring released from 0 towards 1 after t seconds.
  const springAt = (w, z, t) => {
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  };
  // Seconds until it stays within .4% of the end.
  const settle = (w, z) => Math.min(1.6, -Math.log(0.004) / (z * w));
  const PRESS = [16, 0.6];
  const ACROSS = [17, 0.42];
  const DOWN = [12, 0.34];
  const running = new WeakMap();

  function currentScale(el) {
    const value = getComputedStyle(el).scale;
    if (!value || value === 'none') return [1, 1];
    const [x, y = x] = value.split(/\s+/).map(Number);
    return [Number.isFinite(x) ? x : 1, Number.isFinite(y) ? y : 1];
  }
  function amounts(el) {
    const width = el.offsetWidth || 34;
    return {hover: 1 + Math.min(0.06, 4 / width), press: 1 - Math.min(0.14, 7 / width)};
  }
  function play(el, frames, duration, rest) {
    running.get(el)?.cancel();
    const animation = el.animate(frames, {duration, fill: 'forwards', easing: 'linear'});
    running.set(el, animation);
    // Back at rest: nothing kept on the button.
    if (rest) {
      animation.onfinish = () => {
        if (running.get(el) === animation) {
          animation.cancel();
          running.delete(el);
        }
      };
    }
  }
  // From where the button is now to `to`, each axis on its own spring.
  function springTo(el, to, springX, springY = springX) {
    const [fx, fy] = currentScale(el);
    if (Math.abs(fx - to) < 0.001 && Math.abs(fy - to) < 0.001 && to === 1) {
      running.get(el)?.cancel();
      running.delete(el);
      return;
    }
    const seconds = Math.max(settle(...springX), settle(...springY));
    const steps = Math.max(2, Math.round(seconds * 60));
    const frames = [];
    for (let i = 0; i <= steps; i++) {
      const t = (seconds * i) / steps;
      const x = i === steps ? to : fx + (to - fx) * springAt(springX[0], springX[1], t);
      const y = i === steps ? to : fy + (to - fy) * springAt(springY[0], springY[1], t);
      frames.push({scale: `${x.toFixed(4)} ${y.toFixed(4)}`});
    }
    play(el, frames, seconds * 1000, to === 1);
  }
  function pressIn(el) {
    const [fx, fy] = currentScale(el);
    const to = amounts(el).press;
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
  const rest = el => {
    running.get(el)?.cancel();
    running.delete(el);
  };
  // One entry per pointer (a second finger presses another button while the first is still down).
  const pressed = new Map();
  const isPressed = el => [...pressed.values()].some(p => p.el === el);
  // Swollen while under the mouse or keyboard-focused; at rest otherwise.
  const settleBack = el => {
    if (still()) {
      rest(el);
      return;
    }
    if (usable(el) && (el.matches(':hover') || el.matches(':focus-visible'))) {
      springTo(el, amounts(el).hover, ACROSS, DOWN);
    } else {
      springTo(el, 1, PRESS);
    }
  };
  // A button its own click hides (a pane's ×, a menu item) gets no pointerout to undo the swell:
  // once the click has run, a hidden one goes straight back to rest.
  const restIfHidden = el =>
    requestAnimationFrame(() => {
      if (!el.isConnected || !el.getClientRects().length) rest(el);
    });
  // Button groups (the top bar's shuffle … repeat capsule): one body of glass, so pointing at any of
  // its buttons swells the whole capsule a little, on the same two springs, and leaving it lets it
  // settle. Only a few pixels (a capsule is wide). Not where the capsule is not to be seen (the playing
  // page's own forms): there every button seemed to move with the one pointed at.
  const GROUPS = 'html.ytmls-am .ytmls-am-controls';
  const UNSEEN = 'html[data-ytmls-look].ytmls-am-page-open *';
  const group = event => (event.target?.nodeType === 1 ? event.target.closest(GROUPS) : null);
  document.addEventListener(
    'pointerover',
    event => {
      if (event.pointerType !== 'mouse' || still()) return;
      const body = group(event);
      if (body && !body.matches(UNSEEN) && !body.contains(event.relatedTarget)) {
        springTo(body, 1 + Math.min(0.03, 3 / (body.offsetWidth || 100)), ACROSS, DOWN);
      }
    },
    true
  );
  document.addEventListener(
    'pointerout',
    event => {
      if (event.pointerType !== 'mouse') return;
      const body = group(event);
      if (!body || body.contains(event.relatedTarget)) return;
      if (still()) rest(body);
      else springTo(body, 1, PRESS);
    },
    true
  );
  document.addEventListener(
    'pointerover',
    event => {
      if (event.pointerType !== 'mouse' || still()) return;
      const el = button(event);
      if (!el || !usable(el) || el.contains(event.relatedTarget) || isPressed(el)) return;
      springTo(el, amounts(el).hover, ACROSS, DOWN);
    },
    true
  );
  // Leaving always settles, also a button that turned disabled while under the pointer, or after
  // motion was switched off; a keyboard-focused one keeps its swell.
  document.addEventListener(
    'pointerout',
    event => {
      if (event.pointerType !== 'mouse') return;
      const el = button(event);
      if (!el || el.contains(event.relatedTarget) || isPressed(el)) return;
      if (still()) rest(el);
      else if (usable(el) && el.matches(':focus-visible')) springTo(el, amounts(el).hover, ACROSS, DOWN);
      else springTo(el, 1, PRESS);
    },
    true
  );
  // The press shrinks the button (and hovering had swollen it): pressed near its edge, the pointer
  // was outside the shrunk button when let go, and the browser counted no click (the button moved
  // but did nothing). While pressed, the pointer is held by the button (pointer capture), so letting
  // go anywhere over its resting size clicks it; moved well off that, it is let go again and the
  // press is cancelled as usual.
  const restingBox = el => {
    if (typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    const [sx, sy] = currentScale(el);
    const w = r.width / (sx || 1);
    const h = r.height / (sy || 1);
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return {left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2};
  };
  document.addEventListener(
    'pointerdown',
    event => {
      if (event.button !== 0) return;
      const el = button(event);
      if (!el || !usable(el)) return;
      // Motion off: nothing moves, so nothing to hold (and nothing to measure).
      if (still()) return;
      // Measured before it moves.
      const box = restingBox(el);
      const entry = {el, by: event.pointerType, box, held: false};
      if (box && (event.pointerType === 'mouse' || event.pointerType === 'pen')) {
        try {
          el.setPointerCapture(event.pointerId);
          entry.held = true;
        } catch (_) {}
      }
      pressed.set(event.pointerId, entry);
      pressIn(el);
    },
    true
  );
  document.addEventListener(
    'pointermove',
    event => {
      const entry = pressed.get(event.pointerId);
      if (!entry?.held) return;
      const {box, el} = entry;
      const margin = 6;
      if (
        event.clientX < box.left - margin ||
        event.clientX > box.right + margin ||
        event.clientY < box.top - margin ||
        event.clientY > box.bottom + margin
      ) {
        entry.held = false;
        try {
          el.releasePointerCapture(event.pointerId);
        } catch (_) {}
      }
    },
    true
  );
  const release = event => {
    const entry = pressed.get(event.pointerId);
    if (!entry) return;
    pressed.delete(event.pointerId);
    const {el, by} = entry;
    if (!el.isConnected || isPressed(el)) return;
    // A finger or pen leaves no hover (and no pointerout to undo it): back to rest.
    if (by !== 'mouse' && !still()) springTo(el, 1, PRESS);
    else settleBack(el);
    restIfHidden(el);
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  addEventListener('blur', () => {
    for (const id of [...pressed.keys()]) release({pointerId: id});
  });
  // Keyboard: Space or Enter on the button presses it in the same way, and letting go settles it.
  let keyPressed = null;
  document.addEventListener(
    'keydown',
    event => {
      if (event.repeat || (event.key !== ' ' && event.key !== 'Enter') || still()) return;
      const el = button(event);
      if (!el || !usable(el)) return;
      keyPressed = el;
      pressIn(el);
    },
    true
  );
  document.addEventListener(
    'keyup',
    event => {
      if ((event.key !== ' ' && event.key !== 'Enter') || !keyPressed) return;
      const el = keyPressed;
      keyPressed = null;
      if (el.isConnected) {
        settleBack(el);
        restIfHidden(el);
      }
    },
    true
  );
  // Keyboard focus swells the button the way hovering does (the pills grew on :focus-visible
  // before the springs).
  document.addEventListener(
    'focusin',
    event => {
      if (still()) return;
      const el = button(event);
      if (el && usable(el) && !isPressed(el) && el.matches(':focus-visible')) {
        springTo(el, amounts(el).hover, ACROSS, DOWN);
      }
    },
    true
  );
  document.addEventListener(
    'focusout',
    event => {
      const el = button(event);
      if (!el || isPressed(el) || el.matches(':hover')) return;
      if (still()) rest(el);
      else springTo(el, 1, PRESS);
    },
    true
  );
})();
