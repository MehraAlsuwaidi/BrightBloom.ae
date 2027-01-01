// A palette the visitor builds colour by colour. The picker is a small popover, or a bottom sheet on phones.
import { html } from './core.js';
import { holdScroll } from './smooth.js';

export const MAX_COLOURS = 12;
const START = '#C65B7C';

/** '#abc', 'aabbcc' and so on to '#AABBCC', or '' if it is not a colour. */
export function toHex(text) {
  let value = String(text || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(value)) value = [...value].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(value) ? `#${value.toUpperCase()}` : '';
}

const fromHsv = ({ h, s, v }) => `#${[5, 3, 1].map((n) => {
  const k = (n + h / 60) % 6;
  return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
}).join('').toUpperCase()}`;

function toHsv(hex, previousHue = 0) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  let h = previousHue;
  if (d) h = 60 * (v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return { h, s: v ? d / v : 0, v };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');

/** The face of a swatch card: the colour itself, with its HEX and RGB values under it. */
export const swatchFace = (hex) => html`<span class="swatch-colour" style="background:${hex}"></span>
  <span class="swatch-code"><bdi>${hex}</bdi><small dir="ltr">RGB ${rgb(hex)}</small></span>`;

/** Chosen colours shown as swatch cards, with nothing to press. */
export const swatchRow = (colours) => html`<ul class="colour-row">${colours.map((hex) => html`<li class="swatch-card">${swatchFace(hex)}</li>`)}</ul>`;

/** Fills `host`. `onChange` gets the new list of HEX values. Returns { close, destroy }. */
export function colourPicker(host, { colours = [], onChange }) {
  let list = [...new Set(colours.map(toHex).filter(Boolean))].slice(0, MAX_COLOURS);
  let open = null; // the picker on screen, if any

  host.classList.add('palette');
  host.innerHTML = String(html`
    <ul class="palette-list" data-cp-list></ul>
    <div class="palette-tools">
      <button type="button" class="palette-add" data-cp-add aria-haspopup="dialog" aria-label="Add colour" title="Add colour">
        <span class="orb" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span></button>
      <button type="button" class="link" data-cp-clear>Clear all</button>
    </div>
    <p class="sr-only" aria-live="polite" data-cp-said></p>`);
  const $ = (selector) => host.querySelector(selector);

  function paint() {
    $('[data-cp-list]').innerHTML = String(html`${list.map((hex, i) => html`
      <li class="chip-colour swatch-card">
        <button type="button" class="chip-edit" data-cp-edit="${i}" aria-label="${`Edit colour ${hex}`}" aria-haspopup="dialog">
          ${swatchFace(hex)}</button>
        <button type="button" class="chip-remove" data-cp-remove="${i}" aria-label="${`Remove colour ${hex}`}">×</button>
      </li>`)}`);
    $('[data-cp-add]').hidden = list.length >= MAX_COLOURS;
    $('[data-cp-clear]').hidden = !list.length;
  }
  const change = (next, said) => {
    list = next;
    paint();
    $('[data-cp-said]').textContent = said;
    onChange([...list]);
  };

  function close({ focus = true, now = false } = {}) {
    if (!open) return;
    const { box, shade, from, index, sheet, away } = open;
    open = null;
    document.removeEventListener('pointerdown', away, true);
    if (sheet) holdScroll(false);
    const gone = () => { box.remove(); shade?.remove(); };
    if (now) gone();
    else { box.classList.add('is-closing'); shade?.classList.add('is-closing'); setTimeout(gone, 160); }
    if (!focus) return;
    const back = index === null ? from : host.querySelector(`[data-cp-edit="${index}"]`);
    (back?.isConnected && !back.hidden ? back : host.querySelector('button:not([hidden])'))?.focus({ preventScroll: true });
  }

  function show(from, index = null) {
    close({ focus: false, now: true });
    const sheet = matchMedia('(max-width: 767px)').matches;
    let hsv = toHsv(index === null ? START : list[index]);
    const box = document.createElement('div');
    box.className = `picker ${sheet ? 'is-sheet' : ''}`;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', index === null ? 'Add a colour' : 'Edit colour');
    if (sheet) box.setAttribute('aria-modal', 'true');
    box.innerHTML = String(html`
      <div class="picker-head"><strong>${index === null ? 'Add a colour' : 'Edit colour'}</strong>
        <button type="button" class="picker-x" data-cp-cancel aria-label="Close">×</button></div>
      <div class="picker-area" tabindex="0" role="slider" aria-label="Saturation and brightness" aria-valuemin="0" aria-valuemax="100" data-cp-area><span></span></div>
      <input type="range" class="picker-hue" min="0" max="359" step="1" aria-label="Hue" data-cp-hue dir="ltr">
      <div class="picker-row">
        <span class="swatch" data-cp-preview></span>
        <label>HEX<input data-cp-hex dir="ltr" maxlength="7" autocomplete="off" spellcheck="false" aria-describedby="cp-error"></label>
        <button type="button" class="orb mini" data-cp-done>Done</button>
      </div>
      <p class="field-error" id="cp-error" data-cp-error role="alert" hidden></p>`);
    const in_ = (selector) => box.querySelector(selector);
    const area = in_('[data-cp-area]');
    const hexInput = in_('[data-cp-hex]');
    const complain = (message) => {
      const line = in_('[data-cp-error]');
      line.textContent = message;
      line.hidden = !message;
      hexInput.toggleAttribute('aria-invalid', !!message);
    };
    const draw = (typing = false) => {
      const hex = fromHsv(hsv);
      area.style.setProperty('--hue', hsv.h);
      area.firstElementChild.style.cssText = `left:${hsv.s * 100}%;top:${(1 - hsv.v) * 100}%;background:${hex}`;
      area.setAttribute('aria-valuenow', Math.round(hsv.v * 100));
      area.setAttribute('aria-valuetext', `Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`);
      in_('[data-cp-hue]').value = Math.round(hsv.h);
      in_('[data-cp-preview]').style.background = hex;
      if (!typing) { hexInput.value = hex; complain(''); }
    };

    const point = (e) => {
      const r = area.getBoundingClientRect();
      hsv = { ...hsv, s: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v: 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
      draw();
    };
    area.addEventListener('pointerdown', (e) => { e.preventDefault(); area.setPointerCapture(e.pointerId); area.focus({ preventScroll: true }); point(e); });
    area.addEventListener('pointermove', (e) => { if (area.hasPointerCapture(e.pointerId)) point(e); });
    area.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (!move) return;
      e.preventDefault();
      hsv = { ...hsv, s: Math.min(1, Math.max(0, hsv.s + move[0])), v: Math.min(1, Math.max(0, hsv.v + move[1])) };
      draw();
    });
    in_('[data-cp-hue]').addEventListener('input', (e) => { hsv = { ...hsv, h: Number(e.target.value) }; draw(); });

    const invalid = 'Enter a HEX code, for example #C65B7C.';
    hexInput.addEventListener('input', () => {
      const typed = hexInput.value.trim();
      const full = /^#?[0-9a-f]{6}$/i.test(typed);
      if (full) { hsv = toHsv(toHex(typed), hsv.h); draw(true); }
      complain(full || /^#?[0-9a-f]{0,6}$/i.test(typed) ? '' : invalid);
    });
    hexInput.addEventListener('blur', () => {
      const hex = toHex(hexInput.value);
      if (!hex) return complain(invalid);
      // Left alone, the box still shows the picker's own colour.
      if (hex !== fromHsv(hsv)) hsv = toHsv(hex, hsv.h);
      draw();
    });

    const done = () => {
      const hex = toHex(hexInput.value);
      if (!hex) { complain(invalid); hexInput.focus({ preventScroll: true }); return; }
      if (list.some((c, i) => c === hex && i !== index)) { complain('That colour is already in your palette.'); return; }
      const next = [...list];
      if (index === null) next.push(hex);
      else next[index] = hex;
      change(next, `${hex} saved`);
      close();
    };
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-cp-done]')) done();
      else if (e.target.closest('[data-cp-cancel]')) close();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); done(); }
      else if (e.key === 'Tab' && sheet) {
        const stops = [...box.querySelectorAll('button, input, [tabindex="0"]')];
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? stops.at(-1) : stops[0]).focus(); }
      }
    });

    let shade = null;
    // Outside the scrolling page on phones, so the sheet stays at the bottom of the screen.
    if (sheet) {
      shade = document.createElement('div');
      shade.className = 'picker-shade';
      document.body.append(shade, box);
      holdScroll(true);
    } else host.append(box);
    const away = (e) => {
      if (box.contains(e.target) || e.target.closest?.('[data-cp-add], [data-cp-edit]')) return;
      close({ focus: false });
    };
    document.addEventListener('pointerdown', away, true);
    open = { box, shade, from, index, sheet, away };
    draw();
    // Upwards when there is no room underneath.
    if (!sheet && box.getBoundingClientRect().bottom > innerHeight && host.getBoundingClientRect().top > box.offsetHeight + 90) box.classList.add('is-above');
    area.focus({ preventScroll: true });
  }

  host.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button || button.closest('.picker')) return;
    if (button.matches('[data-cp-add]')) show(button);
    else if (button.dataset.cpEdit !== undefined) show(button, Number(button.dataset.cpEdit));
    else if (button.dataset.cpRemove !== undefined) {
      close({ focus: false, now: true });
      const i = Number(button.dataset.cpRemove);
      const hex = list[i];
      change(list.filter((_, n) => n !== i), `${hex} removed`);
      (host.querySelector(`[data-cp-remove="${Math.min(i, list.length - 1)}"]`) || $('[data-cp-add]')).focus({ preventScroll: true });
    } else if (button.matches('[data-cp-clear]')) {
      close({ focus: false, now: true });
      change([], 'All colours removed');
      $('[data-cp-add]').focus({ preventScroll: true });
    }
  });

  paint();
  return {
    close: () => close({ focus: false, now: true }),
    destroy: () => close({ focus: false, now: true }),
  };
}
