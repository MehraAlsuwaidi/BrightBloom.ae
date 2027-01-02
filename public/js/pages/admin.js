import { html, state, user, api, busy, toast, go, aed, when, needSignIn, refreshSite } from '../core.js';
import { t } from '../i18n.js';
import { shell, leaveAdmin, may, find, pendingBadge } from '../admin/shell.js';
import { overviewPage } from '../admin/overview.js';
import { ordersPage } from '../admin/orders.js';
import { orderPage } from '../admin/order.js';
import { showDate } from '../pricing.js';
import { transactionsPage } from '../admin/transactions.js';
import { pricingPage } from '../admin/pricing.js';
import { contentPage } from '../admin/content.js';
import { analyticsPage } from '../admin/analytics.js';
import { boardPage, calendarPage } from '../admin/studio.js';
import { jobPage } from '../admin/job.js';
import { customersPage, customerPage } from '../admin/customers.js';
import { kindFilter, preferences, bindPreferences, KINDS } from '../notice-prefs.js';

const ROLES = { owner: 'Super Admin', orders: 'Order Manager', finance: 'Finance', support: 'Customer Support', designer: 'Designer' };
const roleOf = (u) => (u.role === 'admin' ? u.staff_role || 'owner' : 'customer');

const reload = () => dispatchEvent(new Event('bb:route'));
export { leaveAdmin };

export async function admin(root, [tab = 'dashboard', id]) {
  if (!user()) { leaveAdmin(); return needSignIn(`/admin${tab === 'dashboard' ? '' : `/${tab}`}`); }
  if (user().role !== 'admin') return go('/', { replace: true });
  let key = tab === 'dashboard' ? 'overview' : tab;
  // A designer starts at the board: the overview is not theirs.
  if (key === 'overview' && !may('orders.view')) key = 'production';
  // A designer reaches an order from the board, as a job sheet.
  if (id && key === 'orders' && !may('orders.view')) key = 'production';
  const section = find(key);
  // A page that does not exist, or that this role may not open, leads back to the first screen.
  if (!section || !may(section[3])) return go('/admin', { replace: true });
  state.roleName = ROLES[user().staffRole];
  if (id && !['orders', 'customers'].includes(tab)) return go('/admin', { replace: true });
  const { content, actions } = shell(key, id && (key === 'customers' ? 'Customer' : `BB-${1000 + Number(id)}`));
  // The overview brings this figure with it.
  if (key !== 'overview' && may('orders.view')) api('/admin/overview?range=today').then((data) => pendingBadge(data.counts.pending)).catch(() => {});
  try {
    if (key === 'overview') await overviewPage(content, actions);
    else if (id && key === 'customers') await customerPage(content, id);
    else if (id) await (may('orders.view') ? orderPage : jobPage)(content, id);
    else if (key === 'customers') await customersPage(content, actions);
    else if (key === 'analytics') await analyticsPage(content, actions);
    else if (key === 'production') await boardPage(content, actions);
    else if (key === 'calendar') await calendarPage(content, actions);
    else if (key === 'transactions') await transactionsPage(content, actions);
    else if (key === 'orders' || key === 'approvals') await ordersPage(content, actions, key === 'approvals');
    else if (key === 'users') await usersTab(content);
    else if (key === 'pricing') await pricingPage(content, reload);
    else if (key === 'settings') settingsTab(content);
    else if (key === 'notifications') await noticesTab(content);
    else await contentPage(content, key, reload);
  } catch (error) {
    content.innerHTML = String(html`<p class="card glass" role="alert">${error.message}</p>`);
  }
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
      <div><dt>Designer</dt><dd>Only the orders assigned to them: requirements, production and files; no money or contact details</dd></div>
    </dl><p>Give someone who already has an account a role in the list below, or add a new team member.</p></details>
    <details class="glass card"><summary>Add a team member</summary>
      <form data-invite><div class="fields">
        <label>Name<input name="name" required maxlength="80"></label>
        <label>Mobile number<input name="phone" type="tel" required dir="ltr" placeholder="05X XXX XXXX"></label>
        <label>Role<select name="role" required><option value="">Choose a role</option>${Object.entries(ROLES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
      </div><button class="btn small">Create account</button></form></details>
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
              ${u.can_reset ? html`<button class="btn small light" data-reset>New password</button>` : ''}
              <button class="btn small light" data-out>Sign out everywhere</button>
              ${u.role === 'admin' && html`<button class="btn small light" data-activity>Activity</button>`}</td>`}
        </tr>`)}</tbody>
    </table></div>
    <div data-history></div>`);
  body.querySelector('[data-invite]').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    busy(form.querySelector('button'), async () => {
      const { password } = await api('/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      prompt(t('Send this temporary password to your team member. It is shown only once.'), password);
      reload();
    });
  });
  body.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', () => {
    if (!confirm(t('Sign this account out on every device?'))) return;
    busy(b, async () => {
      await api(`/admin/users/${b.closest('tr').dataset.id}/signout`, { method: 'POST', body: {} });
      toast('Signed out.');
    });
  }));
  body.querySelectorAll('[data-activity]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
    const row = b.closest('tr');
    const { activity } = await api(`/admin/users/${row.dataset.id}/activity`);
    const box = body.querySelector('[data-history]');
    box.innerHTML = String(html`<section class="adm-panel"><h2>Account activity</h2>
      <p translate="no">${row.cells[0].textContent.trim()}</p>
      ${activity.length ? html`<ul class="adm-list">${activity.map((a) => html`<li><div><span><b>${a.action}</b><small>${a.detail}</small></span><em>${when(a.created_at)}</em></div></li>`)}</ul>`
        : html`<p class="adm-empty">Nothing recorded yet.</p>`}</section>`);
    box.scrollIntoView({ block: 'nearest' });
  })));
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
/** Contact details and policies. */
function saveSettings(form, changes) {
  return busy(form.querySelector('button'), async () => {
    await api('/admin/settings', { method: 'PUT', body: changes });
    await refreshSite();
    toast('Settings saved.');
    reload();
  });
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function settingsTab(body) {
  const { whatsapp, instagram, daysOff, reminderDays } = state.site;
  body.innerHTML = String(html`
    <form class="glass card">
      <h2 class="h3">Contact and policies</h2>
      <div class="fields">
        <label>WhatsApp number<input name="whatsapp" type="tel" required value="+${whatsapp}"></label>
        <label>Instagram link<input name="instagram" type="url" required value="${instagram}"></label>
        <label class="wide">Refund and cancellation policy (shown to customers before they pay)<textarea name="refundPolicy" rows="4" maxlength="2000">${state.site.refundPolicy}</textarea></label>
        <label>Remind the team this many days before a delivery (0 turns it off)<input name="reminderDays" type="number" min="0" max="30" required value="${reminderDays}"></label>
        <label class="wide">Closed dates, one per line as DD-MM-YYYY (customers cannot choose them)<textarea name="closed" rows="4" dir="ltr">${daysOff.dates.map(showDate).join('\n')}</textarea></label>
        <fieldset class="wide adm-weekdays"><legend>Closed every week on</legend>
          ${WEEKDAYS.map((name, i) => html`<label class="check"><input type="checkbox" name="weekday" value="${i}" ${daysOff.weekdays.includes(i) ? 'checked' : ''}> ${name}</label>`)}
        </fieldset>
      </div>
      <button class="btn small">Save settings</button>
    </form>`);
  body.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const { closed, weekday, ...rest } = Object.fromEntries(data);
    // Typed as DD-MM-YYYY, kept as YYYY-MM-DD; the server refuses anything else.
    const dates = closed.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => line.replace(/^(\d{2})-(\d{2})-(\d{4})$/, '$3-$2-$1'));
    saveSettings(event.target, { ...rest, daysOff: { dates, weekdays: data.getAll('weekday').map(Number) } });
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
      ${kindFilter(items)}
      <button type="button" class="btn small light" data-unread aria-pressed="false">Unread only</button>
      <button type="button" class="btn small light" data-all>Mark all as read</button>
    </div>
    <div class="adm-panel" data-list></div>
    ${preferences(Object.keys(KINDS).filter((k) => k !== 'announcements'), 'adm-panel')}`);
  bindPreferences(body);
  let kind = '';
  body.querySelector('[data-kind]')?.addEventListener('change', (event) => { kind = event.target.value; draw(); });
  const draw = () => {
    const list = items.filter((n) => (!unreadOnly || !n.read) && (!kind || n.category === kind));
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
