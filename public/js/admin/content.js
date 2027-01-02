// Products, portfolio, hero slides and FAQs.
import { html, api, toast, aed, media, lightbox, uploadFile, refreshSite, busy, isVideo, state } from '../core.js';
import { t } from '../i18n.js';

const FORMS = {
  slides: { one: 'slide', media: true, fields: [['word', 'Word', 'input', 24], ['subtitle', 'Line under the word (optional)', 'textarea', 200]] },
  recent: { one: 'design', media: true, states: true, category: true, featured: true, sortable: true, gallery: 'Shown in the Recent Work carousel on the home page.',
    fields: [['title', 'Title', 'input', 120], ['description', 'Short description (optional)', 'textarea', 200]] },
  custom: { one: 'design', media: true, states: true, category: true, featured: true, sortable: true, gallery: 'Shown under Customized Designs on the Designs page.',
    fields: [['title', 'Title', 'input', 120], ['description', 'Short description (optional)', 'textarea', 200]] },
  products: { one: 'product', media: true, price: true, states: true, category: true, featured: true, sortable: true,
    fields: [['title', 'Name', 'input', 120], ['description', 'Description', 'textarea', 500]] },
  faqs: { one: 'question', states: true, sortable: true,
    fields: [['question', 'Question', 'input', 200], ['answer', 'Answer', 'textarea', 2000], ['topic', 'Category, shown as a tab (optional)', 'input', 24]] },
};
const STATES = [['draft', 'Draft'], ['published', 'Published'], ['unpublished', 'Unpublished'], ['archived', 'Archived']];
const TYPES = [['', 'Not set'], ['video', 'Animated video'], ['invitation', 'Digital invitation'], ['image', 'Digital image']];
const options = (list, chosen) => list.map(([v, l]) => html`<option value="${v}" ${v === chosen ? 'selected' : ''}>${l}</option>`);

/** Resolve to an error message if the chosen picture or video is not 9:16. */
function checkShape(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = file.type.startsWith('video/');
    const el = document.createElement(video ? 'video' : 'img');
    const finish = (message) => { URL.revokeObjectURL(url); resolve(message); };
    el.addEventListener(video ? 'loadedmetadata' : 'load', () => {
      const w = el.videoWidth || el.naturalWidth;
      const h = el.videoHeight || el.naturalHeight;
      finish(Math.abs(w / h - 9 / 16) > 0.02 ? `That file is ${w}×${h}. Use a 9:16 file, such as 1080×1920.` : '');
    });
    el.addEventListener('error', () => finish('')); // this browser cannot read it; the server still checks the type
    el.src = url;
  });
}

const view = {}; // list or gallery, and the filter, kept while you move around

export async function contentPage(body, kind, reload) {
  const spec = FORMS[kind];
  const { items } = await api(`/admin/content/${kind}`);
  const look = (view[kind] ||= { gallery: false, state: 'current', q: '' });
  const categories = [['', 'None'], ...state.site.occasions.map((o) => [o, o])];
  const name = (item) => item.word || item.title || item.question;

  const form = (item) => html`
    <form class="editor" data-id="${item?.id || ''}">
      <div class="fields">
        ${spec.fields.map(([key, label, tag, max]) => tag === 'textarea'
          ? html`<label class="wide">${label}<textarea name="${key}" rows="3" maxlength="${max}">${item?.[key]}</textarea></label>`
          : html`<label class="wide">${label}<input name="${key}" maxlength="${max}" ${key === 'topic' ? '' : 'required'} value="${item?.[key]}"></label>`)}
        ${spec.price && html`
          <label>Price in AED<input name="price" type="number" min="2" step="1" required value="${item?.price}"></label>
          <label>Sale price in AED (0 for none)<input name="promo_price" type="number" min="0" step="1" value="${item?.promo_price || 0}"></label>
          <label>Type<select name="type">${options(TYPES, item?.type || '')}</select></label>
          <label class="wide">Details the customer should send (optional)<input name="needs" maxlength="200" value="${item?.needs}"></label>`}
        ${spec.category && html`<label>Event category<select name="category">${options(categories, item?.category || '')}</select></label>`}
        ${spec.states && html`<label>Status<select name="state">${options(STATES, item?.state || 'published')}</select></label>`}
        ${!spec.sortable && html`<label>Position (lowest first)<input name="sort" type="number" step="1" value="${item?.sort ?? items.length}"></label>`}
        ${spec.media && html`<label class="wide">${item ? 'Replace preview' : 'Preview'} (9:16 image or video)<input name="media" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" ${item ? '' : 'required'}></label>`}
        ${spec.price && html`<label class="wide">File the buyer downloads ${item?.delivery_name ? `(now: ${item.delivery_name})` : '(optional)'}<input name="delivery" type="file"></label>`}
        ${spec.featured && html`<label class="check"><input type="checkbox" name="featured" ${item?.featured ? 'checked' : ''}> Featured, shown first</label>`}
        ${!spec.states && html`<label class="check"><input type="checkbox" name="active" ${item?.active === 0 ? '' : 'checked'}> Show on the site</label>`}
      </div>
      ${spec.gallery && html`<p>Only add a customer’s design with their permission.</p>`}
      <div class="actions">
        <button class="btn small">${item ? 'Save changes' : `Add ${spec.one}`}</button>
        ${item && kind === 'products' && html`<button type="button" class="btn small light" data-copy>Duplicate</button>`}
        ${item?.media && html`<button type="button" class="btn small light" data-see>Preview</button>`}
        ${item && html`<button type="button" class="btn small danger" data-delete>Delete</button>`}
      </div>
    </form>`;

  body.innerHTML = String(html`
    ${spec.gallery && html`<p class="adm-hint">${spec.gallery}</p>`}
    ${spec.price && html`<p class="adm-hint">Sold on the Designs page under Pre-made Designs. These are the only designs with a price.</p>`}
    <details class="glass card"><summary>Add a ${spec.one}</summary>${form(null)}</details>
    <div class="adm-filter">
      <input type="search" data-q value="${look.q}" placeholder="Search" aria-label="Search">
      ${spec.states && html`<select data-state aria-label="Status">${options([['current', 'All but archived'], ...STATES], look.state)}</select>`}
      ${spec.media && html`<button type="button" class="btn small light" data-gallery></button>`}
    </div>
    <p data-none class="adm-panel adm-empty" hidden>Nothing to show.</p>
    <div data-items>
      ${items.map((item) => html`
        <div class="adm-row" data-item="${item.id}">
        <details class="glass card item">
          <summary>
            ${item.media && html`<span class="thumb">${media(item.media, '')}</span>`}
            <span class="adm-item">
              <b translate="no">${name(item)}</b>
              <small>
                ${spec.price && html`<span>${aed(item.price)}</span>`}
                ${item.promo_price > 0 && html`<span>${`Sale ${aed(item.promo_price)}`}</span>`}
                ${item.category && html`<span>${item.category}</span>`}
                ${item.sold !== undefined && html`<span>${`${item.sold} sold, ${aed(item.revenue)}`}</span>`}
                ${item.featured ? html`<span>Featured</span>` : ''}
                ${spec.states ? html`<span class="status ${item.state === 'published' ? 'completed' : 'pending'}">${STATES.find(([v]) => v === item.state)?.[1]}</span>`
                  : !item.active && html`<span class="status pending">Hidden</span>`}
              </small>
            </span>
          </summary>
          ${form(item)}
        </details>
        ${spec.sortable && html`<div class="adm-move">
          <button type="button" data-move="-1" aria-label="${`Move ${name(item)} up`}">↑</button>
          <button type="button" data-move="1" aria-label="${`Move ${name(item)} down`}">↓</button></div>`}
        </div>`)}
    </div>`);

  const list = body.querySelector('[data-items]');
  const show = () => {
    const needle = look.q.trim().toLowerCase();
    let shown = 0;
    for (const el of list.children) {
      const item = items.find((x) => x.id === Number(el.dataset.item));
      el.hidden = (spec.states && (look.state === 'current' ? item.state === 'archived' : item.state !== look.state))
        || (needle && !`${name(item)} ${item.category || item.topic || ''}`.toLowerCase().includes(needle));
      if (!el.hidden) shown += 1;
    }
    body.querySelector('[data-none]').hidden = shown > 0;
    list.classList.toggle('adm-gallery', look.gallery);
    const toggle = body.querySelector('[data-gallery]');
    if (toggle) toggle.textContent = look.gallery ? 'List view' : 'Gallery view';
  };
  body.querySelector('[data-q]').addEventListener('input', (e) => { look.q = e.target.value; show(); });
  body.querySelector('[data-state]')?.addEventListener('change', (e) => { look.state = e.target.value; show(); });
  body.querySelector('[data-gallery]')?.addEventListener('click', () => { look.gallery = !look.gallery; show(); });
  show();

  const done = async (message) => {
    await refreshSite();
    toast(message);
    reload();
  };
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-move]');
    if (!button) return;
    const row = button.closest('[data-item]');
    // Swap with the nearest item on screen, then save the whole order.
    let other = row;
    do other = button.dataset.move === '-1' ? other.previousElementSibling : other.nextElementSibling;
    while (other?.hidden);
    if (!other) return;
    const ids = items.map((x) => x.id);
    const a = ids.indexOf(Number(row.dataset.item));
    const b = ids.indexOf(Number(other.dataset.item));
    [ids[a], ids[b]] = [ids[b], ids[a]];
    busy(button, async () => {
      await api(`/admin/content/${kind}/order`, { method: 'POST', body: { ids } });
      await done('Order saved.');
    });
  });

  body.querySelectorAll('form').forEach((el) => {
    const { id } = el.dataset;
    const item = items.find((x) => x.id === Number(id));
    el.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(el.querySelector('.actions button'), async () => {
        const data = Object.fromEntries([...new FormData(el)].filter(([, value]) => typeof value === 'string'));
        for (const box of ['active', 'featured']) if (el.elements[box]) data[box] = el.elements[box].checked;
        // A new item goes to the end of the list.
        if (!id && spec.sortable) data.sort = items.length;
        const download = el.elements.delivery?.files[0];
        const file = el.elements.media?.files[0];
        const problem = file && await checkShape(file);
        if (problem) throw new Error(problem);
        if (file && isVideo(file.name)) toast('Uploading video…');
        else if (file || download) toast('Uploading…');
        if (file) data.mediaKey = await uploadFile(file, 'media');
        if (download) data.deliveryKey = await uploadFile(download, 'delivery');
        await api(`/admin/content/${kind}${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: data });
        await done('Saved.');
      });
    });
    el.querySelector('[data-see]')?.addEventListener('click', () => lightbox(item.media, name(item)));
    el.querySelector('[data-copy]')?.addEventListener('click', (event) => busy(event.target, async () => {
      await api(`/admin/content/${kind}/${id}/duplicate`, { method: 'POST', body: {} });
      await done('Copied as a draft.');
    }));
    el.querySelector('[data-delete]')?.addEventListener('click', (event) => {
      if (!confirm(t(`Delete this ${spec.one}? This cannot be undone.`))) return;
      busy(event.target, async () => {
        await api(`/admin/content/${kind}/${id}`, { method: 'DELETE' });
        await done('Deleted.');
      });
    });
  });
}
