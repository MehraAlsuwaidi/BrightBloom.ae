// The Services page: three packages in champagne frames, then a builder for your own.
import { html, state, aed, go, reducedMotion } from '../core.js';
import { quote, luxurySaving, INCLUDED_CHARACTERS, MAX_CHARACTERS } from '../pricing.js';
import { attachBubble } from '../bubble.js';
import { SPARKLE } from '../gallery.js';
import { gsap } from '../vendor/gsap.js';
import { countTo, whenSeen } from '../motion.js';
import { startPageDust } from '../fairydust.js';
import { chooseService } from './order.js';

const PILLS = 6; // shown as buttons; more are added one at a time, up to what an order allows
const sparkle = html`<svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg>`;
const divider = html`<div class="divider" aria-hidden="true" data-dust="divider">${sparkle}</div>`;

const TIERS = [
  { plan: 'package1', key: 'essential', name: 'Essential', logo: 'normal', card: false,
    items: ['Personalised video', '2 characters', 'Standard logo'] },
  { plan: 'package2', key: 'signature', name: 'Signature', logo: 'normal', card: true,
    items: ['Personalised video', '2 characters', 'Standard logo', 'Standard digital card'] },
  { plan: 'package3', key: 'luxury', name: 'Luxury', logo: 'custom', card: true,
    items: ['Personalised video', '2 characters', 'Custom logo design', 'Standard digital card'] },
];

let shown = false; // the entrance plays once a visit

export function services(root) {
  const { prices } = state.site;
  const saving = luxurySaving(prices);
  const pick = (name, label, price, on) => html`
    <label class="pick">
      <input type="checkbox" name="${name}" ${on && 'checked'}>
      <span class="pick-box" aria-hidden="true"></span>
      <span class="pick-name">${label}</span>
      <b>${aed(price)}</b>
    </label>`;

  root.innerHTML = String(html`
    <section class="section svc">
      <header class="how-head" data-clear>
        <h1>Services</h1>
        ${divider}
        <p>Choose a package, or create your own.</p>
      </header>

      <ul class="tiers" role="list">
        ${TIERS.map((tier) => html`
          <li class="tier tier-${tier.key}">
            <article class="tier-card" aria-labelledby="tier-${tier.key}">
              <span class="tier-fill" aria-hidden="true"></span>
              <img class="tier-frame" src="/assets/frame/champagne-fleur.webp" alt="" width="941" height="1672" data-dust="frame">
              <span class="tier-shine" aria-hidden="true"></span>
              <div class="tier-body">
                <img class="tier-emblem" src="/assets/services/${tier.key}.webp" alt="" width="420" height="420" data-dust="emblem">
                <h2 id="tier-${tier.key}" data-clear>${tier.name}</h2>
                <p class="tier-note" data-clear>${tier.key === 'luxury' && saving > 0 && html`<span>Save ${aed(saving)}</span>`}</p>
                <p class="tier-price" data-clear>${aed(prices[tier.plan])}</p>
                <div class="divider" aria-hidden="true">${sparkle}</div>
                <ul class="tier-items" data-clear>${tier.items.map((item) => html`<li>${item}</li>`)}</ul>
                <a class="orb how-cta tier-cta" href="/order" data-order="${tier.plan}" data-dust="cta" data-clear aria-describedby="tier-${tier.key}">Order Now</a>
              </div>
            </article>
          </li>`)}
      </ul>
      <p class="tier-extra" data-clear>${aed(prices.extraCharacter)} per additional character, starting from the third.</p>

      <header class="how-head build-head" data-clear>
        ${divider}
        <h2>Create Your Own Package</h2>
        <p>Select your services and personalise your design.</p>
      </header>

      <form class="build glass" novalidate>
        <div class="build-pick" data-clear>
          <fieldset class="picks">
            <legend class="sr-only">Services</legend>
            ${pick('video', 'Personalised Video', prices.customBase, true)}
            ${pick('image', 'Personalised Digital Card', prices.image, false)}
            ${pick('logo', 'Custom Logo', prices.customLogo, false)}
          </fieldset>
          <fieldset class="build-people">
            <legend>Number of characters</legend>
            <div class="counts">
              ${Array.from({ length: PILLS }, (_, i) => html`
                <label class="count"><input type="radio" name="count" value="${i + 1}" ${i + 1 === INCLUDED_CHARACTERS && 'checked'}><span>${i + 1}</span></label>`)}
              ${MAX_CHARACTERS > PILLS && html`<label class="count count-more"><input type="radio" name="count" value="more" aria-label="More characters"><span data-more>+</span></label>`}
            </div>
            <p>First ${INCLUDED_CHARACTERS} characters included. ${aed(prices.extraCharacter)} per additional character.</p>
          </fieldset>
        </div>
        <div class="build-sum" data-clear>
          <ul data-lines></ul>
          <div class="build-total"><span>Estimated Total</span><output data-total></output></div>
          <p class="sr-only" aria-live="polite" data-said></p>
          <button class="orb how-cta build-cta" data-dust="cta">Order Now <span class="arrow" aria-hidden="true">→</span></button>
        </div>
      </form>
    </section>`);

  const page = root.querySelector('.svc');
  const form = page.querySelector('form');
  const counts = form.querySelector('.counts');
  // The bubble rests on the chosen number and only moves when the choice does.
  const chosen = () => counts.querySelector('input:checked').closest('label');
  const bubble = attachBubble(counts, 'counts', ':not(*)', chosen);
  let characters = INCLUDED_CHARACTERS;

  const selection = () => {
    const video = form.elements.video.checked;
    return { plan: 'custom', video, characters, image: form.elements.image.checked,
      logo: form.elements.logo.checked ? 'custom' : video ? 'normal' : 'none' };
  };

  function update() {
    const values = selection();
    form.querySelector('.build-people').hidden = !values.video;
    let price;
    try {
      price = quote(values, prices);
    } catch {
      price = { lines: [], total: 0 };
    }
    const extra = values.video ? Math.max(0, characters - INCLUDED_CHARACTERS) * prices.extraCharacter : 0;
    const rows = [
      values.video && ['Personalised Video', prices.customBase],
      values.image && ['Personalised Digital Card', prices.image],
      values.logo === 'custom' && ['Custom Logo', prices.customLogo],
      values.video && ['Additional characters', extra],
    ].filter(Boolean);
    form.querySelector('[data-lines]').innerHTML = String(html`
      ${rows.map(([label, amount]) => html`<li><span>${label}</span><b>${aed(amount)}</b></li>`)}
      ${!rows.length && html`<li><span>Choose at least one service.</span></li>`}`);
    countTo(form.querySelector('[data-total]'), price.total, aed);
    form.querySelector('[data-said]').textContent = aed(price.total);
    form.querySelector('.build-cta').disabled = !price.total;
  }

  const more = form.querySelector('[data-more]');
  counts.addEventListener('click', (e) => {
    const input = e.target.closest('input');
    if (!input) return;
    // "+" steps up one at a time: 7, 8 and so on.
    if (input.value === 'more') characters = Math.min(MAX_CHARACTERS, Math.max(PILLS + 1, characters + 1));
    else characters = Number(input.value);
    more.textContent = characters > PILLS ? characters : '+';
    bubble.moveTo(input.closest('label'));
    update();
  });
  form.addEventListener('change', (e) => { if (e.target.type === 'checkbox') update(); });
  update();

  // A short press, then on to the order form with the choice already made.
  let leaving;
  const order = (button, choice) => {
    chooseService(choice);
    if (reducedMotion()) return go('/order');
    button.classList.add('is-pressed');
    clearTimeout(leaving);
    leaving = setTimeout(() => go('/order'), 180);
  };
  page.querySelectorAll('[data-order]').forEach((link) => link.addEventListener('click', (e) => {
    const tier = TIERS.find((t) => t.plan === link.dataset.order);
    const choice = { plan: tier.plan, characters: INCLUDED_CHARACTERS, logo: tier.logo, image: tier.card, video: true };
    // Opening in a new tab is left to the browser; the choice goes with it.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return chooseService(choice);
    e.preventDefault();
    e.stopPropagation();
    order(link, choice);
  }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const values = selection();
    order(form.querySelector('.build-cta'), { ...values, characters: values.video ? characters : INCLUDED_CHARACTERS });
  });

  const stopDust = startPageDust(page);
  const mm = gsap.matchMedia();
  if (!shown) {
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      shown = true;
      const head = page.querySelector('.how-head');
      gsap.from(head.children, { opacity: 0, y: 14, duration: 0.7, stagger: 0.1, ease: 'power3.out', clearProps: 'opacity,transform' });
      const cards = page.querySelectorAll('.tier');
      const emblems = page.querySelectorAll('.tier-emblem');
      const arrive = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } })
        .from(cards, { opacity: 0, y: 22, duration: 0.8, stagger: 0.14, clearProps: 'opacity,transform' })
        .from(emblems, { opacity: 0, scale: 0.86, duration: 0.7, stagger: 0.14, clearProps: 'opacity,transform' }, 0.2);
      const stop = whenSeen([page.querySelector('.tiers')], () => arrive.play());
      const showAll = () => arrive.progress(1);
      page.addEventListener('focusin', showAll, { once: true });
      return () => { stop(); page.removeEventListener('focusin', showAll); };
    });
  }
  return () => {
    clearTimeout(leaving);
    stopDust();
    mm.revert();
  };
}
