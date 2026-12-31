// A small window showing a logo sample, over whatever names that logo: on hover, keyboard focus or a tap.
import { html } from './core.js';

const SAMPLES = {
  standard: { file: 'logo-standard', label: 'Standard logo sample', height: 900 },
  custom: { file: 'logo-custom-ribbon', label: 'Custom logo sample', height: 800 },
};

/** Watches `root` for elements marked data-logo-tip="standard|custom". Returns a function that undoes it. */
export function logoTips(root) {
  const tip = document.createElement('div');
  tip.className = 'logo-tip';
  tip.id = 'logo-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  // Outside the scrolling page, so it sits exactly where it is put.
  document.body.append(tip);
  for (const { file } of Object.values(SAMPLES)) new Image().src = `/assets/order/${file}.webp`;

  let over = null;
  let touched = false;
  let shownAt = 0; // where the word was on the screen when the window opened

  function show(el) {
    const sample = SAMPLES[el.dataset.logoTip];
    if (!sample || over === el) return;
    hide();
    over = el;
    tip.innerHTML = String(html`<img src="/assets/order/${sample.file}.webp" alt="${sample.label}" width="1200" height="${sample.height}"><span>${sample.label}</span>`);
    tip.hidden = false;
    el.setAttribute('aria-describedby', tip.id);
    const at = el.getBoundingClientRect();
    shownAt = at.top;
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    // Above by preference; below when the top of the screen is too close.
    const above = at.top - height - 10 > 80;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, at.left + at.width / 2 - width / 2))}px`;
    tip.style.top = `${above ? at.top - height - 10 : at.bottom + 10}px`;
  }
  function hide() {
    over?.removeAttribute('aria-describedby');
    over = null;
    tip.hidden = true;
  }

  const marked = (e) => e.target.closest?.('[data-logo-tip]');
  const handlers = {
    pointerover: (e) => { if (e.pointerType === 'mouse' && marked(e)) show(marked(e)); },
    pointerout: (e) => { if (e.pointerType === 'mouse' && over && marked(e) === over && !over.contains(e.relatedTarget)) hide(); },
    pointerdown: (e) => { touched = e.pointerType !== 'mouse'; },
    focusin: (e) => { if (e.target.matches(':focus-visible')) { const el = marked(e); if (el) show(el); } },
    focusout: () => hide(),
    click: (e) => {
      const el = marked(e);
      if (!el) return;
      // A second tap puts it away again; a mouse click leaves it up.
      if (over === el && touched) hide();
      else show(el);
    },
  };
  for (const [type, fn] of Object.entries(handlers)) root.addEventListener(type, fn);
  const outside = (e) => { if (over && !over.contains(e.target)) hide(); };
  const escape = (e) => { if (e.key === 'Escape') hide(); };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape);
  // Focusing a word can report a scroll that moves nothing, so only a real move closes the window.
  const moved = () => { if (over && Math.abs(over.getBoundingClientRect().top - shownAt) > 6) hide(); };
  addEventListener('scroll', moved, { passive: true });
  addEventListener('resize', hide);

  return () => {
    for (const [type, fn] of Object.entries(handlers)) root.removeEventListener(type, fn);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape);
    removeEventListener('scroll', moved);
    removeEventListener('resize', hide);
    tip.remove();
  };
}
