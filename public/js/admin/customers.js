// The customer directory and one customer's profile.
import { html, api, busy, toast, aed, when } from '../core.js';
import { t } from '../i18n.js';
import { may } from './shell.js';
import { saveCsv } from './orders.js';

const reload = () => dispatchEvent(new Event('bb:route'));
const SEGMENTS = { new: 'New', returning: 'Returning', active: 'Active orders', owing: 'Payment outstanding', high: 'High value' };
const panel = (title, content) => html`<section class="adm-panel"><h2>${title}</h2>${content}</section>`;
const facts = (rows) => html`<dl class="facts">${rows.filter(Boolean).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const tags = (list) => list.map((s) => html`<span class="adm-tag">${SEGMENTS[s]}</span> `);
const view = { q: '', segment: '' };

export async function customersPage(body, actions) {
  const { customers, highValue } = await api('/admin/customers');
  const money = may('money.view');
  const columns = [['name', 'Name'], ['contact', 'Email or mobile'], ['created_at', 'Joined'], ['orders', 'Orders'], ['active', 'Active'],
    ['completed', 'Completed'], ...(money ? [['paid', 'Paid'], ['owed', 'Outstanding'], ['average', 'Average order']] : [])];
  const contact = (c) => c.email || c.phone;
  const shown = () => {
    const needle = view.q.trim().toLowerCase();
    return customers.filter((c) => (!view.segment || c.segments.includes(view.segment))
      && (!needle || `${c.name} ${c.email || ''} ${c.phone || ''}`.toLowerCase().includes(needle)));
  };

  actions.innerHTML = String(html`<button type="button" class="btn small light" data-export>Export CSV</button>`);
  body.innerHTML = String(html`
    <div class="adm-filter">
      <input type="search" data-q value="${view.q}" placeholder="Name, email or number" aria-label="Search customers">
      <select data-segment aria-label="Show"><option value="">All customers</option>
        ${Object.entries(SEGMENTS).filter(([k]) => money || !['owing', 'high'].includes(k))
          .map(([k, v]) => html`<option value="${k}" ${view.segment === k ? 'selected' : ''}>${v}</option>`)}</select>
    </div>
    ${money && html`<p class="adm-hint">${`New: joined in the last 30 days. High value: paid AED ${highValue} or more.`}</p>`}
    <div data-table></div>`);

  const cell = {
    name: (c) => html`<div class="adm-who"><a href="/admin/customers/${c.id}"><b translate="no">${c.name || contact(c)}</b></a><br>${tags(c.segments)}${c.blocked ? html`<span class="adm-tag late">Blocked</span>` : ''}</div>`,
    contact: (c) => html`<span translate="no" dir="ltr">${contact(c)}</span>`,
    created_at: (c) => when(c.created_at),
    paid: (c) => aed(c.paid), owed: (c) => aed(c.owed), average: (c) => aed(c.average),
  };
  const draw = () => {
    const list = shown();
    body.querySelector('[data-table]').innerHTML = String(list.length ? html`<div class="adm-table"><table>
      <thead><tr>${columns.map(([, label]) => html`<th>${label}</th>`)}</tr></thead>
      <tbody>${list.map((c) => html`<tr>${columns.map(([k, label]) => html`<td data-label="${t(label)}">${cell[k] ? cell[k](c) : c[k]}</td>`)}</tr>`)}</tbody>
    </table></div>` : html`<p class="adm-panel adm-empty">No customers to show.</p>`);
  };
  body.querySelector('[data-q]').addEventListener('input', (e) => { view.q = e.target.value; draw(); });
  body.querySelector('[data-segment]').addEventListener('change', (e) => { view.segment = e.target.value; draw(); });
  actions.querySelector('[data-export]').addEventListener('click', () => {
    const list = shown();
    if (!list.length) return toast('Nothing to export.');
    saveCsv('customers', [columns.map(([, label]) => label), ...list.map((c) => columns.map(([k]) =>
      k === 'contact' ? contact(c) : k === 'created_at' ? c.created_at.slice(0, 10) : c[k]))]);
  });
  draw();
}

export async function customerPage(body, id) {
  const { customer: c, orders, files, talk, notes } = await api(`/admin/customers/${id}`);
  const money = may('money.view');
  const manage = may('customers.manage');
  const identity = may('accounts');
  const title = document.querySelector('#adm [data-title]');
  title.textContent = c.name || c.email || c.phone;
  title.setAttribute('translate', 'no');
  const entry = (e) => html`<li><div><span><b>${e.title || ''}</b><small>${e.text}</small></span>
    <em><span translate="no">${e.by || ''}</span><br>${when(e.at)}</em></div></li>`;

  body.innerHTML = String(html`
    <div class="adm-order">
      <div class="adm-order-main">
        ${panel('Orders', orders.length ? html`<ul class="adm-list">${orders.map((o) => html`
          <li><a href="/admin/orders/${o.id}"><span><b>${o.number}</b><small>${o.title}</small></span>
            <em>${money && html`${aed(o.total)}, <span>${o.payment}</span><br>`}${when(o.created_at)}</em></a></li>`)}</ul>`
        : html`<p class="adm-empty">No orders yet.</p>`)}
        ${panel('Communication history', html`
          ${talk.length ? html`<ul class="adm-list">${talk.map(entry)}</ul>` : html`<p class="adm-empty">No messages yet.</p>`}
          ${manage && html`<form class="adm-compose" data-send="message"><textarea name="text" rows="2" maxlength="1000" required aria-label="Message to the customer" placeholder="Message to the customer"></textarea><button class="btn small light">Send message</button></form>`}`)}
        ${panel('Internal notes', html`
          ${notes.length ? html`<ul class="adm-list">${notes.map(entry)}</ul>` : html`<p class="adm-empty">No notes. Only your team can see these.</p>`}
          ${manage && html`<form class="adm-compose" data-send="note"><textarea name="text" rows="2" maxlength="1000" required aria-label="Internal note" placeholder="Note for your team"></textarea><button class="btn small light">Add note</button></form>`}`)}
        ${panel('Files', files.length ? html`<div class="actions">${files.map((f) => html`
          <a class="chip" href="/api/files/${f.id}" download translate="no">${f.order}: ${f.name}</a>`)}</div>` : html`<p class="adm-empty">No files yet.</p>`)}
      </div>
      <aside class="adm-order-side">
        <section class="adm-panel">
          <h2>Profile</h2>
          <p>${tags(c.segments)}</p>
          ${facts([
            ['Account status', c.blocked ? 'Blocked' : 'Active'],
            c.email && ['Email', html`<span translate="no">${c.email}</span>`],
            c.phone && ['Mobile', html`<a href="https://wa.me/${c.phone.slice(1)}" target="_blank" rel="noopener" dir="ltr">${c.phone}</a>`],
            ['Joined', when(c.created_at)],
            ['Total orders', c.orders], ['Active orders', c.active], ['Completed orders', c.completed],
            money && ['Total paid', aed(c.paid)], money && ['Outstanding', aed(c.owed)], money && ['Average order', aed(c.average)],
          ])}
          ${manage && html`<details class="adm-edit"><summary>Edit details</summary>
            <form data-edit><div class="fields">
              <label class="wide">Name<input name="name" maxlength="80" required value="${c.name}"></label>
              ${identity && html`<label class="wide">Email<input name="email" type="email" value="${c.email || ''}"></label>
                <label class="wide">Mobile<input name="phone" type="tel" dir="ltr" value="${c.phone || ''}"></label>`}
            </div>
            ${identity && html`<p class="adm-hint">Changing the email or number signs the customer out.</p>`}
            <button class="btn small light">Save details</button></form></details>`}
          ${identity && html`<div class="adm-act"><button type="button" class="btn small ${c.blocked ? 'light' : 'danger'}" data-block>${c.blocked ? 'Unblock' : 'Block'}</button></div>`}
        </section>
      </aside>
    </div>`);

  body.querySelectorAll('[data-send]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const kind = form.dataset.send;
    busy(form.querySelector('button'), async () => {
      await api(`/admin/customers/${id}/${kind}`, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      toast(kind === 'note' ? 'Note added.' : 'Message sent.');
      reload();
    });
  }));
  body.querySelector('[data-edit]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(event.target.querySelector('button'), async () => {
      await api(`/admin/customers/${id}`, { method: 'PATCH', body: Object.fromEntries(new FormData(event.target)) });
      toast('Details saved.');
      reload();
    });
  });
  body.querySelector('[data-block]')?.addEventListener('click', (event) => {
    if (!c.blocked && !confirm(t('Block this customer? They are signed out and cannot sign in.'))) return;
    busy(event.target, async () => {
      await api(`/admin/users/${id}`, { method: 'PATCH', body: { blocked: !c.blocked } });
      toast('Account updated.');
      reload();
    });
  });
}
