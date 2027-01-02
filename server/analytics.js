// Sales and studio figures. Every one is worked out from stored orders, the money ledger and order history.
import { dateRange, uaeDay } from './overview.js';

const DAY = 86_400_000;
const shift = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const sum = (list, pick = (x) => x) => list.reduce((total, item) => total + pick(item), 0);
const dead = (o) => ['declined', 'cancelled'].includes(o.status);
/** A share as a whole percentage, or null when there is nothing to take a share of. */
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const mean = (list, places = 1) => (list.length ? Number((sum(list) / list.length).toFixed(places)) : null);

/** Count and order value for each key, largest first. */
function group(orders, keyOf) {
  const out = new Map();
  for (const o of orders) {
    const label = keyOf(o);
    const row = out.get(label) || { label, count: 0, amount: 0 };
    row.count += 1;
    row.amount += o.total;
    out.set(label, row);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/** The headline figures for one span of days. */
function figures({ orders, money, customers }, from, to) {
  const within = (day) => day >= from && day <= to;
  const taken = money.filter((t) => within(t.day));
  const placed = orders.filter((o) => within(uaeDay(o.created_at)));
  const live = placed.filter((o) => !dead(o));
  const gross = sum(taken.filter((t) => t.amount > 0), (t) => t.amount);
  const refunds = -sum(taken.filter((t) => t.amount < 0), (t) => t.amount);
  return {
    gross, refunds, net: gross - refunds,
    orders: placed.length,
    average: live.length ? Math.round(sum(live, (o) => o.total) / live.length) : 0,
    customers: customers.filter((c) => within(uaeDay(c.created_at))).length,
  };
}

export function analytics({ orders, ledger, customers, events, query }) {
  const span = dateRange(query);
  const { from, to, today } = span;
  const within = (day) => day >= from && day <= to;
  const money = ledger.map((t) => ({ ...t, day: uaeDay(t.created_at) }));
  const data = { orders, money, customers };
  const byId = new Map(orders.map((o) => [o.id, o]));

  const now = figures(data, from, to);
  // The same number of days, ending where these begin.
  let previous = null;
  if (from !== '0000-01-01') {
    const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    previous = { from: shift(from, -days), to: shift(from, -1) };
    Object.assign(previous, figures(data, previous.from, previous.to));
  }

  // Money over time: by day, or by month once the span is long. Empty periods stay, so gaps show.
  const taken = money.filter((t) => within(t.day));
  const start = from === '0000-01-01' ? money.reduce((a, t) => (t.day < a ? t.day : a), today) : from;
  const end = to > today ? today : to;
  const monthly = (Date.parse(end) - Date.parse(start)) / DAY > 62;
  const key = (day) => (monthly ? day.slice(0, 7) : day);
  const series = new Map();
  for (let day = start; day <= end && series.size < 400; day = shift(day, 1)) series.set(key(day), 0);
  for (const t of taken) if (series.has(key(t.day))) series.set(key(t.day), series.get(key(t.day)) + t.amount);

  // The last twelve months and every year with anything in it, whatever dates are chosen.
  const period = (length) => {
    const out = new Map();
    const row = (label) => out.get(label) || out.set(label, { label, orders: 0, received: 0 }).get(label);
    for (const o of orders) row(uaeDay(o.created_at).slice(0, length)).orders += 1;
    for (const t of money) row(t.day.slice(0, length)).received += t.amount;
    return [...out.values()].sort((a, b) => b.label.localeCompare(a.label));
  };

  // Deposits and balances: on an order paid in two parts, the first payment and the later ones.
  const first = new Map();
  for (const t of money) if (t.amount > 0 && !first.has(t.order_id)) first.set(t.order_id, t);
  const received = taken.filter((t) => t.amount > 0).map((t) => {
    const o = byId.get(t.order_id);
    const split = o && o.kind !== 'product' && !o.payment.express;
    return { ...t, part: !split ? 'full' : first.get(t.order_id)?.created_at === t.created_at && t.amount < o.total ? 'deposit' : first.get(t.order_id)?.created_at === t.created_at ? 'full' : 'final' };
  });
  const part = (name) => sum(received.filter((t) => t.part === name), (t) => t.amount);
  const surcharge = (o) => sum(o.details.lines.filter((l) => l.label === 'Express delivery'), (l) => l.amount);
  // The express fee counts in the span the express order was first paid.
  const express = orders.filter((o) => first.has(o.id) && within(first.get(o.id).day));

  const placed = orders.filter((o) => within(uaeDay(o.created_at)));
  const live = placed.filter((o) => !dead(o));
  const custom = live.filter((o) => o.kind !== 'product');

  // Customers.
  const everyOrder = Map.groupBy(orders.filter((o) => !dead(o)), (o) => o.user_id);
  const buyers = [...new Set(live.map((o) => o.user_id))];
  const lifetime = new Map();
  for (const t of money) {
    const o = byId.get(t.order_id);
    if (o) lifetime.set(o.user_id, (lifetime.get(o.user_id) || 0) + t.amount);
  }
  const name = new Map(customers.map((c) => [c.id, c.name || c.email || c.phone]));
  const paying = [...lifetime].filter(([id, amount]) => name.has(id) && amount > 0).sort((a, b) => b[1] - a[1]);

  // The studio.
  const approved = new Map();
  const released = new Map();
  for (const e of events) {
    if (e.type === 'release') released.set(e.order_id, e.created_at);
    else if (!approved.has(e.order_id)) approved.set(e.order_id, e.created_at);
  }
  const accepted = custom.filter((o) => o.approval_status === 'approved');
  const between = (a, b, unit) => (Date.parse(b) - Date.parse(a)) / unit;
  const dated = custom.filter((o) => released.has(o.id) && o.details.neededBy);
  const done = ['delivered', 'completed'];

  return {
    ...span,
    now, previous,
    series: [...series].map(([label, amount]) => ({ label, amount })),
    months: period(7).slice(0, 12),
    years: period(4),
    revenue: {
      outstanding: sum(orders.filter((o) => ['approved', 'completed'].includes(o.status)), (o) => o.payment.remaining),
      deposits: part('deposit'), finals: part('final'), inFull: part('full'),
      express: sum(express, surcharge),
    },
    products: {
      designs: group(live.filter((o) => o.kind === 'product'), (o) => o.details.title).slice(0, 8),
      packages: group(custom, (o) => o.details.title).slice(0, 8),
      types: group(live, (o) => (o.kind === 'product' ? 'Pre-made designs' : 'Custom orders')),
      occasions: group(custom, (o) => o.details.occasion || 'Not stated'),
      delivery: group(custom, (o) => (o.payment.express ? 'Express' : 'Standard')),
      // Everything after the first line of a quotation was added to the package.
      services: [...custom.flatMap((o) => o.details.lines.slice(1)).reduce((out, l) => {
        const row = out.get(l.label) || { label: l.label, count: 0, amount: 0 };
        row.count += 1;
        row.amount += l.amount;
        return out.set(l.label, row);
      }, new Map()).values()].sort((a, b) => b.count - a.count || b.amount - a.amount),
    },
    customers: {
      registered: now.customers,
      returning: percent(buyers.filter((id) => (everyOrder.get(id)?.length || 0) > 1).length, buyers.length),
      buyers: buyers.length,
      lifetime: paying.length ? Math.round(sum(paying, ([, amount]) => amount) / paying.length) : 0,
      top: paying.slice(0, 8).map(([id, amount]) => ({ id, name: name.get(id), amount, orders: everyOrder.get(id)?.length || 0 })),
    },
    studio: {
      waiting: orders.filter((o) => o.approval_status === 'pending' && o.status === 'pending').length,
      overdue: orders.filter((o) => !dead(o) && o.details.neededBy && o.details.neededBy < today && !done.includes(o.production_status)
        && o.status !== 'completed').length,
      approvalHours: mean(custom.filter((o) => approved.has(o.id)).map((o) => between(o.created_at, approved.get(o.id), 3_600_000))),
      conversion: percent(accepted.filter((o) => o.payment.paid > 0).length, accepted.length),
      paidInFull: percent(accepted.filter((o) => o.payment_status === 'paid').length, accepted.length),
      cancelled: percent(placed.filter(dead).length, placed.length),
      productionDays: mean(custom.filter((o) => released.has(o.id) && first.has(o.id))
        .map((o) => between(first.get(o.id).created_at, released.get(o.id), DAY))),
      onTime: percent(dated.filter((o) => uaeDay(released.get(o.id)) <= o.details.neededBy).length, dated.length),
      released: dated.length,
    },
  };
}
