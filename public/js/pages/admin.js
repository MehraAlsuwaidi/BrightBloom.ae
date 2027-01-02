import { html, state, user, api, busy, toast, go, aed, when, media, needSignIn, refreshSite, isVideo, uploadFile } from '../core.js';
import { t } from '../i18n.js';
import { shell, leaveAdmin, may, find, pendingBadge } from '../admin/shell.js';
import { overviewPage } from '../admin/overview.js';
import { ordersPage } from '../admin/orders.js';
import { orderPage } from '../admin/order.js';
import { transactionsPage } from '../admin/transactions.js';

const ROLES = { owner: 'Super Admin', orders: 'Order Manager', finance: 'Finance', support: 'Customer Support' };
const roleOf = (u) => (u.role === 'admin' ? u.staff_role || 'owner' : 'customer');

const reload = () => dispatchEvent(new Event('bb:route'));
export { leaveAdmin };

export async function admin(root, [tab = 'dashboard', id]) {
  if (!user()) { leaveAdmin(); return needSignIn(`/admin${tab === 'dashboard' ? '' : `/${tab}`}`); }
  if (user().role !== 'admin') return go('/', { replace: true });
  const key = tab === 'dashboard' ? 'overview' : tab;
  const section = find(key);
  // A page that does not exist, or that this role may not open, leads back to the first screen.
  if (!section || !may(section[3])) return go('/admin', { replace: true });
  state.roleName = ROLES[user().staffRole];
  if (id && key !== 'orders') return go('/admin', { replace: true });
  const { content, actions } = shell(key, id && `BB-${1000 + Number(id)}`);
  // The overview brings this figure with it.
  if (key !== 'overview') api('/admin/overview?range=today').then((data) => pendingBadge(data.counts.pending)).catch(() => {});
  try {
    if (key === 'overview') await overviewPage(content, actions);
    else if (id) await orderPage(content, id);
    else if (key === 'transactions') await transactionsPage(content, actions);
    else if (key === 'orders' || key === 'approvals') await ordersPage(content, actions, key === 'approvals');
    else if (key === 'users') await usersTab(content);
    else if (key === 'pricing') pricingTab(content);
    else if (key === 'settings') settingsTab(content);
    else if (key === 'notifications') await noticesTab(content);
    else await contentTab(content, key);
  } catch (error) {
    content.innerHTML = String(html`<p class="card glass" role="alert">${error.message}</p>`);
  }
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
    <details class="glass card"><summary>What each role can do</summary><dl class="facts">
      <div><dt>Super Admin</dt><dd>Everything</dd></div>
      <div><dt>Order Manager</dt><dd>Orders, approvals and finished files; sees prices</dd></div>
      <div><dt>Finance</dt><dd>Reads orders and money; records payments</dd></div>
      <div><dt>Customer Support</dt><dd>Reads orders and customer details; no money</dd></div>
    </dl><p>To add a team member, ask them to create an account, then choose their role here.</p></details>
    <label class="search">Search accounts<input type="search" placeholder="Name, email or number"></label>
    <div class="glass card table-wrap"><table>
      <thead><tr><th>Name</th><th>Email or mobile</th><th>Joined</th><th>Orders</th><th>Role</th><th>Access</th></tr></thead>
      <tbody>${users.map((u) => html`
        <tr data-id="${u.id}">
          <td>${u.name || 'No name yet'}</td><td>${u.email || u.phone}</td><td>${when(u.created_at)}</td><td>${u.orders}</td>
          ${u.id === user().id ? html`<td>${ROLES[user().staffRole]} (you)</td><td>Active</td>` : html`
            <td><select data-role aria-label="Role">${[['customer', 'Customer'], ...Object.entries(ROLES)].map(([k, v]) => html`
              <option value="${k}" ${k === roleOf(u) ? 'selected' : ''}>${v}</option>`)}</select></td>
            <td><button class="btn small ${u.blocked ? 'light' : 'danger'}" data-block="${!u.blocked}">${u.blocked ? 'Unblock' : 'Block'}</button>
              ${u.can_reset ? html`<button class="btn small light" data-reset>New password</button>` : ''}</td>`}
        </tr>`)}</tbody>
    </table></div>`);
  const search = body.querySelector('[type=search]');
  const filter = () => {
    const q = search.value.toLowerCase();
    body.querySelectorAll('tbody tr').forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q); });
  };
  search.value = new URLSearchParams(location.search).get('q') || '';
  search.addEventListener('input', filter);
  filter();
  const patch = (el, changes) => busy(el, async () => {
    await api(`/admin/users/${el.closest('tr').dataset.id}`, { method: 'PATCH', body: changes });
    toast('Account updated.');
    reload();
  });
  body.querySelectorAll('[data-role]').forEach((s) => s.addEventListener('change', () => {
    if (s.value !== 'customer' && !confirm(t(s.value === 'owner' ? 'Give this person full admin access?' : 'Give this person staff access?'))) return reload();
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

/** Prices and contact details are saved together, so each screen sends the other's as they are. */
function saveSettings(form, changes) {
  const { prices, whatsapp, instagram } = state.site;
  return busy(form.querySelector('button'), async () => {
    await api('/admin/settings', { method: 'PUT', body: { prices, whatsapp: `+${whatsapp}`, instagram, ...changes } });
    await refreshSite();
    toast('Settings saved.');
    reload();
  });
}

function pricingTab(body) {
  const { prices } = state.site;
  body.innerHTML = String(html`
    <form class="glass card">
      <h2 class="h3">Prices in AED</h2>
      <div class="fields">
        ${Object.entries(PRICE_LABELS).map(([k, label]) => html`<label>${label}<input type="number" min="0" step="1" required name="${k}" value="${prices[k]}"></label>`)}
      </div>
      <p>Orders already placed keep the prices they were placed at.</p>
      <button class="btn small">Save prices</button>
    </form>`);
  body.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!confirm(t('Change the prices customers see from now on?'))) return;
    saveSettings(event.target, { prices: Object.fromEntries(new FormData(event.target)) });
  });
}

function settingsTab(body) {
  const { whatsapp, instagram } = state.site;
  body.innerHTML = String(html`
    <form class="glass card">
      <h2 class="h3">Contact and policies</h2>
      <div class="fields">
        <label>WhatsApp number<input name="whatsapp" type="tel" required value="+${whatsapp}"></label>
        <label>Instagram link<input name="instagram" type="url" required value="${instagram}"></label>
        <label class="wide">Refund and cancellation policy (shown to customers before they pay)<textarea name="refundPolicy" rows="4" maxlength="2000">${state.site.refundPolicy}</textarea></label>
      </div>
      <button class="btn small">Save settings</button>
    </form>`);
  body.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    saveSettings(event.target, Object.fromEntries(new FormData(event.target)));
  });
}

async function noticesTab(body) {
  const { items } = await api('/notifications');
  let unreadOnly = false;
  body.innerHTML = String(html`
    ${may('notify') && html`<details class="glass card"><summary>Send a notification to everyone</summary>
      <form data-broadcast>
        <div class="fields">
          <label class="wide">Title<input name="title" required maxlength="120"></label>
          <label class="wide">Message<textarea name="body" rows="3" required maxlength="500"></textarea></label>
        </div>
        <button class="btn small">Send notification</button>
      </form></details>`}
    <div class="adm-filter">
      <button type="button" class="btn small light" data-unread aria-pressed="false">Unread only</button>
      <button type="button" class="btn small light" data-all>Mark all as read</button>
    </div>
    <div class="adm-panel" data-list></div>`);
  const draw = () => {
    const list = items.filter((n) => !unreadOnly || !n.read);
    body.querySelector('[data-list]').innerHTML = String(list.length
      ? html`<ul class="adm-list">${list.map((n) => html`
        <li><a href="${n.link}" data-note="${n.id}"><span><b>${n.title}</b><small>${n.body}</small></span><em>${!n.read && html`<span class="status pending">Unread</span><br>`}${when(n.created_at)}</em></a></li>`)}</ul>`
      : html`<p class="adm-empty">No notifications to show.</p>`);
  };
  body.querySelector('[data-unread]').addEventListener('click', (event) => {
    unreadOnly = !unreadOnly;
    event.target.setAttribute('aria-pressed', String(unreadOnly));
    event.target.classList.toggle('light', !unreadOnly);
    draw();
  });
  body.querySelector('[data-all]').addEventListener('click', (event) => busy(event.target, async () => {
    await api('/notifications/read', { method: 'POST', body: {} });
    reload();
  }));
  body.querySelector('[data-list]').addEventListener('click', (event) => {
    const note = event.target.closest('[data-note]');
    if (note) api('/notifications/read', { method: 'POST', body: { id: Number(note.dataset.note) } }).catch(() => {});
  });
  body.querySelector('[data-broadcast]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!confirm(t('Send this to every account?'))) return;
    busy(event.target.querySelector('button'), async () => {
      const { sent } = await api('/admin/notify', { method: 'POST', body: Object.fromEntries(new FormData(event.target)) });
      toast(`Sent to ${sent} accounts.`);
      reload();
    });
  });
  draw();
}
