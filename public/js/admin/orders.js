// Every order in one table, and the queue of requests waiting for a decision.
import { html, state, api, toast, busy, aed, when, go } from '../core.js';
import { showDate } from '../pricing.js';
import { APPROVAL, PRODUCTION, ACTIVE } from '../stages.js';
import { may } from './shell.js';
import { t } from '../i18n.js';

const PER_PAGE = 20;
const money = () => may('money.view');
const closed = (o) => ['declined', 'cancelled'].includes(o.status);
const express = (o) => Boolean(o.payment.express);

/** key, label, test, and whether it needs sight of money. */
const QUICK = [
  ['all', 'All orders', () => true],
  ['pending', 'Pending approval', (o) => o.approval_status === 'pending' && !closed(o)],
  ['deposit', 'Awaiting deposit', (o) => o.status === 'approved' && !o.payment.paid && !o.payment.full, true],
  ['upfront', 'Awaiting full payment', (o) => o.status === 'approved' && !o.payment.paid && o.payment.full, true],
  ['confirmed', 'Confirmed', (o) => o.confirmed && o.status !== 'completed'],
  ['partial', 'Partially paid', (o) => o.paymentState === 'Partially paid', true],
  ['paid', 'Fully paid', (o) => o.paymentState === 'Fully paid', true],
  ['progress', 'In production', (o) => ACTIVE.includes(o.production_status) && o.status === 'approved'],
  ['final', 'Awaiting final payment', (o) => o.paymentState === 'Awaiting final payment', true],
  ['hold', 'On hold', (o) => o.status === 'on_hold'],
  ['completed', 'Completed', (o) => o.status === 'completed'],
  ['cancelled', 'Cancelled', (o) => o.status === 'cancelled'],
];
const QUEUE = [
  ['pending', 'Waiting for approval', (o) => o.approval_status === 'pending' && !closed(o)],
  ['revision', 'Waiting for the customer', (o) => o.approval_status === 'revision' && !closed(o)],
  ['held', 'On hold', (o) => o.approval_status === 'on_hold' && !closed(o)],
  ['declined', 'Declined', (o) => o.approval_status === 'declined'],
];
// Links from the overview and older links use these names.
const ALIAS = { approved: 'confirmed', on_hold: 'hold', progress: 'progress', owing: 'owing' };
const OWING = ['owing', 'Outstanding balances', (o) => ['approved', 'completed'].includes(o.status) && o.payment.remaining > 0, true];

const badge = (text, tone) => html`<span class="status ${tone}">${text}</span>`;
const approvalTone = { pending: 'pending', revision: 'pending', on_hold: 'on_hold', approved: 'approved', declined: 'on_hold' };

/** key, heading, what to show, what to sort and export by, needs money. */
const COLUMNS = [
  ['number', 'Order', (o) => html`<a href="/admin/orders/${o.id}"><b>${o.number}</b></a>`, (o) => o.id],
  ['customer', 'Customer', (o) => html`<span translate="no">${o.name}</span>`, (o) => o.name],
  ['title', 'Product or package', (o) => o.details.title, (o) => o.details.title],
  ['type', 'Type', (o) => html`${o.kind === 'product' ? 'Ready-made' : 'Custom'}${express(o) && html` ${badge('Express', 'pending')}`}`,
    (o) => `${o.kind === 'product' ? 'Ready-made' : 'Custom'}${express(o) ? ', express' : ''}`],
  ['date', 'Ordered', (o) => when(o.created_at), (o) => o.created_at],
  ['total', 'Total', (o) => aed(o.total), (o) => o.total, true],
  ['paid', 'Paid', (o) => aed(o.payment.paid), (o) => o.payment.paid, true],
  ['balance', 'Balance', (o) => aed(o.payment.remaining), (o) => o.payment.remaining, true],
  ['approval', 'Approval', (o) => badge(APPROVAL[o.approval_status], approvalTone[o.approval_status]), (o) => APPROVAL[o.approval_status]],
  ['payment', 'Payment', (o) => o.paymentState, (o) => o.paymentState, true],
  ['production', 'Production', (o) => PRODUCTION[o.production_status], (o) => PRODUCTION[o.production_status]],
  ['delivery', 'Delivery date', (o) => (o.details.neededBy ? html`<span dir="ltr">${showDate(o.details.neededBy)}</span>` : '—'), (o) => o.details.neededBy || ''],
  ['assignee', 'Assigned to', (o, staff) => html`<span translate="no">${staff.get(o.assigned_to) || '—'}</span>`, (o, staff) => staff.get(o.assigned_to) || ''],
];
const HIDDEN_KEY = 'bb_adm_columns';
const readHidden = () => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY)) || ['paid', 'title']; } catch { return ['paid', 'title']; } };

/** Spreadsheets run cells that start like formulas, so those are made into plain text. */
const cell = (value) => `"${String(value).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;

/** Save rows as a file a spreadsheet opens. The first row is the headings. */
export function saveCsv(name, lines) {
  // Numbers are written as they are, so a refund stays a negative number.
  const text = lines.map((line) => line.map((v) => (typeof v === 'number' ? v : cell(v))).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`\ufeff${text}`], { type: 'text/csv' }));
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const download = (rows, columns, staff) => saveCsv('orders', [columns.map(([, label]) => label),
  ...rows.map((o) => columns.map((c) => (c[0] === 'number' ? o.number : c[0] === 'date' ? o.created_at.slice(0, 10) : c[3](o, staff))))]);

export async function ordersPage(body, actions, approvals) {
  const [{ orders }, { staff: team }] = await Promise.all([api('/admin/orders'), api('/admin/staff')]);
  const staff = new Map(team.map((s) => [s.id, s.name || s.email || s.phone]));
  const query = new URLSearchParams(location.search);
  const chips = (approvals ? QUEUE : QUICK).filter(([, , , needs]) => !needs || money());
  const asked = query.get('view') || query.get('status') || '';
  let quick = ALIAS[asked] || asked;
  if (!chips.some(([k]) => k === quick) && !(quick === 'owing' && money() && !approvals)) quick = approvals ? 'pending' : 'all';
  const filters = { q: query.get('q') || '', kind: '', delivery: '', assignee: '' };
  let sort = approvals ? ['number', 1] : ['number', -1];
  let page = 0;
  const picked = new Set();
  const hidden = new Set(readHidden());
  const available = COLUMNS.filter(([, , , , needs]) => !needs || money());
  const shown = () => available.filter(([k]) => !hidden.has(k));

  actions.innerHTML = String(html`<button type="button" class="btn small light" data-export>Export CSV</button>`);

  body.innerHTML = String(html`
    <div class="adm-chips" role="group" aria-label="Quick filters" data-chips></div>
    <div class="adm-filter">
      <input type="search" data-f="q" value="${filters.q}" placeholder="Order number, name or mobile" aria-label="Search orders">
      <select data-f="kind" aria-label="Order type"><option value="">All types</option><option value="custom">Custom</option><option value="product">Ready-made</option></select>
      <select data-f="delivery" aria-label="Delivery"><option value="">All delivery</option><option value="standard">Standard</option><option value="express">Express</option></select>
      <select data-f="assignee" aria-label="Assigned to"><option value="">Anyone</option><option value="none">Unassigned</option>
        ${team.map((s) => html`<option value="${s.id}">${staff.get(s.id)}</option>`)}</select>
      <details class="adm-columns"><summary class="btn small light">Columns</summary><div>
        ${available.slice(1).map(([k, label]) => html`<label><input type="checkbox" value="${k}" ${hidden.has(k) ? '' : 'checked'}> ${label}</label>`)}
      </div></details>
    </div>
    ${may('orders.manage') && html`<div class="adm-bulk" data-bulk hidden>
      <b data-picked></b>
      <select data-bulk-staff aria-label="Assign to"><option value="">Unassigned</option>${team.map((s) => html`<option value="${s.id}">${staff.get(s.id)}</option>`)}</select>
      <button type="button" class="btn small" data-assign>Assign</button>
    </div>`}
    <div data-table></div>`);

  const rows = () => {
    const needle = filters.q.trim().toLowerCase();
    const test = quick === 'owing' ? OWING[2] : chips.find(([k]) => k === quick)[2];
    const column = COLUMNS.find(([k]) => k === sort[0]);
    return orders.filter((o) => (needle
      // A search looks through every order, whatever the chosen view.
      ? [o.number, o.name, o.phone, o.details.title].join(' ').toLowerCase().includes(needle)
      : test(o))
      && (!filters.kind || (filters.kind === 'product') === (o.kind === 'product'))
      && (!filters.delivery || (filters.delivery === 'express') === express(o))
      && (!filters.assignee || (filters.assignee === 'none' ? !o.assigned_to : o.assigned_to === Number(filters.assignee))))
      .sort((a, b) => {
        const [x, y] = [column[3](a, staff), column[3](b, staff)];
        return sort[1] * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) || b.id - a.id;
      });
  };

  const draw = () => {
    const list = rows();
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const now = list.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
    const columns = shown();
    body.querySelector('[data-chips]').innerHTML = String(html`
      ${[...chips, ...(quick === 'owing' ? [OWING] : [])].map(([key, label, test]) => html`
        <button type="button" data-quick="${key}" aria-pressed="${key === quick && !filters.q}">${label} <b>${orders.filter(test).length}</b></button>`)}`);
    body.querySelector('[data-table]').innerHTML = String(list.length ? html`
      <div class="adm-table"><table>
        <thead><tr>
          <th><input type="checkbox" data-all aria-label="Select every order on this page" ${now.every((o) => picked.has(o.id)) ? 'checked' : ''}></th>
          ${columns.map(([k, label]) => html`<th aria-sort="${sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}">
            <button type="button" data-sort="${k}">${label}</button></th>`)}
          <th><span class="sr">Actions</span></th>
        </tr></thead>
        <tbody>${now.map((o) => html`<tr data-id="${o.id}">
          <td><input type="checkbox" data-pick aria-label="Select ${o.number}" ${picked.has(o.id) ? 'checked' : ''}></td>
          ${columns.map(([, label, show]) => html`<td data-label="${t(label)}">${show(o, staff)}</td>`)}
          <td><a class="btn small light" href="/admin/orders/${o.id}">${approvals && o.approval_status === 'pending' ? 'Review' : 'Open'}</a></td>
        </tr>`)}</tbody>
      </table></div>
      <nav class="adm-pager" aria-label="Pages">
        <span>${`${page * PER_PAGE + 1}–${page * PER_PAGE + now.length} of ${list.length}`}</span>
        <button type="button" class="btn small light" data-page="-1" ${page ? '' : 'disabled'}>Previous</button>
        <button type="button" class="btn small light" data-page="1" ${page < pages - 1 ? '' : 'disabled'}>Next</button>
      </nav>` : html`<p class="adm-panel adm-empty">${approvals && quick === 'pending' && !filters.q ? 'No requests are waiting for approval.' : 'No orders to show.'}</p>`);
    const bulk = body.querySelector('[data-bulk]');
    if (bulk) {
      bulk.hidden = !picked.size;
      bulk.querySelector('[data-picked]').textContent = `${picked.size} selected`;
    }
  };

  body.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset.f) { filters[el.dataset.f] = el.value; page = 0; draw(); }
  });
  body.addEventListener('change', (event) => {
    const el = event.target;
    if (el.closest('.adm-columns')) {
      if (el.checked) hidden.delete(el.value); else hidden.add(el.value);
      try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])); } catch { /* nothing to remember */ }
      draw();
    } else if (el.matches('[data-pick]')) {
      const id = Number(el.closest('tr').dataset.id);
      if (el.checked) picked.add(id); else picked.delete(id);
      draw();
    } else if (el.matches('[data-all]')) {
      body.querySelectorAll('tbody tr').forEach((tr) => { if (el.checked) picked.add(Number(tr.dataset.id)); else picked.delete(Number(tr.dataset.id)); });
      draw();
    }
  });
  body.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-quick]');
    const head = event.target.closest('[data-sort]');
    const turn = event.target.closest('[data-page]');
    if (chip) {
      quick = chip.dataset.quick;
      filters.q = '';
      body.querySelector('[data-f="q"]').value = '';
      page = 0;
    } else if (head) sort = [head.dataset.sort, sort[0] === head.dataset.sort ? -sort[1] : 1];
    else if (turn) page += Number(turn.dataset.page);
    else if (event.target.closest('[data-assign]')) {
      busy(event.target, async () => {
        await api('/admin/assign', { method: 'POST', body: { ids: [...picked], userId: Number(body.querySelector('[data-bulk-staff]').value) || null } });
        toast('Orders assigned.');
        dispatchEvent(new Event('bb:route'));
      });
      return;
    } else return;
    draw();
  });
  actions.querySelector('[data-export]').addEventListener('click', () => {
    const list = rows().filter((o) => !picked.size || picked.has(o.id));
    if (!list.length) return toast('Nothing to export.');
    download(list, available, staff);
  });
  draw();
}
