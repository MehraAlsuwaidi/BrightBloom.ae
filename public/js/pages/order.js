import { html, state, user, api, busy, toast, go, aed, needSignIn, media, uploadFile } from '../core.js';
import { quote, MAX_CHARACTERS } from '../pricing.js';
import { countTo } from '../motion.js';

const DRAFT = 'bb_draft';
const loadDraft = () => JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
/** Carry a choice made elsewhere to the order form, keeping any details already typed. */
export const chooseService = (choice) => sessionStorage.setItem(DRAFT, JSON.stringify({ ...loadDraft(), ...choice }));

export function order(root) {
  const { prices, occasions } = state.site;
  const me = user();
  const draft = { plan: 'package1', characters: 2, logo: 'normal', image: false, video: true, ...loadDraft() };

  const plan = (value, title, items, price) => html`
    <label class="plan">
      <input type="radio" name="plan" value="${value}" ${draft.plan === value ? 'checked' : ''}>
      <span class="plan-body">
        <b>${title}</b><strong>${price}</strong>
        <ul>${items.map((i) => html`<li>${i}</li>`)}</ul>
      </span>
    </label>`;

  root.innerHTML = String(html`
    <section class="section">
      <h1>New order request</h1>
      <p class="lead">Build your order and watch the price. Nothing is paid until we approve it.</p>
      <form class="order" novalidate>
        <div class="order-form">
          <fieldset class="glass card">
            <legend>Package</legend>
            <div class="plans">
              ${plan('package1', 'Essential', ['Personalised video', '2 characters', 'Standard logo'], aed(prices.package1))}
              ${plan('package2', 'Signature', ['Personalised video', '2 characters', 'Standard logo', 'Standard digital card'], aed(prices.package2))}
              ${plan('package3', 'Luxury', ['Personalised video', '2 characters', 'Custom logo design', 'Standard digital card'], aed(prices.package3))}
              ${plan('custom', 'Custom', ['Choose your own services'], `From ${aed(Math.min(prices.customBase, prices.image, prices.customLogo))}`)}
            </div>
          </fieldset>

          <fieldset class="glass card" data-people>
            <legend>Characters</legend>
            <div class="stepper">
              <button type="button" class="round" data-count="-1" aria-label="Fewer characters">−</button>
              <output name="characters" aria-live="polite">${draft.characters}</output>
              <button type="button" class="round" data-count="1" aria-label="More characters">+</button>
              <p>2 are included. Each extra character is ${aed(prices.extraCharacter)}.</p>
            </div>
          </fieldset>

          <fieldset class="glass card" data-custom>
            <legend>Services</legend>
            <div class="options">
              <label class="option"><input type="checkbox" name="video" ${draft.video !== false ? 'checked' : ''}><span>Personalised video</span><em>${aed(prices.customBase)}</em></label>
              ${[['none', 'No logo', ''], ['normal', 'Standard logo', 'Included with video'], ['custom', 'Custom logo', `+ ${aed(prices.customLogo)}`]].map(([v, label, cost]) => html`
                <label class="option"><input type="radio" name="logo" value="${v}" ${draft.logo === v ? 'checked' : ''}><span>${label}</span><em>${cost}</em></label>`)}
              <label class="option"><input type="checkbox" name="image" ${draft.image ? 'checked' : ''}><span>Personalised digital card</span><em>+ ${aed(prices.image)}</em></label>
            </div>
          </fieldset>

          <fieldset class="glass card">
            <legend>Your details</legend>
            <div class="fields">
              <label>Your name<input name="name" autocomplete="name" required maxlength="80" value="${draft.name || me?.name || ''}"></label>
              <label>Mobile number<input name="phone" type="tel" autocomplete="tel" required placeholder="050 123 4567" value="${draft.phone || me?.phone || ''}"></label>
              <label>Occasion<select name="occasion" required><option value="">Choose one</option>
                ${occasions.map((o) => html`<option value="${o}" ${draft.occasion === o ? 'selected' : ''}>${o}</option>`)}</select></label>
              <label>Needed by (optional)<input name="neededBy" type="date" min="${new Date().toISOString().slice(0, 10)}" value="${draft.neededBy || ''}"></label>
              <label class="wide">What should your design say and show?<textarea name="brief" rows="5" required maxlength="2000" placeholder="Names, date, place, colours and the story you want.">${draft.brief || ''}</textarea></label>
              <label class="wide">Photos of the characters or your logo (up to 6)<input name="references" type="file" multiple accept="image/jpeg,image/png,image/webp">${!me && html`<small>Sign in first to attach photos.</small>`}</label>
            </div>
          </fieldset>
        </div>

        <aside class="calc" aria-label="Price calculator">
          <h2>Your price</h2>
          <ul data-lines></ul>
          <div class="total"><span>Total</span><output data-total aria-live="polite"></output></div>
          <button class="btn blush wide">${me ? 'Submit order' : 'Sign in and submit'}</button>
          <p>You pay with Ziina after we approve the request.</p>
        </aside>
      </form>
    </section>`);

  const form = root.querySelector('form');
  let characters = draft.characters;
  const read = () => {
    const data = new FormData(form);
    return {
      plan: data.get('plan'), characters, logo: data.get('logo') || 'normal', image: data.has('image'), video: data.has('video'),
      name: data.get('name'), phone: data.get('phone'), occasion: data.get('occasion'),
      neededBy: data.get('neededBy'), brief: data.get('brief'),
    };
  };

  const update = () => {
    // A standard logo comes with a video, so it goes when the video does.
    const standard = form.querySelector('[name=logo][value=normal]');
    standard.disabled = !form.elements.video.checked;
    if (standard.disabled && standard.checked) form.querySelector('[name=logo][value=none]').checked = true;
    const values = read();
    sessionStorage.setItem(DRAFT, JSON.stringify(values));
    form.querySelector('[data-custom]').hidden = values.plan !== 'custom';
    form.querySelector('[data-people]').hidden = values.plan === 'custom' && !values.video;
    form.querySelector('[name=characters]').value = characters;
    let price;
    try {
      price = quote(values, prices);
    } catch (error) {
      price = { lines: [{ label: error.message }], total: 0 };
    }
    form.querySelector('.calc .btn').disabled = !price.total;
    form.querySelector('[data-lines]').innerHTML = String(html`${price.lines.map((l) =>
      html`<li><span>${l.label}</span>${l.amount !== undefined && html`<b>${l.amount ? aed(l.amount) : 'Included'}</b>`}</li>`)}`);
    const total = form.querySelector('[data-total]');
    if (Number(total.dataset.value) !== price.total) {
      countTo(total, price.total, aed);
      total.classList.remove('bump');
      void total.offsetWidth;
      total.classList.add('bump');
    }
  };

  form.addEventListener('input', update);
  form.querySelectorAll('[data-count]').forEach((b) => b.addEventListener('click', () => {
    characters = Math.min(MAX_CHARACTERS, Math.max(1, characters + Number(b.dataset.count)));
    update();
  }));
  update();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!user()) return needSignIn('/order');
    if (!form.reportValidity()) return;
    const files = form.elements.references.files;
    if (files.length > 6) return toast('Choose up to 6 photos.', true);
    const values = read();
    busy(form.querySelector('.calc .btn'), async () => {
      const references = [];
      for (const file of files) {
        toast(`Uploading ${file.name}…`);
        references.push(await uploadFile(file, 'reference'));
      }
      const { order: created } = await api('/orders', { method: 'POST', body: { ...values, references } });
      sessionStorage.removeItem(DRAFT);
      toast(`Request ${created.number} sent. We will notify you when it is approved.`);
      go('/orders');
    });
  });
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
