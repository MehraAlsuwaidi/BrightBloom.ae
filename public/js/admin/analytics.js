// Sales and studio analytics: charts, the tables behind them, and a CSV of the lot.
import { html, api, aed, go, toast } from '../core.js';
import { showDate } from '../pricing.js';
import { t } from '../i18n.js';
import { RANGES } from './overview.js';
import { saveCsv } from './orders.js';

const number = (n) => n.toLocaleString('en-AE');
const period = (label) => (label.length === 7 ? `${label.slice(5)}-${label.slice(0, 4)}` : label.length === 4 ? label : showDate(label));
const panel = (title, body, wide) => html`<section class="adm-panel ${wide ? 'is-wide' : ''}"><h2>${title}</h2>${body}</section>`;
const empty = (text = 'No data for these dates yet.') => html`<p class="adm-empty">${text}</p>`;

/** This figure against the same number of days before it. */
function change(now, before) {
  if (before === undefined) return '';
  if (!before) return html`<small>${now ? 'Nothing in the period before' : 'No change'}</small>`;
  const by = Math.round(((now - before) / before) * 100);
  return html`<small>${by === 0 ? 'No change' : html`<span dir="ltr">${by > 0 ? '▲' : '▼'} ${Math.abs(by)}%</span>`} <span>against the period before</span></small>`;
}
const kpi = (label, value, note) => html`<div class="adm-kpi"><span>${label}</span><strong>${value}</strong>${note}</div>`;
const minis = (rows) => html`<dl class="adm-minis">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const table = (heads, rows) => html`<div class="adm-table"><table>
  <thead><tr>${heads.map((h) => html`<th>${h}</th>`)}</tr></thead>
  <tbody>${rows.map((row) => html`<tr>${row.map((cell, i) => html`<td data-label="${t(heads[i])}">${cell}</td>`)}</tr>`)}</tbody></table></div>`;

/** One series over time. Every point can be hovered or tabbed to. */
function line(series) {
  const top = Math.max(0, ...series.map((p) => p.amount));
  const low = Math.min(0, ...series.map((p) => p.amount));
  if (!top && !low) return empty('No money received in these dates.');
  const x = (i) => (series.length === 1 ? 50 : (i / (series.length - 1)) * 100);
  const y = (v) => 100 - ((v - low) / (top - low || 1)) * 100;
  return html`
    <div class="adm-line" dir="ltr">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" x2="100" y1="${y(0)}" y2="${y(0)}" class="axis"/>
        <polyline points="${series.map((p, i) => `${x(i)},${y(p.amount)}`).join(' ')}"/>
      </svg>
      ${series.map((p, i) => html`<i tabindex="0" role="img" style="left:${x(i)}%;top:${y(p.amount)}%"
        aria-label="${`${period(p.label)}: AED ${number(p.amount)}`}"><b>${period(p.label)}<br>AED ${number(p.amount)}</b></i>`)}
    </div>
    <p class="adm-axis" dir="ltr"><span>${period(series[0].label)}</span><span>${`Highest AED ${number(top)}`}</span><span>${period(series.at(-1).label)}</span></p>
    <details class="adm-data"><summary>Show as a table</summary>${table(['Date', 'Received'], series.map((p) => [period(p.label), aed(p.amount)]))}</details>`;
}

/** Bars measured against the largest, each with its figures written beside it. */
function bars(rows, shown = (r) => html`${r.count}, ${aed(r.amount)}`, value = (r) => r.amount) {
  if (!rows.length) return empty();
  const top = Math.max(1, ...rows.map(value));
  return html`<ul class="adm-bars">${rows.map((r) => html`
    <li><span>${r.label}</span><b>${shown(r)}</b><i style="width:${Math.round((value(r) / top) * 100)}%"></i></li>`)}</ul>`;
}

const HUES = ['#8e2f4e', '#b7791f', '#2a78d6'];
/** Parts of a whole, for two or three groups. */
function donut(rows, label) {
  const total = rows.reduce((s, r) => s + r.count, 0);
  if (!total) return empty();
  const ordered = [...rows].sort((a, b) => a.label.localeCompare(b.label));
  let at = 0;
  const stops = ordered.map((r, i) => {
    const from = at;
    at += (r.count / total) * 360;
    return `${HUES[i % 3]} ${from}deg ${at - (ordered.length > 1 ? 2 : 0)}deg, #fff ${at - (ordered.length > 1 ? 2 : 0)}deg ${at}deg`;
  });
  return html`<div class="adm-donut">
    <div role="img" aria-label="${label}" style="background:conic-gradient(${stops.join(', ')})"><span>${total}</span></div>
    <ul>${ordered.map((r, i) => html`<li><i style="background:${HUES[i % 3]}"></i><span>${r.label}</span>
      <b>${`${r.count} (${Math.round((r.count / total) * 100)}%)`}</b><em>${aed(r.amount)}</em></li>`)}</ul></div>`;
}

export async function analyticsPage(content, actions) {
  const query = new URLSearchParams(location.search);
  const d = await api(`/admin/analytics?${query}`);
  const { now, previous, revenue, products, customers, studio } = d;
  const or = (value, unit = '') => (value === null ? 'Not enough data' : `${value}${unit}`);

  actions.innerHTML = String(html`
    <form class="adm-range">
      <label>Dates<select name="range">${RANGES.map(([k, v]) => html`<option value="${k}" ${k === (query.get('range') || '30d') ? 'selected' : ''}>${v}</option>`)}</select></label>
      <label data-custom>From<input type="date" name="from" value="${query.get('from') || ''}"></label>
      <label data-custom>To<input type="date" name="to" value="${query.get('to') || ''}"></label>
    </form>
    <button type="button" class="btn small light" data-export>Export CSV</button>`);
  const form = actions.querySelector('form');
  const custom = () => actions.querySelectorAll('[data-custom]').forEach((el) => { el.hidden = form.range.value !== 'custom'; });
  custom();
  form.addEventListener('change', () => {
    custom();
    const values = new URLSearchParams(new FormData(form));
    if (values.get('range') !== 'custom') { values.delete('from'); values.delete('to'); }
    else if (!values.get('from') || !values.get('to')) return;
    go(`/admin/analytics?${values}`, { replace: true });
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  content.innerHTML = String(html`
    <div class="adm-kpis">
      ${kpi('Net received', aed(now.net), change(now.net, previous?.net))}
      ${kpi('Gross received', aed(now.gross), change(now.gross, previous?.gross))}
      ${kpi('Refunds', aed(now.refunds), change(now.refunds, previous?.refunds))}
      ${kpi('Orders placed', now.orders, change(now.orders, previous?.orders))}
      ${kpi('Average order value', aed(now.average), change(now.average, previous?.average))}
      ${kpi('New customers', now.customers, change(now.customers, previous?.customers))}
    </div>
    <h2 class="adm-heading">Revenue</h2>
    ${minis([['Outstanding balances now', aed(revenue.outstanding)], ['Deposits received', aed(revenue.deposits)],
      ['Final payments received', aed(revenue.finals)], ['Paid in one go', aed(revenue.inFull)], ['Express surcharge', aed(revenue.express)]])}
    <div class="adm-grid">
      ${panel('Money received over time', line(d.series), true)}
      ${panel('By month', d.months.length ? table(['Month', 'Orders', 'Received'], d.months.map((m) => [period(m.label), m.orders, aed(m.received)])) : empty())}
      ${panel('By year', d.years.length ? table(['Year', 'Orders', 'Received'], d.years.map((y) => [y.label, y.orders, aed(y.received)])) : empty())}
    </div>
    <h2 class="adm-heading">Products</h2>
    <div class="adm-grid">
      ${panel('Custom orders and pre-made designs', donut(products.types, 'Orders by product type'))}
      ${panel('Standard and express custom orders', donut(products.delivery, 'Orders by delivery type'))}
      ${panel('Best-selling pre-made designs', bars(products.designs))}
      ${panel('Custom packages ordered', bars(products.packages))}
      ${panel('Custom order value by occasion', bars(products.occasions))}
      ${panel('Additional services bought', bars(products.services, (r) => html`${r.count}, ${aed(r.amount)}`, (r) => r.count))}
    </div>
    <h2 class="adm-heading">Customers</h2>
    ${minis([['New registrations', customers.registered], ['Customers ordering', customers.buyers],
      ['Returning customers', or(customers.returning, '%')], ['Average lifetime received', aed(customers.lifetime)]])}
    <div class="adm-grid">
      ${panel('Top customers by money received, all time', customers.top.length
        ? table(['Customer', 'Orders', 'Received'], customers.top.map((c) => [html`<a href="/admin/customers/${c.id}" translate="no">${c.name}</a>`, c.orders, aed(c.amount)]))
        : empty('No payments yet.'), true)}
    </div>
    <h2 class="adm-heading">Studio</h2>
    ${minis([['Waiting for approval', studio.waiting], ['Overdue orders', studio.overdue],
      ['Hours to approve', or(studio.approvalHours)], ['Approved orders confirmed', or(studio.conversion, '%')],
      ['Approved orders paid in full', or(studio.paidInFull, '%')], ['Cancelled or declined', or(studio.cancelled, '%')],
      ['Days from first payment to release', or(studio.productionDays)], ['Released on time', or(studio.onTime, '%')]])}
    <details class="adm-panel adm-data"><summary>How these are counted</summary>
      <ul>
        <li>Money is counted on the day it was received, in UAE time. Net is gross less refunds.</li>
        <li>Average order value uses orders placed in the chosen dates, without cancelled or declined ones.</li>
        <li>The period before is the same number of days, ending where the chosen dates begin.</li>
        <li>A returning customer ordered in the chosen dates and has more than one order.</li>
        <li>Released on time means the files were released on or before the delivery date.</li>
      </ul>
    </details>`);

  actions.querySelector('[data-export]').addEventListener('click', () => {
    const rows = [['Section', 'Item', 'Count', 'AED'], ['Dates', `${d.from} to ${d.to}`, '', '']];
    const add = (section, item, count = '', amount = '') => rows.push([section, item, count, amount]);
    for (const [k, v] of Object.entries(now)) add('Totals', k, ['orders', 'customers'].includes(k) ? v : '', ['orders', 'customers'].includes(k) ? '' : v);
    for (const [k, v] of Object.entries(revenue)) add('Revenue', k, '', v);
    for (const p of d.series) add('Received', p.label, '', p.amount);
    for (const m of d.months) add('Month', m.label, m.orders, m.received);
    for (const [section, list] of Object.entries(products)) for (const r of list) add(section, r.label, r.count, r.amount);
    for (const c of customers.top) add('Top customers', c.name, c.orders, c.amount);
    for (const [k, v] of Object.entries(studio)) add('Studio', k, v ?? '', '');
    saveCsv('analytics', rows);
    toast('Downloaded.');
  });
}
