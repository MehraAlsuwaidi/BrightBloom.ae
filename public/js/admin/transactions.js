// Every payment, refund and failed attempt, with totals for the chosen dates.
import { html, api, toast, aed, when, go } from '../core.js';
import { t } from '../i18n.js';
import { RANGES } from './overview.js';
import { saveCsv } from './orders.js';

const TYPES = { deposit: 'Upfront payment', balance: 'Final balance', full: 'Full payment', refund: 'Refund', '': 'Payment' };
const METHODS = { ziina: 'Ziina', manual: 'Recorded by staff', earlier: 'Before this ledger', refund: 'Recorded by staff' };
const FILTERS = [
  ['all', 'Everything', () => true],
  ['deposit', 'Upfront payments', (r) => r.type === 'deposit'],
  ['balance', 'Final balance payments', (r) => r.type === 'balance'],
  ['full', 'Full payments', (r) => r.type === 'full'],
  ['ok', 'Successful', (r) => r.status === 'Successful'],
  ['failed', 'Failed or cancelled', (r) => r.status === 'Failed' || r.status === 'Cancelled'],
  ['refunded', 'Refunds', (r) => r.status === 'Refunded'],
];
const TOTALS = [
  ['gross', 'Gross received'], ['net', 'Net after refunds'], ['refunds', 'Refunds'], ['outstanding', 'Outstanding balances'],
  ['deposits', 'Deposits received'], ['balances', 'Final payments received'], ['full', 'Full upfront payments'],
  ['express', 'Express surcharge revenue'], ['quoted', 'Quoted order value'], ['confirmed', 'Confirmed order value'],
];
const COLUMNS = [
  ['ref', 'Reference'], ['number', 'Order'], ['customer', 'Customer'], ['date', 'Date'], ['type', 'Type'],
  ['amount', 'Amount'], ['method', 'Method'], ['status', 'Status'], ['gateway', 'Gateway reference'], ['note', 'Refund reason'],
];

export async function transactionsPage(body, actions) {
  const query = new URLSearchParams(location.search);
  const range = query.get('range') || 'all';
  const data = await api(`/admin/transactions?${query}`);
  let filter = 'all';
  let q = '';

  actions.innerHTML = String(html`
    <form class="adm-range">
      <label>Dates<select name="range">${RANGES.map(([k, v]) => html`<option value="${k}" ${k === range ? 'selected' : ''}>${v}</option>`)}</select></label>
      <label data-custom>From<input type="date" name="from" value="${query.get('from') || ''}"></label>
      <label data-custom>To<input type="date" name="to" value="${query.get('to') || ''}"></label>
      <button type="button" class="btn small light" data-export>Export CSV</button>
    </form>`);
  const form = actions.querySelector('form');
  const custom = () => actions.querySelectorAll('[data-custom]').forEach((el) => { el.hidden = form.range.value !== 'custom'; });
  custom();
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', () => {
    custom();
    const values = new URLSearchParams(new FormData(form));
    if (values.get('range') !== 'custom') { values.delete('from'); values.delete('to'); }
    else if (!values.get('from') || !values.get('to')) return;
    go(`/admin/transactions?${values}`, { replace: true });
  });

  body.innerHTML = String(html`
    <dl class="adm-minis">${TOTALS.map(([k, label]) => html`<div><dt>${label}</dt><dd>${aed(data.totals[k])}</dd></div>`)}</dl>
    <div class="adm-filter">
      <select data-filter aria-label="Show">${FILTERS.map(([k, label]) => html`<option value="${k}">${label}</option>`)}</select>
      <input type="search" data-q placeholder="Reference, order or customer" aria-label="Search transactions">
    </div>
    <div data-table></div>`);
  const rows = () => {
    const test = FILTERS.find(([k]) => k === filter)[2];
    const needle = q.trim().toLowerCase();
    return data.rows.filter((r) => test(r) && (!needle || [r.ref, r.number, r.customer, r.gateway].join(' ').toLowerCase().includes(needle)));
  };
  const shown = {
    number: (r) => html`<a href="/admin/orders/${r.orderId}"><b>${r.number}</b></a>`,
    customer: (r) => html`<span translate="no">${r.customer}</span>`,
    date: (r) => when(r.date),
    type: (r) => TYPES[r.type],
    amount: (r) => (r.status === 'Refunded' ? html`<span dir="ltr">− ${aed(r.amount)}</span>` : aed(r.amount)),
    method: (r) => METHODS[r.method],
    status: (r) => html`<span class="status ${r.status === 'Successful' ? 'completed' : r.status === 'Refunded' ? 'pending' : 'declined'}">${r.status}</span>`,
    gateway: (r) => html`<span dir="ltr">${r.gateway || '—'}</span>`,
    note: (r) => r.note || '—',
  };
  const draw = () => {
    const list = rows();
    body.querySelector('[data-table]').innerHTML = String(list.length ? html`
      <div class="adm-table"><table>
        <thead><tr>${COLUMNS.map(([, label]) => html`<th>${label}</th>`)}</tr></thead>
        <tbody>${list.map((r) => html`<tr>${COLUMNS.map(([k, label]) => html`<td data-label="${t(label)}">${shown[k] ? shown[k](r) : r[k]}</td>`)}</tr>`)}</tbody>
      </table></div>` : html`<p class="adm-panel adm-empty">No transactions to show.</p>`);
  };
  body.querySelector('[data-filter]').addEventListener('change', (e) => { filter = e.target.value; draw(); });
  body.querySelector('[data-q]').addEventListener('input', (e) => { q = e.target.value; draw(); });
  actions.querySelector('[data-export]').addEventListener('click', () => {
    const list = rows();
    if (!list.length) return toast('Nothing to export.');
    saveCsv('transactions', [COLUMNS.map(([, label]) => label), ...list.map((r) => COLUMNS.map(([k]) =>
      k === 'type' ? TYPES[r.type] : k === 'method' ? METHODS[r.method] : k === 'date' ? r.date.slice(0, 10)
        : k === 'amount' && r.status === 'Refunded' ? -r.amount : r[k]))]);
  });
  draw();
}
