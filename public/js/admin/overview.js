// The first screen: what the business has taken, what is waiting, and what is coming.
import { html, state, api, aed, when, go } from '../core.js';
import { showDate } from '../pricing.js';
import { may, pendingBadge } from './shell.js';

export const RANGES = [
  ['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'],
  ['lastMonth', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom dates'],
];
const METHODS = { ziina: 'Ziina', manual: 'Recorded by staff', earlier: 'Before this ledger', refund: 'Refund' };

const card = (label, value, href, note) => {
  const inside = html`<span>${label}</span><strong>${value}</strong>${note && html`<small>${note}</small>`}`;
  return href ? html`<a class="adm-kpi" href="${href}">${inside}</a>` : html`<div class="adm-kpi">${inside}</div>`;
};
const panel = (title, body, wide) => html`<section class="adm-panel ${wide ? 'is-wide' : ''}"><h2>${title}</h2>${body}</section>`;
const empty = (text) => html`<p class="adm-empty">${text}</p>`;

/** Horizontal bars, each measured against the largest. */
function bars(rows, label, value, shown) {
  const top = Math.max(1, ...rows.map(value));
  return html`<ul class="adm-bars">${rows.map((row) => html`
    <li><span>${label(row)}</span><b>${shown(row)}</b><i style="width:${Math.round((value(row) / top) * 100)}%"></i></li>`)}</ul>`;
}

function chart(series) {
  const top = Math.max(0, ...series.map((p) => p.amount));
  if (!top) return empty('No money received in these dates.');
  const name = (label) => (label.length === 7 ? `${label.slice(5)}-${label.slice(0, 4)}` : showDate(label));
  return html`
    <div class="adm-chart" role="img" aria-label="Money received over time" dir="ltr">
      ${series.map((p) => html`<span title="${`${name(p.label)}: AED ${p.amount.toLocaleString('en-AE')}`}"><i style="height:${Math.max(0, Math.round((p.amount / top) * 100))}%"></i></span>`)}
    </div>
    <p class="adm-axis" dir="ltr"><span>${name(series[0].label)}</span><span>${`Highest AED ${top.toLocaleString('en-AE')}`}</span><span>${name(series.at(-1).label)}</span></p>`;
}

const orderRows = (list, extra) => html`<ul class="adm-list">${list.map((o) => html`
  <li><a href="${`/admin/orders?q=${o.number}`}">
    <span><b>${o.number}, ${o.name}</b><small>${extra(o)}</small></span>
    <em class="status ${o.status}">${state.site.statuses[o.status]}</em></a></li>`)}</ul>`;

export async function overviewPage(content, actions) {
  const query = new URLSearchParams(location.search);
  const data = await api(`/admin/overview?${query}`);
  const { counts: n, money } = data;
  pendingBadge(n.pending);

  actions.innerHTML = String(html`
    <form class="adm-range">
      <label>Dates<select name="range">${RANGES.map(([k, v]) => html`<option value="${k}" ${k === (query.get('range') || '30d') ? 'selected' : ''}>${v}</option>`)}</select></label>
      <label data-custom>From<input type="date" name="from" value="${query.get('from') || ''}"></label>
      <label data-custom>To<input type="date" name="to" value="${query.get('to') || ''}"></label>
    </form>`);
  const form = actions.querySelector('form');
  const custom = () => actions.querySelectorAll('[data-custom]').forEach((el) => { el.hidden = form.range.value !== 'custom'; });
  custom();
  form.addEventListener('change', () => {
    custom();
    const values = new URLSearchParams(new FormData(form));
    if (values.get('range') !== 'custom') { values.delete('from'); values.delete('to'); }
    else if (!values.get('from') || !values.get('to')) return;
    go(`/admin?${values}`, { replace: true });
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  content.innerHTML = String(html`
    <div class="adm-kpis">
      ${money && card('Money received', aed(money.received), '', 'In the chosen dates')}
      ${card('Orders placed', n.orders, '/admin/orders', 'In the chosen dates')}
      ${card('Pending approval', n.pending, may('orders.manage') ? '/admin/approvals' : '/admin/orders?status=pending', 'Now')}
      ${money && card('Awaiting upfront payment', n.awaitingUpfront, '/admin/orders?view=upfront', 'Now')}
      ${money && card('Confirmed, in progress', n.inProgress, '/admin/orders?view=progress', 'Now')}
      ${money && card('Outstanding balances', aed(money.outstanding), '/admin/orders?view=owing', `${money.owingOrders} orders`)}
    </div>
    <dl class="adm-minis">
      ${[['Approved', n.approved], ['On hold', n.onHold], ['Completed', n.completed], money && ['Fully paid', n.fullyPaid],
        ['Registered customers', n.customers], money && ['Average order value', aed(money.average)],
        ['Express orders', n.express], ['Due in 14 days', n.upcoming]].filter(Boolean)
        .map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}
    </dl>
    <div class="adm-grid">
      ${money && panel('Revenue', chart(money.series), true)}
      ${panel(`Needs attention (${data.attentionTotal})`, data.attention.length
        ? orderRows(data.attention, (o) => o.why) : empty('Nothing is waiting on you.'))}
      ${panel('Upcoming deliveries', data.upcoming.length
        ? orderRows(data.upcoming, (o) => html`<span dir="ltr">${showDate(o.neededBy)}</span> ${o.express && html`<span>Express</span>`}`)
        : empty('No deliveries due in the next 14 days.'))}
      ${panel('Orders by status', n.orders
        ? bars(Object.entries(data.statuses), ([k]) => state.site.statuses[k], ([, v]) => v, ([, v]) => v)
        : empty('No orders in these dates.'))}
      ${panel('Custom packages ordered', data.packages.length
        ? bars(data.packages, (r) => r.title, (r) => r.count, (r) => (money ? `${r.count}, ${aed(r.amount)}` : r.count))
        : empty('No package orders in these dates.'))}
      ${panel('Ready-made designs ordered', data.products.length
        ? bars(data.products, (r) => r.title, (r) => r.count, (r) => (money ? `${r.count}, ${aed(r.amount)}` : r.count))
        : empty('No ready-made orders in these dates.'))}
      ${panel('Recent orders', data.recent.length
        ? orderRows(data.recent, (o) => html`${o.title}, ${when(o.createdAt)}`) : empty('No orders yet.'))}
      ${money && panel('Recent transactions', money.transactions.length
        ? html`<ul class="adm-list">${money.transactions.map((t) => html`
          <li><a href="${`/admin/orders?q=${t.number}`}"><span><b>${t.number}, ${t.name}</b><small>${METHODS[t.method]}, ${when(t.createdAt)}</small></span><em>${aed(t.amount)}</em></a></li>`)}</ul>`
        : empty('No money received in these dates.'))}
      ${panel('Recent staff activity', data.activity.length
        ? html`<ul class="adm-list">${data.activity.map((a) => html`
          <li><div><span><b>${a.action}</b><small>${a.detail}</small></span><em><span translate="no">${a.name || a.email || a.phone}</span><br>${when(a.created_at)}</em></div></li>`)}</ul>`
        : empty('Nothing recorded yet.'))}
    </div>`);
}
