// The money side: every payment, refund and failed attempt, and the totals for a span of dates.
import { dateRange, uaeDay } from './overview.js';

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

/** `orders` are as orders.view returns them; `attempts` are payments that failed or were abandoned. */
export function finance({ orders, ledger, attempts, query }) {
  const span = dateRange({ ...query, range: query.range || 'all' });
  const within = (iso) => uaeDay(iso) >= span.from && uaeDay(iso) <= span.to;
  const byId = new Map(orders.map((o) => [o.id, o]));
  const of = (row) => {
    const order = byId.get(row.order_id);
    return { orderId: row.order_id, number: order?.number || `BB-${1000 + row.order_id}`, customer: order?.name || '' };
  };
  const received = ledger.filter((t) => within(t.created_at));
  const money = received.filter((t) => t.amount > 0);
  const typed = (type) => sum(money.filter((t) => t.type === type), (t) => t.amount);

  const rows = [
    ...received.map((t) => ({
      ...of(t), ref: `TX-${1000 + t.id}`, date: t.created_at, type: t.type, amount: Math.abs(t.amount), method: t.method,
      status: t.amount < 0 ? 'Refunded' : 'Successful', gateway: t.reference || '', note: t.note,
    })),
    ...attempts.filter((a) => within(a.created_at)).map((a) => ({
      ...of(a), ref: `PA-${a.intent_id.slice(-6)}`, date: a.created_at, type: a.type, amount: a.amount / 100, method: 'ziina',
      status: a.state === 'failed' ? 'Failed' : 'Cancelled', gateway: a.intent_id, note: '',
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const quoted = orders.filter((o) => within(o.created_at) && !['declined', 'cancelled'].includes(o.status));
  const gross = sum(money, (t) => t.amount);
  const refunds = -sum(received.filter((t) => t.amount < 0), (t) => t.amount);
  // The surcharge counts once, in the span where the first money for that order arrived.
  const first = new Map();
  for (const t of ledger) if (t.amount > 0 && !first.has(t.order_id)) first.set(t.order_id, t.created_at);
  const express = sum([...first].filter(([, at]) => within(at)), ([id]) =>
    byId.get(id)?.details.lines.find((l) => l.label === 'Express delivery')?.amount || 0);

  return {
    ...span,
    today: uaeDay(new Date().toISOString()),
    rows,
    totals: {
      quoted: sum(quoted, (o) => o.total),
      confirmed: sum(quoted.filter((o) => o.confirmed), (o) => o.total),
      gross, deposits: typed('deposit'), balances: typed('balance'), full: typed('full'),
      outstanding: sum(orders.filter((o) => ['approved', 'completed'].includes(o.status)), (o) => o.payment.remaining),
      express, refunds, net: gross - refunds,
    },
  };
}
