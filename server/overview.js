// The figures on the admin's first screen, all worked out from stored records.
const DAY = 86_400_000;
/** The calendar day in the UAE, as YYYY-MM-DD. */
export const uaeDay = (iso) => new Date(new Date(iso).getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
const shift = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));

export const RANGES = ['today', '7d', '30d', 'month', 'lastMonth', 'year', 'all', 'custom'];

export function dateRange({ range = '30d', from, to }, today = uaeDay(new Date().toISOString())) {
  const first = `${today.slice(0, 7)}-01`;
  const spans = {
    today: [today, today],
    '7d': [shift(today, -6), today],
    '30d': [shift(today, -29), today],
    month: [first, today],
    lastMonth: [`${shift(first, -1).slice(0, 7)}-01`, shift(first, -1)],
    year: [`${today.slice(0, 4)}-01-01`, today],
    all: ['0000-01-01', '9999-12-31'],
    custom: isDay(from) && isDay(to) ? (from <= to ? [from, to] : [to, from]) : null,
  };
  const name = spans[range] ? range : '30d';
  return { range: name, from: spans[name][0], to: spans[name][1], today };
}

const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);

/** Group money by day, or by month once the span is long. Empty days are kept, so gaps show. */
function series(entries, { from, to, today }) {
  const start = from === '0000-01-01' ? entries.reduce((a, e) => (e.day < a ? e.day : a), today) : from;
  const end = to > today ? today : to;
  const monthly = (Date.parse(end) - Date.parse(start)) / DAY > 62;
  const key = (day) => (monthly ? day.slice(0, 7) : day);
  const out = new Map();
  for (let day = start; day <= end && out.size < 400; day = shift(day, 1)) out.set(key(day), 0);
  for (const entry of entries) if (out.has(key(entry.day))) out.set(key(entry.day), out.get(key(entry.day)) + entry.amount);
  return [...out].map(([label, amount]) => ({ label, amount }));
}

/** `orders` are as orders.view returns them; `ledger` is the transactions table. */
export function overview({ orders, ledger, customers, activity, query, money }) {
  const span = dateRange(query);
  const { from, to, today } = span;
  const within = (day) => day >= from && day <= to;

  const placed = orders.filter((o) => within(uaeDay(o.created_at)));
  const received = ledger.map((t) => ({ ...t, day: uaeDay(t.created_at) })).filter((t) => within(t.day));

  const open = orders.filter((o) => !['completed', 'declined', 'cancelled'].includes(o.status));
  const awaitingUpfront = orders.filter((o) => o.status === 'approved' && o.payment.paid < o.payment.deposit);
  const inProgress = orders.filter((o) => o.status === 'approved' && o.payment.paid >= o.payment.deposit);
  const owing = orders.filter((o) => ['approved', 'completed'].includes(o.status) && o.payment.remaining > 0);
  const dated = open.filter((o) => o.details.neededBy).sort((a, b) => a.details.neededBy.localeCompare(b.details.neededBy));
  const upcoming = dated.filter((o) => o.details.neededBy >= today && o.details.neededBy <= shift(today, 14));
  const overdue = dated.filter((o) => o.details.neededBy < today);

  const brief = (o) => ({
    id: o.id, number: o.number, name: o.name, title: o.details.title, status: o.status,
    createdAt: o.created_at, neededBy: o.details.neededBy || '', express: o.payment.express,
    ...(money && { total: o.total, paid: o.payment.paid, remaining: o.payment.remaining }),
  });

  const byTitle = (list) => {
    const out = new Map();
    for (const o of list) {
      const row = out.get(o.details.title) || { title: o.details.title, count: 0, amount: 0 };
      row.count += 1;
      row.amount += o.payment.paid;
      out.set(o.details.title, row);
    }
    return [...out.values()].sort((a, b) => b.count - a.count || b.amount - a.amount).slice(0, 5)
      .map((row) => (money ? row : { title: row.title, count: row.count }));
  };

  const attention = [
    ...overdue.map((o) => ({ ...brief(o), why: 'Delivery date has passed' })),
    ...orders.filter((o) => o.approval_status === 'pending' && o.status === 'pending').map((o) => ({ ...brief(o), why: 'Waiting for your approval' })),
    ...awaitingUpfront.map((o) => ({ ...brief(o), why: 'Approved, waiting for the upfront payment' })),
    ...orders.filter((o) => o.status === 'completed' && o.payment.remaining > 0).map((o) => ({ ...brief(o), why: 'Completed, waiting for the balance' })),
  ];

  return {
    ...span,
    counts: {
      orders: placed.length,
      pending: orders.filter((o) => o.approval_status === 'pending').length,
      awaitingUpfront: awaitingUpfront.length,
      inProgress: inProgress.length,
      approved: orders.filter((o) => o.status === 'approved').length,
      onHold: orders.filter((o) => o.status === 'on_hold').length,
      completed: orders.filter((o) => o.status === 'completed').length,
      fullyPaid: orders.filter((o) => o.payment_status === 'paid').length,
      cancelled: orders.filter((o) => o.status === 'cancelled').length,
      express: placed.filter((o) => o.payment.express).length,
      upcoming: upcoming.length,
      customers,
    },
    money: money ? {
      received: sum(received, (t) => t.amount),
      outstanding: sum(owing, (o) => o.payment.remaining),
      owingOrders: owing.length,
      average: placed.length ? Math.round(sum(placed, (o) => o.total) / placed.length) : 0,
      series: series(received, span),
      transactions: received.slice(-8).reverse().map((t) => {
        const order = orders.find((o) => o.id === t.order_id);
        return { amount: t.amount, method: t.method, createdAt: t.created_at, number: order?.number, name: order?.name };
      }),
    } : null,
    statuses: Object.fromEntries(['pending', 'approved', 'on_hold', 'completed', 'declined', 'cancelled'].map((s) => [s, placed.filter((o) => o.status === s).length])),
    packages: byTitle(placed.filter((o) => o.kind !== 'product')),
    products: byTitle(placed.filter((o) => o.kind === 'product')),
    attention: attention.slice(0, 8),
    attentionTotal: attention.length,
    recent: orders.slice(0, 6).map(brief),
    upcoming: upcoming.slice(0, 6).map(brief),
    activity,
  };
}
