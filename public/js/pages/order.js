// The order page: choose a package, personalise it, then check it over and send it.
import { html, state, user, api, busy, toast, go, aed, needSignIn, media, reducedMotion } from '../core.js';
import { quote, luxurySaving, INCLUDED_CHARACTERS, MAX_CHARACTERS, DELIVERY, dateAhead, deliveryProblem, isExpress } from '../pricing.js';
import { SPARKLE } from '../gallery.js';
import { attachBubble } from '../bubble.js';
import { colourPicker } from '../colour-picker.js';
import { gsap } from '../vendor/gsap.js';
import { countTo } from '../motion.js';
import { glideTo, jumpToTop, holdScroll } from '../smooth.js';
import { startPageDust } from '../fairydust.js';
import { openFiles, files, addFiles, removeFile, retryFile, clearFiles, uploadedKeys, savedFiles, MAX_FILES } from '../reference-files.js';

const DRAFT = 'bb_draft';
const loadDraft = () => JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
const saveDraft = (values) => sessionStorage.setItem(DRAFT, JSON.stringify({ ...loadDraft(), ...values }));
/** Carry a choice made elsewhere to the order form, keeping any details already typed. */
export const chooseService = (choice) => saveDraft({ ...choice, step: 1 });

const STEPS = ['Choose package', 'Personalise', 'Review & submit'];
const PACKAGES = {
  package1: { name: 'Essential', art: 'services/essential.webp', logo: 'normal', card: false,
    items: ['Personalised video', '2 characters', 'Standard logo'] },
  package2: { name: 'Signature', art: 'services/signature.webp', logo: 'normal', card: true,
    items: ['Personalised video', '2 characters', 'Standard logo', 'Standard digital card'] },
  package3: { name: 'Luxury', art: 'services/luxury.webp', logo: 'custom', card: true,
    items: ['Personalised video', '2 characters', 'Custom logo design', 'Custom digital card'] },
  custom: { name: 'Custom', art: 'order/palette.webp', items: ['Choose your own services'] },
};
const BRIEF = [['names', 'Names and wording'], ['story', 'Story and instructions']];
const composeBrief = (d) => BRIEF.filter(([key]) => d[key].trim()).map(([key, label]) => `${label}: ${d[key].trim()}`).join('\n');
const characterCount = (n) => (n === 1 ? '1 character' : `${n} characters`);

const icon = (d) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const OCCASION_ICONS = {
  'Birth Announcement': 'M5 9h12a6 6 0 0 1-12 0zM5 9a7 7 0 0 1 7-6v6M17 9l1-4h3M8 19.5h.01M15 19.5h.01',
  Birthday: 'M4 21v-8h16v8zM4 16c2 2 4-2 8 0s6-2 8 0M12 13V8M12 5.5c1-1 0-2 0-2s-1 1 0 2',
  Wedding: 'M9 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM10 4l2-2 2 2-2 2z',
  Engagement: 'M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM9 6l1.500-3h3L15 6l-3 3z',
  Graduation: 'M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5M22 9v6',
  Other: 'M12 3c1 5 4 8 9 9-5 1-8 4-9 9-1-5-4-8-9-9 5-1 8-4 9-9z',
};
const sparkle = html`<svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg>`;
const divider = html`<div class="divider" aria-hidden="true">${sparkle}</div>`;
const phoneOk = (value) => /^(\+[1-9]\d{7,14}|00\d{8,16}|05\d{8}|5\d{8}|971\d{8,9})$/.test(value.replace(/[\s\-().]/g, ''));
const megabytes = (n) => `${(n / 1048576).toFixed(n < 1048576 ? 2 : 1)} MB`;

export function order(root) {
  const { prices, occasions, uploadRules } = state.site;
  const me = user();
  const saved = loadDraft();
  const d = {
    plan: 'package1', characters: INCLUDED_CHARACTERS, logo: 'normal', image: false, video: true,
    occasion: '', neededBy: '', names: '', story: saved.brief || '', step: 1, ...saved,
  };
  // Colours used to be a line of text. What was typed there moves into the story.
  if (!Array.isArray(d.colours)) {
    if (d.colours) d.story = [d.story, `Colours and theme: ${d.colours}`].filter(Boolean).join('\n');
    d.colours = [];
  }
  if (!PACKAGES[d.plan]) d.plan = 'package1';
  if (!occasions.includes(d.occasion)) d.occasion = '';
  // What the account knows fills the gaps, and never replaces what was typed.
  d.name = saved.name || me?.name || '';
  d.phone = saved.phone && saved.phone.trim() !== '+971' ? saved.phone : me?.phone || '+971 ';
  let step = 1;

  const startingAt = Math.min(prices.customBase, prices.image, prices.customLogo);
  const card = ([plan, p]) => html`
    <label class="pkg">
      <input type="radio" name="plan" value="${plan}" ${d.plan === plan && 'checked'}>
      <span class="pkg-card" data-dust="frame">
        <span class="pkg-fill" aria-hidden="true"></span><span class="pkg-frame" aria-hidden="true"></span>
        <span class="pkg-body">
          <img class="pkg-art" src="/assets/${p.art}" alt="" width="420" height="420" data-dust="emblem">
          <b data-clear>${p.name}</b>
          <strong data-clear>${plan === 'custom' ? `From ${aed(startingAt)}` : aed(prices[plan])}</strong>
          <span class="pkg-items" data-clear>${p.items.map((i) => html`<span>${i}</span>`)}</span>
          <span class="pkg-mark" aria-hidden="true">${icon('M5 12.500l4.500 4.500L19 7.500')}</span>
        </span>
      </span>
    </label>`;
  const row = (name, label, cost, on) => html`
    <label class="pick">
      <input type="checkbox" name="${name}" ${on && 'checked'}>
      <span class="pick-box" aria-hidden="true"></span>
      <span class="pick-name">${label}</span>
      <b>${cost}</b>
    </label>`;
  const problem = (name) => html`<small class="field-error" id="err-${name}" data-error="${name}" hidden></small>`;
  const area = (name, label, max, rows, placeholder, required) => html`
    <label>${label}<textarea name="${name}" rows="${rows}" maxlength="${max}" ${required && 'required'} aria-describedby="err-${name}" placeholder="${placeholder}">${d[name]}</textarea>${required && problem(name)}</label>`;

  root.innerHTML = String(html`
    <section class="section wiz">
      <header class="wiz-head" data-clear>
        <h1>Create your order</h1>
        <div class="divider" aria-hidden="true" data-dust="divider">${sparkle}</div>
        <p>Tell us about your special moment and we’ll bring it to life.</p>
      </header>

      <nav class="steps" aria-label="Order steps">
        <ol>${STEPS.map((label, i) => html`
          <li><button type="button" class="step" data-go="${i + 1}"><span class="step-no">${i + 1}</span><span class="step-name">${label}</span></button></li>`)}</ol>
      </nav>

      <form class="wiz-form" novalidate>
        <fieldset class="pkgs" data-pkgs><legend class="sr-only">Package</legend>${Object.entries(PACKAGES).map(card)}</fieldset>

        <div class="wiz-grid">
          <div class="wiz-main">
            <section class="wiz-step" data-step="1" aria-labelledby="h-step1">
              <div class="panel" data-clear>
                <div class="panel-head">
                  <h2 id="h-step1" tabindex="-1" data-config-title></h2>
                  <button type="button" class="link" data-customise>Switch to Custom</button>
                </div>
                <div class="own" data-own>
                  <fieldset class="picks">
                    <legend class="sr-only">Services</legend>
                    ${row('video', 'Personalised video', aed(prices.customBase), d.video !== false)}
                    ${row('image', 'Custom digital card', aed(prices.image), d.image)}
                  </fieldset>
                  <fieldset class="line-row">
                    <legend>Logo</legend>
                    <div class="segments">
                      ${[['none', 'No logo'], ['normal', 'Standard (included)'], ['custom', `Custom + ${aed(prices.customLogo)}`]].map(([value, label]) => html`
                        <label><input type="radio" name="logo" value="${value}" ${d.logo === value && 'checked'}><span>${label}</span></label>`)}
                    </div>
                  </fieldset>
                </div>
                <div data-fixed>
                  <ul class="included" data-included></ul>
                </div>
                <div class="logo-samples" role="group" aria-label="Logo samples">
                  ${[['logo-standard', 'Standard logo sample'], ['logo-custom-ribbon', 'Custom logo sample']].map(([file, label]) => html`
                    <button type="button" class="logo-sample" data-sample="${file}" aria-haspopup="dialog">
                      <img src="/assets/order/${file}.webp" alt="" loading="lazy" width="1200" height="${file === 'logo-standard' ? 900 : 800}">
                      <span>${label}</span>
                    </button>`)}
                  <dialog class="sample-view" data-sample-view aria-label="Logo sample">
                    <button type="button" class="orb mini" data-sample-close autofocus>Close</button>
                    <img data-sample-image alt="">
                    <p data-sample-caption></p>
                  </dialog>
                </div>
                <fieldset class="line-row" data-people>
                  <legend>Number of characters</legend>
                  <div class="people-count">
                    <button type="button" class="orb step-btn" data-count="-1" aria-label="Fewer characters">−</button>
                    <output data-characters aria-live="polite"></output>
                    <button type="button" class="orb step-btn" data-count="1" aria-label="More characters">+</button>
                  </div>
                  <p>Up to ${INCLUDED_CHARACTERS} characters included. ${aed(prices.extraCharacter)} per additional character.</p>
                </fieldset>
              </div>
              <a class="orb mini back-link" href="/services"><span class="arrow" aria-hidden="true">←</span> Back to services</a>
            </section>

            <section class="wiz-step" data-step="2" aria-labelledby="h-step2" hidden>
              <div class="panel" data-clear>
                <h2 id="h-step2" tabindex="-1">Personalise your design</h2>
                <fieldset class="group">
                  <legend>Contact details</legend>
                  <div class="fields">
                    <label>Full name<input name="name" autocomplete="name" required maxlength="80" value="${d.name}" aria-describedby="err-name">${problem('name')}</label>
                    <label>Mobile number<input name="phone" type="tel" autocomplete="tel" required dir="ltr" placeholder="+971 50 123 4567" value="${d.phone}" aria-describedby="err-phone">${problem('phone')}</label>
                  </div>
                </fieldset>

                <fieldset class="group" aria-describedby="err-occasion">
                  <legend>Occasion details</legend>
                  <div class="occasions">
                    ${occasions.map((o) => html`
                      <label class="occasion"><input type="radio" name="occasion" value="${o}" ${d.occasion === o && 'checked'}>
                        <span>${icon(OCCASION_ICONS[o] || OCCASION_ICONS.Other)}<em>${o}</em></span></label>`)}
                  </div>
                  ${problem('occasion')}
                  <label class="date">Delivery date (subject to approval)<input name="neededBy" type="date" required min="${dateAhead(DELIVERY.min)}" max="${dateAhead(DELIVERY.max)}" value="${d.neededBy}" aria-describedby="date-rule err-neededBy">${problem('neededBy')}</label>
                  <p class="date-rule" id="date-rule">${`Choose ${DELIVERY.min} to ${DELIVERY.max} days from today. Sooner than ${DELIVERY.standard} days is express, ${aed(prices.express)} extra.`}</p>
                </fieldset>

                <fieldset class="group">
                  <legend>Design brief</legend>
                  <div class="stack">
                    ${area('names', 'Names and wording to include', 400, 3, 'The names, date and words to show.', true)}
                    <div class="colour-field" role="group" aria-labelledby="colours-label" aria-describedby="colours-help">
                      <span class="colour-label" id="colours-label">Preferred colours (optional)</span>
                      <p class="colour-help" id="colours-help">Choose colours you would like us to use in your design.</p>
                      <div data-colours></div>
                    </div>
                    ${area('story', 'Story, concept or special instructions', 1100, 5, 'Tell us the story you would like us to bring to life.')}
                  </div>
                </fieldset>

                <fieldset class="group">
                  <legend data-files-title></legend>
                  <div class="drop" data-drop>
                    ${icon('M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3')}
                    ${me ? html`<p>Drag your photos here, or</p><button type="button" class="orb mini" data-browse>Browse files</button>`
                      : html`<p>Sign in to add photos. What you have typed is kept.</p><button type="button" class="orb mini" data-sign-in>Sign in</button>`}
                    <small>${`Up to ${MAX_FILES} pictures, JPG, PNG or WebP, ${uploadRules.maxMb} MB each.`}</small>
                    <input type="file" data-picker multiple hidden accept="${uploadRules.types.join(',')}">
                    <input type="file" data-replacer hidden accept="${uploadRules.types.join(',')}">
                  </div>
                  <ul class="ref-files" data-thumbs></ul>
                  ${problem('files')}
                  <p class="privacy-note">Please share only pictures you have permission to give us.</p>
                </fieldset>
              </div>
              <button type="button" class="orb mini back-link" data-go="1"><span class="arrow" aria-hidden="true">←</span> Back to packages</button>
            </section>

            <section class="wiz-step" data-step="3" aria-labelledby="h-step3" hidden>
              <div class="panel" data-clear>
                <h2 id="h-step3" tabindex="-1">Review your request</h2>
                <div data-review></div>
              </div>
              <button type="button" class="orb mini back-link" data-go="2"><span class="arrow" aria-hidden="true">←</span> Back to personalisation</button>
            </section>
          </div>

          <aside class="osum panel" aria-label="Order summary" data-clear>
            <h2>Order summary</h2>
            <ul data-lines></ul>
            <p class="osum-saving" data-saving hidden></p>
            <div class="osum-total"><span>Estimated total</span><output data-total></output></div>
            <p class="sr-only" aria-live="polite" data-said></p>
            <button type="button" class="orb how-cta osum-cta" data-next data-dust="cta"></button>
            <p class="osum-note">No payment is required until your request is approved.</p>
          </aside>
        </div>
      </form>
    </section>`);

  const page = root.querySelector('.wiz');
  const form = page.querySelector('form');
  const $ = (select) => page.querySelector(select);

  // On phones the total and the button stay at the bottom of the screen. It sits outside the
  // scrolling content, or it could not stay put.
  document.getElementById('orderbar')?.remove();
  const bar = document.createElement('div');
  bar.id = 'orderbar';
  bar.innerHTML = String(html`
    <div class="bar-sheet" id="bar-sheet" hidden><ul data-lines></ul></div>
    <div class="bar-row">
      <button type="button" class="bar-total" aria-expanded="false" aria-controls="bar-sheet">
        <small>Estimated total</small><output data-total></output><span class="bar-more">View summary</span>
      </button>
      <button type="button" class="orb how-cta bar-cta" data-next></button>
    </div>`);
  document.body.append(bar);
  document.body.classList.add('has-orderbar');

  const stepsNav = $('.steps');
  // A logo sample, large. The page holds still behind it.
  const viewer = $('[data-sample-view]');
  viewer.addEventListener('close', () => holdScroll(false));
  viewer.addEventListener('click', (e) => { if (e.target === viewer || e.target.closest('[data-sample-close]')) viewer.close(); });
  page.querySelectorAll('[data-sample]').forEach((button) => button.addEventListener('click', () => {
    const label = button.querySelector('span').textContent;
    $('[data-sample-image]').src = button.querySelector('img').src;
    $('[data-sample-image]').alt = label;
    $('[data-sample-caption]').textContent = label;
    viewer.showModal();
    holdScroll(true);
  }));
  const palette = colourPicker($('[data-colours]'), {
    colours: d.colours,
    onChange: (list) => { d.colours = list; saveDraft({ ...d, step }); },
  });
  const stepBubble = attachBubble(stepsNav.querySelector('ol'), 'order-steps', '.step:not(:disabled)', (row) => row.querySelector('[aria-current]'));
  const logoBubble = attachBubble($('.segments'), 'order-logo', 'label',
    (row) => row.querySelector('input:checked')?.closest('label'));

  // ---------- What is chosen ----------
  const read = () => {
    const data = new FormData(form);
    Object.assign(d, {
      plan: data.get('plan'), video: data.has('video'), image: data.has('image'), logo: data.get('logo') || 'normal',
      name: data.get('name'), phone: data.get('phone'), occasion: data.get('occasion') || '',
      neededBy: data.get('neededBy'), names: data.get('names'), story: data.get('story'),
    });
  };
  /** The choice as it will be ordered: a package comes with its own logo and card. */
  const chosen = () => {
    const p = PACKAGES[d.plan];
    if (d.plan !== 'custom') return { plan: d.plan, characters: d.characters, logo: p.logo, image: p.card, video: true };
    const logo = !d.video && d.logo === 'normal' ? 'none' : d.logo;
    return { plan: 'custom', characters: d.video ? d.characters : INCLUDED_CHARACTERS, logo, image: d.image, video: d.video };
  };
  const price = () => {
    try {
      return quote({ ...chosen(), neededBy: d.neededBy }, prices);
    } catch {
      return { lines: [], total: 0 };
    }
  };

  /** The summary's rows: what is chosen, then anything charged on top. */
  const summaryRows = () => {
    const choice = chosen();
    const included = (label) => [label, 'Included'];
    let rows;
    if (d.plan === 'custom') {
      rows = [
        choice.video && ['Personalised video', aed(prices.customBase)],
        choice.image && ['Custom digital card', aed(prices.image)],
        choice.logo === 'custom' && ['Custom logo', aed(prices.customLogo)],
        choice.logo === 'normal' && included('Standard logo'),
      ];
    } else {
      rows = [[`${PACKAGES[d.plan].name} package`, aed(prices[d.plan])], ...PACKAGES[d.plan].items.filter((i) => i !== '2 characters').map(included)];
    }
    if (choice.video) {
      const extra = d.characters - INCLUDED_CHARACTERS;
      rows.push(included(characterCount(Math.min(d.characters, INCLUDED_CHARACTERS))));
      if (extra > 0) rows.push([`Extra characters × ${extra}`, aed(extra * prices.extraCharacter)]);
    }
    if (isExpress(d.neededBy)) rows.push(['Express delivery', aed(prices.express)]);
    rows = rows.filter(Boolean);
    return html`${rows.map(([label, amount]) => html`<li><span>${label}</span><b>${amount}</b></li>`)}
      ${!rows.length && html`<li><span>Choose at least one service.</span></li>`}`;
  };

  let planShown = d.plan;
  function update() {
    // A standard logo comes with a video, so it goes when the video does.
    const standard = form.querySelector('[name=logo][value=normal]');
    standard.disabled = !form.elements.video.checked;
    if (standard.disabled && standard.checked) form.querySelector('[name=logo][value=none]').checked = true;
    read();
    saveDraft({ ...d, step });
    const choice = chosen();
    const q = price();
    const own = d.plan === 'custom';
    $('[data-own]').hidden = !own;
    $('[data-fixed]').hidden = own;
    $('[data-customise]').hidden = own;
    $('[data-config-title]').textContent = own ? 'Customise your package' : 'Your package includes';
    $('[data-included]').innerHTML = String(html`${PACKAGES[d.plan].items.map((i) => html`<li>${i}</li>`)}`);
    $('[data-people]').hidden = !choice.video;
    $('[data-characters]').textContent = d.characters;
    $('[data-count="-1"]').disabled = d.characters <= 1;
    $('[data-count="1"]').disabled = d.characters >= MAX_CHARACTERS;
    $('[data-files-title]').textContent = choice.video || choice.image ? 'Reference photos and logo' : 'Your current logo or ideas';
    if (own && planShown !== d.plan && !reducedMotion()) {
      gsap.fromTo($('[data-own]'), { height: 0, opacity: 0 }, { height: 'auto', opacity: 1, duration: 0.4, ease: 'power2.out', clearProps: 'height,opacity' });
    }
    planShown = d.plan;
    logoBubble.settle();
    const rows = String(summaryRows());
    page.querySelector('.osum [data-lines]').innerHTML = rows;
    bar.querySelector('[data-lines]').innerHTML = rows;
    const saving = d.plan === 'package3' ? luxurySaving(prices) : 0;
    $('[data-saving]').hidden = !saving;
    $('[data-saving]').textContent = `You save ${aed(saving)}`;
    countTo($('[data-total]'), q.total, aed);
    countTo(bar.querySelector('[data-total]'), q.total, aed);
    $('[data-said]').textContent = aed(q.total);
    buttons();
  }

  // ---------- Reference photos ----------
  const thumbs = $('[data-thumbs]');
  function paintFiles() {
    thumbs.innerHTML = String(html`${files().map((f) => html`
      <li class="ref-file is-${f.status}" data-id="${f.id}">
        ${f.url ? html`<img src="${f.url}" alt="">` : html`<span class="ref-blank">${icon('M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4')}</span>`}
        <div>
          <span class="ref-name">${f.name}</span>
          ${f.status === 'uploading' && html`<progress max="100" value="${Math.round(f.progress)}" aria-label="Upload progress"></progress>`}
          ${f.status === 'done' && html`<small>${megabytes(f.size)}</small>`}
          ${f.status === 'error' && html`<small class="field-error">${f.error}</small>`}
        </div>
        <span class="ref-actions">
          ${f.status === 'error' && f.file && html`<button type="button" class="orb mini" data-retry>Retry</button>`}
          <button type="button" class="orb mini" data-replace>Replace</button>
          <button type="button" class="orb mini" data-remove>Remove</button>
        </span>
      </li>`)}`);
  }
  openFiles(me?.id ?? null, saved.files, () => {
    paintFiles();
    saveDraft({ files: savedFiles() });
    if (step === 3) review();
    buttons();
  });
  paintFiles();

  const picker = $('[data-picker]');
  const replacer = $('[data-replacer]');
  let replacing = null;
  const take = (list, replace) => {
    if (!me) return toast('Sign in first to add photos.', true);
    const problems = addFiles([...list], uploadRules, replace);
    showError('files', problems[0] || '');
  };
  picker.addEventListener('change', () => { take(picker.files); picker.value = ''; });
  replacer.addEventListener('change', () => { take(replacer.files, replacing); replacer.value = ''; });
  const zone = $('[data-drop]');
  for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.add('is-over'); });
  for (const type of ['dragleave', 'drop']) zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.remove('is-over'); });
  zone.addEventListener('drop', (e) => take(e.dataTransfer.files));

  // ---------- Checking and moving on ----------
  function showError(name, message) {
    const el = $(`[data-error="${name}"]`);
    el.textContent = message;
    el.hidden = !message;
    if (form.elements[name] instanceof HTMLElement) form.elements[name].setAttribute('aria-invalid', String(Boolean(message)));
  }
  const WRONG = {
    name: () => !d.name.trim() && 'Enter your name.',
    phone: () => !phoneOk(d.phone) && 'Enter a valid mobile number, for example 050 123 4567.',
    occasion: () => !d.occasion && 'Choose the occasion.',
    neededBy: () => deliveryProblem(d.neededBy),
    names: () => !d.names.trim() && 'Tell us the names and wording to include.',
    files: () => files().some((f) => f.status === 'error') && 'Retry or remove the photo that did not upload.',
  };
  /** The first step that still needs something, or 4 when everything is there. */
  const firstGap = () => (!price().total ? 1 : Object.values(WRONG).some((check) => check()) ? 2 : 4);

  function validate(which) {
    if (which === 1) {
      if (price().total) return true;
      toast('Choose at least one service.', true);
      return false;
    }
    let first = null;
    for (const [name, check] of Object.entries(WRONG)) {
      const message = check() || '';
      showError(name, message);
      if (message) first ||= name;
    }
    if (first) {
      const el = form.elements[first]?.[0] || form.elements[first] || $('[data-browse]');
      el?.focus({ preventScroll: true });
      glideTo($(`[data-error="${first}"]`).closest('.group'));
    }
    return !first;
  }

  let sending = false;
  function buttons() {
    const label = step === 1 ? 'Continue to personalisation' : step === 2 ? 'Continue to review' : me ? 'Submit order request' : 'Sign in and submit';
    const blocked = sending || !price().total || (step === 3 && files().some((f) => f.status === 'uploading'));
    for (const button of [$('.osum-cta'), bar.querySelector('[data-next]')]) {
      button.disabled = blocked;
      button.classList.toggle('is-busy', sending);
      const short = button.closest('#orderbar') ? (step === 3 ? (me ? 'Submit' : 'Sign in and submit') : 'Continue') : label;
      button.textContent = sending ? 'Sending your request…' : short;
    }
  }

  function review() {
    const choice = chosen();
    const q = price();
    const part = (title, to, body) => html`
      <section class="review">
        <header><h3>${title}</h3><button type="button" class="orb mini" data-go="${to}" aria-label="Edit ${title}">Edit</button></header>
        ${body}
      </section>`;
    const facts = (list) => html`<dl>${list.filter(Boolean).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
    $('[data-review]').innerHTML = String(html`
      ${part('Your package', 1, html`
        <div class="review-pkg"><img src="/assets/${PACKAGES[d.plan].art}" alt="">
          ${facts([['Package', PACKAGES[d.plan].name], choice.video && ['Characters', String(choice.characters)]])}</div>
        <ul class="review-lines">${summaryRows()}</ul>
        <p class="review-total"><span>Estimated total</span><b>${aed(q.total)}</b></p>`)}
      ${part('Contact details', 2, facts([['Full name', d.name], ['Mobile number', d.phone]]))}
      ${part('Occasion details', 2, facts([['Occasion', d.occasion], ['Delivery date', d.neededBy]]))}
      ${part('Design brief', 2, html`${d.colours.length > 0 && html`
        <p class="review-brief"><small>Preferred colours</small></p>
        <ul class="colour-row">${d.colours.map((hex) => html`<li><span class="swatch" style="background:${hex}"></span><bdi>${hex}</bdi></li>`)}</ul>`}${BRIEF.filter(([key]) => d[key].trim()).map(([key, label]) => html`
        <p class="review-brief"><small>${label}</small><span>${d[key]}</span></p>`)}`)}
      ${part('Reference images', 2, files().length
        ? html`<ul class="review-files">${files().map((f) => html`<li>${f.url && html`<img src="${f.url}" alt="">`}<span>${f.name}</span></li>`)}</ul>`
        : html`<p>No files added.</p>`)}`);
  }

  // ---------- Steps ----------
  function show(to, { move = true } = {}) {
    read();
    // Nobody skips past something that is missing.
    const next = Math.min(to, firstGap() === 4 ? 3 : firstGap());
    const forward = next >= step;
    step = next;
    saveDraft({ ...d, step });
    page.querySelectorAll('.wiz-step').forEach((el) => { el.hidden = Number(el.dataset.step) !== step; });
    $('[data-pkgs]').hidden = step !== 1;
    palette.close();
    const gap = firstGap();
    stepsNav.querySelectorAll('.step').forEach((button) => {
      const n = Number(button.dataset.go);
      const done = n < step;
      button.classList.toggle('is-done', done);
      button.querySelector('.step-no').innerHTML = done ? String(icon('M5 12.500l4.500 4.500L19 7.500')) : n;
      button.disabled = n > step && n > gap;
      if (n === step) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    if (step === 3) review();
    update();
    stepBubble.settle();
    if (!move) return;
    const panel = $(`[data-step="${step}"]`);
    if (step === 1 && !reducedMotion()) gsap.fromTo($('[data-pkgs]'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, clearProps: 'opacity,transform' });
    if (!reducedMotion()) gsap.fromTo(panel, { opacity: 0, x: forward ? 26 : -26 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power3.out', clearProps: 'opacity,transform' });
    panel.querySelector('h2').focus({ preventScroll: true });
    if (stepsNav.getBoundingClientRect().top < 0 || panel.getBoundingClientRect().top < 0) glideTo(stepsNav);
  }

  // ---------- Sending ----------
  let stopDust = () => {};
  function confirmed(created) {
    stopDust();
    bar.remove();
    document.body.classList.remove('has-orderbar', 'bar-open');
    root.innerHTML = String(html`
      <section class="section done">
        <div class="done-bloom" aria-hidden="true" data-dust="emblem">
          <img src="/assets/services/${d.plan === 'custom' ? 'essential' : PACKAGES[d.plan].name.toLowerCase()}.webp" alt="">
          ${Array.from({ length: 14 }, (_, i) => html`<i style="--a:${i * 26}deg;--r:${90 + (i % 3) * 26}px;--t:${(i % 5) * 0.08}s"></i>`)}
        </div>
        <h1 tabindex="-1">Your Story Begins Here</h1>
        ${divider}
        <p>Your order request has been received. We’ll notify you once it has been reviewed.</p>
        <p class="done-number"><span>Order reference</span><b dir="ltr">${created.number}</b></p>
        <div class="wiz-actions">
          <a class="orb how-cta" href="/orders">View my order</a>
          <a class="orb how-cta" href="/">Back to home</a>
        </div>
      </section>`);
    jumpToTop();
    root.querySelector('h1').focus({ preventScroll: true });
    stopDust = startPageDust(root.querySelector('.done'));
  }

  function submit() {
    if (!user()) return needSignIn('/order');
    if (sending) return;
    if (firstGap() !== 4) {
      show(firstGap());
      if (firstGap() === 2) validate(2);
      return;
    }
    sending = true;
    buttons();
    api('/orders', {
      method: 'POST',
      body: { ...chosen(), name: d.name, phone: d.phone, occasion: d.occasion, neededBy: d.neededBy, brief: composeBrief(d), colours: d.colours, references: uploadedKeys() },
    }).then(({ order: created }) => {
      sessionStorage.removeItem(DRAFT);
      clearFiles();
      // If the visitor has already moved on, the notification tells them.
      if (page.isConnected) confirmed(created);
      else toast(`Request ${created.number} sent. We will notify you when it is approved.`);
    }).catch((error) => {
      sending = false;
      // A photo the server no longer has has to be added again.
      if (/upload/i.test(error.message)) clearFiles();
      toast(error.message, true);
      if (page.isConnected) { paintFiles(); buttons(); }
    });
  }

  // ---------- Events ----------
  form.addEventListener('input', (e) => {
    if (e.target.type === 'file') return;
    update();
    if (e.target.name && $(`[data-error="${e.target.name}"]:not([hidden])`) && !WRONG[e.target.name]()) showError(e.target.name, '');
    // What can be skipped to depends on what is filled in.
    const gap = firstGap();
    stepsNav.querySelectorAll('.step').forEach((b) => { b.disabled = Number(b.dataset.go) > step && Number(b.dataset.go) > gap; });
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  const click = (e) => {
    const target = e.target.closest('button');
    if (!target || target.disabled) return;
    const { count, go: to } = target.dataset;
    const id = Number(target.closest('.ref-file')?.dataset.id);
    if (count) {
      d.characters = Math.min(MAX_CHARACTERS, Math.max(1, d.characters + Number(count)));
      update();
    } else if (to) show(Number(to));
    else if ('customise' in target.dataset) {
      const p = PACKAGES[d.plan];
      form.querySelector('[name=plan][value=custom]').checked = true;
      form.elements.video.checked = true;
      form.elements.image.checked = p.card;
      form.querySelector(`[name=logo][value=${p.logo}]`).checked = true;
      update();
    }
    else if ('next' in target.dataset) {
      if (step === 3) submit();
      else { read(); if (validate(step)) show(step + 1); }
    } else if ('browse' in target.dataset) picker.click();
    else if ('signIn' in target.dataset) { saveDraft({ ...d, step }); needSignIn('/order'); }
    else if ('retry' in target.dataset) retryFile(id);
    else if ('remove' in target.dataset) removeFile(id);
    else if ('replace' in target.dataset) { replacing = id; replacer.click(); }
    else if (target.classList.contains('bar-total')) {
      const sheet = bar.querySelector('.bar-sheet');
      sheet.hidden = !sheet.hidden;
      document.body.classList.toggle('bar-open', !sheet.hidden);
      target.setAttribute('aria-expanded', String(!sheet.hidden));
      target.querySelector('.bar-more').textContent = sheet.hidden ? 'View summary' : 'Hide summary';
    }
  };
  page.addEventListener('click', click);
  bar.addEventListener('click', click);
  // The bar makes way for the keyboard.
  const typing = (e) => bar.classList.toggle('is-away', e.type === 'focusin' && e.target.matches('input:not([type=radio],[type=checkbox]), textarea'));
  form.addEventListener('focusin', typing);
  form.addEventListener('focusout', typing);

  d.characters = Math.min(MAX_CHARACTERS, Math.max(1, Number(d.characters) || INCLUDED_CHARACTERS));
  const wanted = d.step;
  update();
  show(wanted, { move: false });
  stopDust = startPageDust(page, { rich: 1.5 });
  // The emblems settle into their frames as the page arrives.
  if (!reducedMotion()) gsap.from(page.querySelectorAll('.pkg-art'), { opacity: 0, scale: 0.85, duration: 0.6, stagger: 0.09, ease: 'power3.out', clearProps: 'opacity,transform' });

  return () => {
    stopDust();
    palette.destroy();
    if (viewer.open) viewer.close();
    holdScroll(false);
    bar.remove();
    document.body.classList.remove('has-orderbar', 'bar-open');
    openFiles(me?.id ?? null, null, () => saveDraft({ files: savedFiles() }));
  };
}

/** Buying a ready-made design: confirm details, then go to Ziina. */
export function buy(root, [id]) {
  const product = state.site.products.find((p) => p.id === Number(id));
  if (!product) {
    root.innerHTML = String(html`<section class="section narrow"><h1>Design not available</h1><a class="btn" href="/shop">See ready-made designs</a></section>`);
    return;
  }
  if (!user()) return needSignIn(`/buy/${id}`);
  const me = user();
  root.innerHTML = String(html`
    <section class="section">
      <h1>${product.title}</h1>
      <div class="checkout">
        <figure class="frame">${media(product.media, product.title, { autoplay: true })}</figure>
        <form class="glass card">
          <p>${product.description}</p>
          <p class="price-big">${aed(product.price)}</p>
          <div class="fields">
            <label>Your name<input name="name" required maxlength="80" value="${me.name}"></label>
            <label>Mobile number<input name="phone" type="tel" required placeholder="050 123 4567" value="${me.phone || ''}"></label>
            <label class="wide">Names or date to add (optional)<textarea name="brief" rows="3" maxlength="500"></textarea></label>
          </div>
          <button class="btn wide">Pay with Ziina</button>
        </form>
      </div>
    </section>`);
  const form = root.querySelector('form');
  let created;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(form.querySelector('button'), async () => {
      created ||= (await api('/purchases', { method: 'POST', body: { productId: product.id, ...Object.fromEntries(new FormData(form)) } })).order;
      try {
        const { url } = await api(`/orders/${created.id}/pay`, { method: 'POST' });
        location.assign(url);
      } catch (error) {
        toast(error.message, true);
        go('/orders');
      }
    });
  });
}
