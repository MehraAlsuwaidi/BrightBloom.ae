// Packages, prices and the record of what changed. Orders already placed keep their own prices.
import { html, api, toast, aed, when, busy, refreshSite } from '../core.js';
import { t } from '../i18n.js';

const SERVICE_PRICES = {
  customBase: 'Own package: video and 2 characters',
  extraCharacter: 'Each extra character',
  customLogo: 'Custom logo',
  image: 'Own package: custom digital card',
  express: 'Express delivery (under 30 days)',
};
const LOGOS = [['none', 'No logo'], ['normal', 'Standard logo'], ['custom', 'Custom logo']];

export async function pricingPage(body, reload) {
  const { prices, packages, history } = await api('/admin/pricing');
  const number = (name, label, value, min = 0, max = 100000) =>
    html`<label>${label}<input type="number" name="${name}" min="${min}" max="${max}" step="1" required value="${value}"></label>`;

  body.innerHTML = String(html`
    <form data-pricing>
      ${Object.entries(packages).map(([key, p]) => html`
        <fieldset class="adm-panel adm-package" data-package="${key}">
          <legend translate="no">${p.name}</legend>
          <div class="fields">
            <label>Package name<input name="name" maxlength="40" required value="${p.name}"></label>
            ${number('price', 'Price in AED', prices[key], 2)}
            ${number('discount', 'Discount in AED', p.discount)}
            <label class="wide">Description (optional)<input name="description" maxlength="200" value="${p.description}"></label>
            <label class="wide">What it includes, one per line<textarea name="items" rows="4" required>${p.items.join('\n')}</textarea></label>
            ${number('characters', 'Characters included', p.characters, 1, 10)}
            <label>Logo included<select name="logo">${LOGOS.map(([v, l]) => html`<option value="${v}" ${p.logo === v ? 'selected' : ''}>${l}</option>`)}</select></label>
            ${number('sort', 'Position (lowest first)', p.sort, 0, 99)}
            <label class="check"><input type="checkbox" name="card" ${p.card ? 'checked' : ''}> Includes a digital card</label>
            <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> On sale</label>
          </div>
        </fieldset>`)}
      <fieldset class="adm-panel adm-package">
        <legend>Services and surcharges, in AED</legend>
        <div class="fields">${Object.entries(SERVICE_PRICES).map(([k, l]) => number(k, l, prices[k]))}</div>
      </fieldset>
      <p>Changes apply to new orders and quotations. Orders already placed keep their prices.</p>
      <button class="btn small">Save prices and packages</button>
    </form>
    <section class="adm-panel">
      <h2>Change history</h2>
      ${history.length ? html`<ul class="adm-list">${history.map((h) => html`
        <li><div><span><b translate="no">${h.name || h.email || h.phone || ''}</b><small translate="no" dir="ltr">${h.detail}</small></span><em>${when(h.created_at)}</em></div></li>`)}</ul>`
      : html`<p class="adm-empty">No price changes yet.</p>`}
    </section>`);

  const form = body.querySelector('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!confirm(t('Change the prices customers see from now on?'))) return;
    const next = { ...prices };
    for (const key of Object.keys(SERVICE_PRICES)) next[key] = form.elements[key].value;
    const list = {};
    form.querySelectorAll('[data-package]').forEach((set) => {
      const field = (name) => set.querySelector(`[name=${name}]`);
      next[set.dataset.package] = field('price').value;
      list[set.dataset.package] = {
        ...Object.fromEntries(['name', 'description', 'characters', 'logo', 'discount', 'sort'].map((n) => [n, field(n).value])),
        items: field('items').value.split('\n'),
        card: field('card').checked,
        active: field('active').checked,
      };
    });
    busy(form.querySelector('button'), async () => {
      const { changed } = await api('/admin/pricing', { method: 'PUT', body: { prices: next, packages: list } });
      await refreshSite();
      toast(changed ? 'Prices and packages saved.' : 'Nothing changed.');
      reload();
    });
  });
}
