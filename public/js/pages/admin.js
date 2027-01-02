import { html, state, user, api, busy, toast, go, aed, when, media, needSignIn, refreshSite, isVideo, uploadFile } from '../core.js';
import { t } from '../i18n.js';
import { swatchRow } from '../colour-picker.js';
import { showDate } from '../pricing.js';

const TABS = [
  ['dashboard', 'Dashboard'], ['orders', 'Orders'], ['works', 'Portfolio'], ['products', 'Products'],
  ['faqs', 'FAQs'], ['users', 'Accounts'], ['settings', 'Settings'],
];
let orderFilter = 'pending';
const reload = () => dispatchEvent(new Event('bb:route'));

export async function admin(root, [tab = 'dashboard']) {
  if (!user()) return needSignIn(`/admin/${tab}`);
  if (user().role !== 'admin') return go('/', { replace: true });
  root.innerHTML = String(html`
    <section class="section admin">
      <h1>Admin</h1>
      <nav class="chips" aria-label="Admin sections">
        ${TABS.map(([key, label]) => html`<a class="chip" href="/admin/${key}" ${key === tab ? html`aria-current="page"` : ''}>${label}</a>`)}
      </nav>
      <div data-body></div>
    </section>`);
  const body = root.querySelector('[data-body]');
  if (tab === 'dashboard') await dashboardTab(body);
  else if (tab === 'orders') await ordersTab(body);
  else if (tab === 'users') await usersTab(body);
  else if (tab === 'settings') settingsTab(body);
  else if (FORMS[tab]) await contentTab(body, tab);
}

// ---------- Dashboard ----------
async function dashboardTab(body) {
  const [{ orders }, { users }] = await Promise.all([api('/admin/orders'), api('/admin/users')]);
  const sales = orders.reduce((sum, o) => sum + o.payment.paid, 0);
  const tiles = [
    ...Object.entries(state.site.statuses).map(([key, label]) => [orders.filter((o) => o.status === key).length, label, key]),
    [aed(sales), 'Paid sales'], [users.length, 'Accounts'],
  ];
  body.innerHTML = String(html`<div class="status-tabs">
    ${tiles.map(([value, label, status]) => html`
      <a class="status-tab glass" href="${label === 'Accounts' ? '/admin/users' : '/admin/orders'}" ${status ? html`data-status="${status}"` : ''}>
        <strong>${value}</strong><span>${label}</span></a>`)}
  </div>`);
  body.querySelectorAll('[data-status]').forEach((a) => a.addEventListener('click', () => { orderFilter = a.dataset.status; }));
}

// ---------- Orders ----------
async function ordersTab(body) {
  const { orders } = await api('/admin/orders');
  const { statuses } = state.site;
  const draw = () => {
    const list = orders.filter((o) => o.status === orderFilter);
    body.innerHTML = String(html`
      <div class="status-tabs">
        ${Object.entries(statuses).map(([key, label]) => html`
          <button class="status-tab glass" data-tab="${key}" aria-pressed="${key === orderFilter}">
            <strong>${orders.filter((o) => o.status === key).length}</strong><span>${label}</span></button>`)}
      </div>
      ${!list.length && html`<p class="empty glass">No ${statuses[orderFilter].toLowerCase()} orders.</p>`}
      ${list.map((o) => html`
        <article class="glass card order-card" data-id="${o.id}">
          <header><h2 class="h3">${o.number}, ${o.details.title}</h2>
            <span class="status ${o.released ? 'completed' : o.payment.paid ? 'approved' : 'on_hold'}">${o.released ? 'Paid' : o.payment.paid ? 'Part paid' : 'Not paid'}</span></header>
          <dl class="facts">
            <div><dt>Ordered</dt><dd>${when(o.created_at)}</dd></div>
            <div><dt>Customer</dt><dd>${o.name}</dd></div>
            <div><dt>Mobile</dt><dd><a href="https://wa.me/${o.phone.slice(1)}" target="_blank" rel="noopener">${o.phone}</a></dd></div>
            <div><dt>Account</dt><dd>${o.account_email || o.account_phone}</dd></div>
            <div><dt>Total</dt><dd>${aed(o.total)}</dd></div>
            <div><dt>Received</dt><dd>${aed(o.payment.paid)}</dd></div>
            ${!o.released && html`<div><dt>Remaining</dt><dd>${aed(o.payment.remaining)}</dd></div>`}
            ${o.details.occasion && html`<div><dt>Occasion</dt><dd>${o.details.occasion}</dd></div>`}
            ${o.details.neededBy && html`<div><dt>Needed by</dt><dd dir="ltr">${showDate(o.details.neededBy)}</dd></div>`}
            ${o.details.characters && html`<div><dt>Characters</dt><dd>${o.details.characters}</dd></div>`}
          </dl>
          ${o.status === 'approved' && !o.payment.paid && o.kind !== 'product' && html`<p class="terms">${o.payment.express
            ? 'Not confirmed: waiting for 100% payment (express).' : 'Not confirmed: waiting for the 50% payment.'}</p>`}
          <p class="breakdown">${o.details.lines.map((l) => `${t(l.label)}: ${l.amount ? aed(l.amount) : t('included')}`).join(t(', '))}</p>
          ${o.details.colours?.length > 0 && html`
            <div role="group" aria-label="Preferred colours">${swatchRow(o.details.colours)}</div>`}
          ${o.details.brief && html`<p class="note">${o.details.brief}</p>`}
          <div class="actions">
            ${o.references.map((f) => html`<a class="chip" href="/api/files/${f.id}" download>Photo: ${f.name}</a>`)}
            ${o.deliveries.map((f) => html`<a class="chip" href="/api/files/${f.id}" download>Delivered: ${f.name}</a>`)}
          </div>
          <form class="manage">
            <label>Status<select name="status">${Object.entries(statuses).map(([k, v]) => html`<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`)}</select></label>
            <label class="grow">Message to customer<input name="note" value="${o.admin_note}" maxlength="1000"></label>
            <button class="btn small">Update order</button>
          </form>
          <div class="actions">
            <label class="btn small light file">Upload finished file<input type="file" data-deliver></label>
            ${!o.released && html`<button class="btn small light" data-paid="${o.payment.due || o.payment.remaining}">${`Mark ${aed(o.payment.due || o.payment.remaining)} as received`}</button>`}
          </div>
        </article>`)}`);

    body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { orderFilter = b.dataset.tab; draw(); }));
    body.querySelectorAll('article').forEach((card) => {
      const { id } = card.dataset;
      card.querySelector('form').addEventListener('submit', (event) => {
        event.preventDefault();
        busy(event.target.querySelector('button'), async () => {
          await api(`/admin/orders/${id}`, { method: 'PATCH', body: Object.fromEntries(new FormData(event.target)) });
          toast('Order updated. The customer was notified.');
          reload();
        });
      });
      card.querySelector('[data-deliver]').addEventListener('change', (event) => busy(null, async () => {
        toast('Uploading…');
        const key = await uploadFile(event.target.files[0], 'delivery');
        await api(`/admin/orders/${id}/delivery`, { method: 'POST', body: { key } });
        toast('File added to the order.');
        reload();
      }));
      card.querySelector('[data-paid]')?.addEventListener('click', (event) => {
        if (!confirm(t('Record this money as received? Do this only if it was paid to you outside Ziina.'))) return;
        busy(event.target, async () => { await api(`/admin/orders/${id}/paid`, { method: 'POST' }); reload(); });
      });
    });
  };
  draw();
}

// ---------- Portfolio, products, FAQs ----------
const FORMS = {
  works: { one: 'work', media: true, fields: [['title', 'Title', 'input', 120], ['description', 'Short description (optional)', 'textarea', 200]] },
  products: { one: 'product', media: true, price: true, fields: [['title', 'Name', 'input', 120], ['description', 'Description', 'textarea', 500]] },
  faqs: { one: 'question', fields: [['question', 'Question', 'input', 200], ['answer', 'Answer', 'textarea', 2000], ['topic', 'Tab name on the home page (optional)', 'input', 24]] },
};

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

async function contentTab(body, kind) {
  const spec = FORMS[kind];
  const { items } = await api(`/admin/content/${kind}`);
  const form = (item) => html`
    <form class="editor" data-id="${item?.id || ''}">
      <div class="fields">
        ${spec.fields.map(([name, label, tag, max]) => tag === 'textarea'
          ? html`<label class="wide">${label}<textarea name="${name}" rows="3" maxlength="${max}">${item?.[name]}</textarea></label>`
          : html`<label class="wide">${label}<input name="${name}" maxlength="${max}" required value="${item?.[name]}"></label>`)}
        ${spec.price && html`<label>Price in AED<input name="price" type="number" min="2" step="1" required value="${item?.price}"></label>`}
        <label>Position (lowest first)<input name="sort" type="number" step="1" value="${item?.sort ?? items.length}"></label>
        ${spec.media && html`<label class="wide">${item ? 'Replace preview' : 'Preview'} (9:16 image or video)<input name="media" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" ${item ? '' : 'required'}></label>`}
        ${spec.price && html`<label class="wide">File the buyer downloads ${item?.delivery_name ? `(now: ${item.delivery_name})` : '(optional)'}<input name="delivery" type="file"></label>`}
        <label class="check"><input type="checkbox" name="active" ${item?.active === 0 ? '' : 'checked'}> Show on the site</label>
      </div>
      <div class="actions">
        <button class="btn small">${item ? 'Save changes' : `Add ${spec.one}`}</button>
        ${item && html`<button type="button" class="btn small danger" data-delete>Delete</button>`}
      </div>
    </form>`;

  body.innerHTML = String(html`
    <details class="glass card"><summary>Add a ${spec.one}</summary>${form(null)}</details>
    ${items.map((item) => html`
      <details class="glass card item">
        <summary>
          ${item.media && html`<span class="thumb">${media(item.media, '')}</span>`}
          <span>${item.word || item.title || item.question}${spec.price && `, ${aed(item.price)}`}${item.active ? '' : ' (hidden)'}</span>
        </summary>
        ${form(item)}
      </details>`)}`);

  body.querySelectorAll('form').forEach((el) => {
    const { id } = el.dataset;
    el.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(el.querySelector('button'), async () => {
        const data = Object.fromEntries([...new FormData(el)].filter(([, value]) => typeof value === 'string'));
        data.active = el.elements.active.checked;
        const download = el.elements.delivery?.files[0];
        const file = el.elements.media?.files[0];
        const problem = file && await checkShape(file);
        if (problem) throw new Error(problem);
        if (file && isVideo(file.name)) toast('Uploading video…');
        else if (file || download) toast('Uploading…');
        if (file) data.mediaKey = await uploadFile(file, 'media');
        if (download) data.deliveryKey = await uploadFile(download, 'delivery');
        await api(`/admin/content/${kind}${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: data });
        await refreshSite();
        toast('Saved.');
        reload();
      });
    });
    el.querySelector('[data-delete]')?.addEventListener('click', (event) => {
      if (!confirm(t(`Delete this ${spec.one}? This cannot be undone.`))) return;
      busy(event.target, async () => {
        await api(`/admin/content/${kind}/${id}`, { method: 'DELETE' });
        await refreshSite();
        toast('Deleted.');
        reload();
      });
    });
  });
}

// ---------- Accounts ----------
async function usersTab(body) {
  const { users } = await api('/admin/users');
  body.innerHTML = String(html`
    <label class="search">Search accounts<input type="search" placeholder="Name, email or number"></label>
    <div class="glass card table-wrap"><table>
      <thead><tr><th>Name</th><th>Email or mobile</th><th>Joined</th><th>Orders</th><th>Role</th><th>Access</th></tr></thead>
      <tbody>${users.map((u) => html`
        <tr data-id="${u.id}">
          <td>${u.name || 'No name yet'}</td><td>${u.email || u.phone}</td><td>${when(u.created_at)}</td><td>${u.orders}</td>
          ${u.id === user().id ? html`<td>Admin (you)</td><td>Active</td>` : html`
            <td><select data-role aria-label="Role"><option value="customer" ${u.role === 'customer' ? 'selected' : ''}>Customer</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
            <td><button class="btn small ${u.blocked ? 'light' : 'danger'}" data-block="${!u.blocked}">${u.blocked ? 'Unblock' : 'Block'}</button>
              ${u.can_reset ? html`<button class="btn small light" data-reset>New password</button>` : ''}</td>`}
        </tr>`)}</tbody>
    </table></div>`);
  body.querySelector('[type=search]').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    body.querySelectorAll('tbody tr').forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q); });
  });
  const patch = (el, changes) => busy(el, async () => {
    await api(`/admin/users/${el.closest('tr').dataset.id}`, { method: 'PATCH', body: changes });
    toast('Account updated.');
    reload();
  });
  body.querySelectorAll('[data-role]').forEach((s) => s.addEventListener('change', () => {
    if (s.value === 'admin' && !confirm(t('Give this person full admin access?'))) return reload();
    patch(s, { role: s.value });
  }));
  body.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => {
    if (!confirm(t('Give this account a new temporary password?'))) return;
    busy(b, async () => {
      const { password } = await api(`/admin/users/${b.closest('tr').dataset.id}/password`, { method: 'POST' });
      prompt(t('Send this temporary password to the customer. It is shown only once.'), password);
    });
  }));
  body.querySelectorAll('[data-block]').forEach((b) => b.addEventListener('click', () => patch(b, { blocked: b.dataset.block === 'true' })));
}

// ---------- Settings ----------
const PRICE_LABELS = {
  package1: 'Essential package', package2: 'Signature package', package3: 'Luxury package',
  customBase: 'Own package: video and 2 characters', extraCharacter: 'Each extra character',
  customLogo: 'Custom logo', image: 'Own package: custom digital card',
  express: 'Express delivery (under 30 days)',
};

function settingsTab(body) {
  const { prices, whatsapp, instagram } = state.site;
  body.innerHTML = String(html`
    <form class="glass card" data-settings>
      <h2 class="h3">Prices in AED</h2>
      <div class="fields">
        ${Object.entries(PRICE_LABELS).map(([k, label]) => html`<label>${label}<input type="number" min="0" step="1" required name="${k}" value="${prices[k]}"></label>`)}
      </div>
      <h2 class="h3">Contact</h2>
      <div class="fields">
        <label>WhatsApp number<input name="whatsapp" type="tel" required value="+${whatsapp}"></label>
        <label>Instagram link<input name="instagram" type="url" required value="${instagram}"></label>
      </div>
      <button class="btn small">Save settings</button>
    </form>
    <form class="glass card" data-broadcast>
      <h2 class="h3">Send a notification to everyone</h2>
      <div class="fields">
        <label class="wide">Title<input name="title" required maxlength="120"></label>
        <label class="wide">Message<textarea name="body" rows="3" required maxlength="500"></textarea></label>
      </div>
      <button class="btn small">Send notification</button>
    </form>`);
  body.querySelector('[data-settings]').addEventListener('submit', (event) => {
    event.preventDefault();
    const { whatsapp: number, instagram: link, ...values } = Object.fromEntries(new FormData(event.target));
    busy(event.target.querySelector('button'), async () => {
      await api('/admin/settings', { method: 'PUT', body: { whatsapp: number, instagram: link, prices: values } });
      await refreshSite();
      toast('Settings saved.');
      reload();
    });
  });
  body.querySelector('[data-broadcast]').addEventListener('submit', (event) => {
    event.preventDefault();
    busy(event.target.querySelector('button'), async () => {
      const { sent } = await api('/admin/notify', { method: 'POST', body: Object.fromEntries(new FormData(event.target)) });
      event.target.reset();
      toast(`Sent to ${sent} accounts.`);
    });
  });
}
