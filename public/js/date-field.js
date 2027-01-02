// The delivery date: a read-only box showing DD-MM-YYYY and a glass calendar to choose from.
// The value kept and sent is YYYY-MM-DD, in the hidden input. Days are those of the UAE (pricing.js).
import { html, aed, reducedMotion } from './core.js';
import { lang } from './i18n.js';
import { gsap } from './vendor/gsap.js';
import { holdScroll } from './smooth.js';
import { DELIVERY, dateAhead, deliveryProblem, isDayOff, isExpress, showDate } from './pricing.js';

const svg = (path) => html`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const CALENDAR = svg('M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 5h16M8 3v4m8-4v4');
const BOLT = svg('M13 3 5 13.500h6l-1 7.500 9-11h-6l0-7Z');

const day = (iso) => new Date(`${iso}T00:00:00Z`);
const toIso = (date) => date.toISOString().slice(0, 10);
const addDays = (iso, n) => toIso(new Date(day(iso).getTime() + n * 86_400_000));
const monthOf = (iso) => `${iso.slice(0, 7)}-01`;
function addMonths(month, n) {
  const date = day(month);
  date.setUTCMonth(date.getUTCMonth() + n);
  return toIso(date);
}
const locale = lang === 'ar' ? 'ar-AE-u-nu-latn-ca-gregory' : 'en-GB';
const format = (options) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
const monthTitle = format({ month: 'long', year: 'numeric' });
const weekdayShort = format({ weekday: 'short' });
const spoken = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
// A week from Sunday, 4 January 1970.
const WEEK = Array.from({ length: 7 }, (_, i) => day(addDays('1970-01-04', i)));

/** The field's markup. `error` is the line validation writes into. */
export const dateFieldMarkup = (value, fee, error) => html`
  <div class="date" data-date-field>
    <div class="date-labels">
      <label for="needed-by">Delivery date</label>
      <span id="date-approval">Subject to approval</span>
    </div>
    <div class="date-box">
      <input id="needed-by" data-date-input readonly inputmode="none" placeholder="DD-MM-YYYY" value="${showDate(value)}" dir="ltr"
        aria-haspopup="dialog" aria-expanded="false" aria-required="true" aria-describedby="date-approval date-rule err-neededBy">
      <button type="button" class="date-open" data-date-open aria-label="Open calendar">${CALENDAR}</button>
    </div>
    <input type="hidden" name="neededBy" value="${value}">
    ${error}
    <div class="express-slot" data-express aria-live="polite">
      <div>
        <div class="express">
          ${BOLT}<b>Express delivery</b><span dir="ltr">${`+${fee} AED`}</span>
          <p>${`Delivery within ${DELIVERY.standard} days, subject to availability.`}</p>
        </div>
      </div>
    </div>
    <p class="date-rule" id="date-rule">${`Select a delivery date between ${DELIVERY.min} and ${DELIVERY.max} days from today.`}</p>
  </div>`;

/** Brings the markup in `host` to life. Returns { close, focus, destroy }. */
export function dateField(host, { fee, daysOff }) {
  const input = host.querySelector('[data-date-input]');
  const hidden = host.querySelector('[name=neededBy]');
  const opener = host.querySelector('[data-date-open]');
  const slot = host.querySelector('[data-express]');
  let open = null;

  const showExpress = () => slot.classList.toggle('is-on', isExpress(hidden.value));
  showExpress();

  function choose(iso) {
    hidden.value = iso;
    input.value = showDate(iso);
    showExpress();
    // The form hears it as it would any other field, and works out the price again.
    hidden.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function close({ focus = true, now = false } = {}) {
    if (!open) return;
    const { box, shade, sheet, away, frame } = open;
    cancelAnimationFrame(frame.id);
    open = null;
    document.removeEventListener('pointerdown', away, true);
    input.setAttribute('aria-expanded', 'false');
    if (sheet) holdScroll(false);
    const gone = () => { box.remove(); shade?.remove(); };
    if (now || reducedMotion()) gone();
    else { box.classList.add('is-closing'); shade?.classList.add('is-closing'); setTimeout(gone, 180); }
    if (focus) input.focus({ preventScroll: true });
  }

  function show() {
    close({ focus: false, now: true });
    // The first and last days that can be taken, as of now.
    const min = dateAhead(DELIVERY.min);
    const max = dateAhead(DELIVERY.max);
    const within = (iso) => (iso < min ? min : iso > max ? max : iso);
    const chosen = deliveryProblem(hidden.value, daysOff) ? '' : hidden.value;
    let first = min;
    while (first < max && isDayOff(first, daysOff)) first = addDays(first, 1);
    let active = chosen || first;
    let month = monthOf(active);
    const sheet = matchMedia('(max-width: 767px)').matches;
    const rtl = document.documentElement.dir === 'rtl';

    const box = document.createElement('div');
    box.className = `cal ${sheet ? 'is-sheet' : ''}`;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Choose your delivery date');
    if (sheet) box.setAttribute('aria-modal', 'true');
    box.innerHTML = String(html`
      <div class="cal-head">
        <button type="button" class="orb cal-nav" data-cal="-1" aria-label="Previous month"><span aria-hidden="true">‹</span></button>
        <strong data-cal-title aria-live="polite" translate="no"></strong>
        <button type="button" class="orb cal-nav" data-cal="1" aria-label="Next month"><span aria-hidden="true">›</span></button>
      </div>
      <div class="cal-week" aria-hidden="true" translate="no">${WEEK.map((date) => html`<span>${weekdayShort.format(date)}</span>`)}</div>
      <div class="cal-view"><div class="cal-days" role="group" data-cal-days translate="no"></div></div>
      <p class="cal-key"><span><i></i>${`Express, ${aed(fee)} extra`}</span></p>`);
    const $ = (selector) => box.querySelector(selector);
    const grid = $('[data-cal-days]');

    function draw(direction = 0) {
      $('[data-cal-title]').textContent = monthTitle.format(day(month));
      $('[data-cal="-1"]').disabled = month <= monthOf(min);
      $('[data-cal="1"]').disabled = month >= monthOf(max);
      const length = day(addDays(addMonths(month, 1), -1)).getUTCDate();
      const lead = day(month).getUTCDay();
      grid.innerHTML = String(html`${Array.from({ length: lead }, () => html`<span></span>`)}${Array.from({ length }, (_, i) => {
        const iso = addDays(month, i);
        const off = iso < min || iso > max || isDayOff(iso, daysOff);
        const fast = !off && isExpress(iso);
        return html`<button type="button" class="cal-day ${fast ? 'is-express' : ''}" data-day="${iso}" ${off && 'disabled'}
          tabindex="${iso === active ? '0' : '-1'}" aria-pressed="${String(iso === hidden.value)}"
          aria-label="${`${spoken.format(day(iso))}${fast ? ', express' : ''}`}">${i + 1}</button>`;
      })}`);
      if (direction && !reducedMotion()) gsap.fromTo(grid, { x: direction * (rtl ? -28 : 28), opacity: 0 }, { x: 0, opacity: 1, duration: 0.32, ease: 'power3.out', clearProps: 'opacity,transform', overwrite: true });
    }
    function turn(n) {
      const next = addMonths(month, n);
      if (next < monthOf(min) || next > monthOf(max)) return;
      month = next;
      active = within(monthOf(active) === month ? active : month);
      draw(n);
    }
    function moveTo(iso) {
      const target = within(iso);
      const turned = monthOf(target) === month ? 0 : target > month ? 1 : -1;
      active = target;
      month = monthOf(target);
      draw(turned);
      grid.querySelector(`[data-day="${target}"]`).focus({ preventScroll: true });
    }

    box.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button || button.disabled) return;
      if (button.dataset.cal) {
        turn(Number(button.dataset.cal));
        // An arrow that has just run out of months hands the focus on.
        if (button.disabled) grid.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
      } else { choose(button.dataset.day); close(); }
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {
        const stops = [...box.querySelectorAll('button:not(:disabled):not([tabindex="-1"])')];
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (document.activeElement !== edge) return;
        e.preventDefault();
        // The sheet keeps the focus; the popover hands it back to the field.
        if (sheet) (e.shiftKey ? stops.at(-1) : stops[0]).focus(); else close();
        return;
      }
      if (!e.target.matches('[data-day]')) return;
      const across = rtl ? -1 : 1;
      const weekday = day(active).getUTCDay();
      const by = { ArrowLeft: -across, ArrowRight: across, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday }[e.key];
      if (by !== undefined) { e.preventDefault(); moveTo(addDays(active, by)); }
      else if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        const next = addMonths(monthOf(active), e.key === 'PageUp' ? -1 : 1);
        moveTo(addDays(next, Math.min(day(active).getUTCDate(), 28) - 1));
      }
    });

    // Both hang from the page itself, so nothing on the form can clip or cover them.
    const shade = sheet ? document.createElement('div') : null;
    if (shade) { shade.className = 'picker-shade'; document.body.append(shade); holdScroll(true); }
    document.body.append(box);
    const away = (e) => {
      if (box.contains(e.target) || e.target === input || opener.contains(e.target)) return;
      close({ focus: false });
    };
    document.addEventListener('pointerdown', away, true);
    const frame = { id: 0 };
    open = { box, shade, sheet, away, frame };
    input.setAttribute('aria-expanded', 'true');
    draw();

    if (!sheet) {
      // Under the field, or above it where there is no room, and it stays with the field as the page glides.
      const anchor = host.querySelector('.date-box');
      const room = anchor.getBoundingClientRect();
      const above = room.bottom + box.offsetHeight + 12 > innerHeight && room.top - box.offsetHeight - 12 > 0;
      box.classList.toggle('is-above', above);
      const place = () => {
        const r = anchor.getBoundingClientRect();
        const left = rtl ? r.right - box.offsetWidth : r.left;
        box.style.left = `${Math.max(8, Math.min(left, document.documentElement.clientWidth - box.offsetWidth - 8))}px`;
        box.style.top = `${above ? r.top - box.offsetHeight - 8 : r.bottom + 8}px`;
        // Scrolled out of sight, the field takes its calendar with it.
        if (r.bottom < 0 || r.top > innerHeight) { close({ focus: false }); return; }
        frame.id = requestAnimationFrame(place);
      };
      place();
    }
    grid.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  const toggle = () => (open ? close() : show());
  opener.addEventListener('click', toggle);
  input.addEventListener('click', toggle);
  input.addEventListener('keydown', (e) => {
    if (!['Enter', ' ', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    show();
  });

  return {
    close: () => close({ focus: false, now: true }),
    focus: () => input.focus({ preventScroll: true }),
    invalid: (yes) => input.setAttribute('aria-invalid', String(yes)),
    destroy: () => close({ focus: false, now: true }),
  };
}
