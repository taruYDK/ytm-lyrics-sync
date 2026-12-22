// Small choices as an Apple-style segmented control (the settings use them for 2-3 options).
// A <select data-segmented> stays as the source of truth: the control mirrors it, and choosing a
// segment sets the select and fires its change event, so the existing save code is untouched.
(() => {
  'use strict';
  const valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  function build(select) {
    if (select.dataset.segmentedReady) return;
    select.dataset.segmentedReady = 'true';
    const seg = document.createElement('div');
    seg.className = 'segmented';
    seg.setAttribute('role', 'radiogroup');
    const label = select.id && document.querySelector(`label[for="${select.id}"]`);
    seg.setAttribute('aria-label', label?.textContent.trim() || select.getAttribute('aria-label') || '');
    const thumb = document.createElement('span');
    thumb.className = 'segmented-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    seg.append(thumb);
    const choose = value => {
      if (select.disabled) return;
      if (valueDesc.get.call(select) !== value) {
        valueDesc.set.call(select, value);
        select.dispatchEvent(new Event('change', {bubbles: true}));
      }
      sync();
    };
    const buttons = [...select.options].map(option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.dataset.value = option.value;
      // "短め（標準）" reads "短め": the segment is short, and the hint already says which is standard.
      button.textContent = option.textContent.replace(/[（(]標準[）)]/, '').trim();
      button.addEventListener('click', () => choose(option.value));
      seg.append(button);
      return button;
    });
    seg.addEventListener('keydown', event => {
      const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
      if (!step) return;
      event.preventDefault();
      const index = Math.max(
        0,
        buttons.findIndex(b => b.dataset.value === valueDesc.get.call(select))
      );
      const next = buttons[(index + step + buttons.length) % buttons.length];
      choose(next.dataset.value);
      next.focus();
    });
    function sync() {
      const value = valueDesc.get.call(select);
      let current = null;
      for (const button of buttons) {
        const on = button.dataset.value === value;
        button.setAttribute('aria-checked', String(on));
        button.tabIndex = on ? 0 : -1;
        if (on) current = button;
      }
      seg.classList.toggle('is-disabled', select.disabled);
      // aria-disabled, not disabled: the select is disabled for a moment while a choice saves, and a
      // disabled button would lose keyboard focus between two arrow presses.
      for (const button of buttons) button.setAttribute('aria-disabled', String(select.disabled));
      if (current && current.offsetWidth) {
        thumb.style.width = `${current.offsetWidth}px`;
        thumb.style.transform = `translateX(${current.offsetLeft - 2}px)`;
        thumb.hidden = false;
      } else if (!current) {
        thumb.hidden = true;
      }
    }
    // Code that sets the select's value (loading the saved setting) moves the control too.
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() {
        return valueDesc.get.call(this);
      },
      set(value) {
        valueDesc.set.call(this, value);
        sync();
      }
    });
    new MutationObserver(sync).observe(select, {attributes: true, attributeFilter: ['disabled']});
    select.classList.add('segmented-source');
    select.after(seg);
    sync();
    // Laid out only once its section shows (the settings show one section at a time).
    new ResizeObserver(sync).observe(seg);
  }
  const all = () => document.querySelectorAll('select[data-segmented]').forEach(build);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all);
  else all();
})();
