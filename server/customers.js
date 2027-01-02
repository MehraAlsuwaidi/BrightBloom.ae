// The customer directory: who they are, what they have ordered and what the team wrote about them.
import { HttpError } from './http.js';
import { can } from './permissions.js';
import { normalisePhone } from './auth.js';

/** Paid this much or more, in AED, and a customer counts as high value. */
export const HIGH_VALUE = 2000;
const OPEN = ['pending', 'approved', 'on_hold'];
const live = (o) => !['declined', 'cancelled'].includes(o.status);

/** Figures for one customer, from their order views. Money only for those who may see it. */
function figures(orders, createdAt, money) {
  const counted = orders.filter(live);
  const paid = orders.reduce((sum, o) => sum + o.payment.paid - (o.refunded || 0), 0);
  const owed = orders.filter((o) => o.status !== 'pending' && live(o)).reduce((sum, o) => sum + o.payment.remaining, 0);
  const segments = [
    Date.now() - Date.parse(createdAt) < 30 * 86_400_000 && 'new',
    counted.length > 1 && 'returning',
    orders.some((o) => OPEN.includes(o.status)) && 'active',
    money && owed > 0 && 'owing',
    money && paid >= HIGH_VALUE && 'high',
  ].filter(Boolean);
  return {
    orders: orders.length,
    active: orders.filter((o) => OPEN.includes(o.status)).length,
    completed: orders.filter((o) => o.status === 'completed').length,
    segments,
    ...(money && { paid, owed, average: counted.length ? Math.round(counted.reduce((s, o) => s + o.total, 0) / counted.length) : 0 }),
  };
}

export function customerRoutes(router, { db, orders, needs, audit, allOrders }) {
  const find = async (id) => {
    const user = await db.get("SELECT id, name, email, phone, created_at, blocked FROM users WHERE id = ? AND role = 'customer'", Number(id) || 0);
    if (!user) throw new HttpError(404, 'Customer not found.');
    return user;
  };

  router.get('/customers', needs('customers.view'), async (req, res) => {
    const money = can(req.user, 'money.view');
    const [users, list] = await Promise.all([
      db.all("SELECT id, name, email, phone, created_at, blocked FROM users WHERE role = 'customer' ORDER BY id DESC"),
      allOrders(),
    ]);
    const theirs = Map.groupBy(list, (o) => o.user_id);
    res.json({ highValue: HIGH_VALUE, customers: users.map((u) => ({ ...u, ...figures(theirs.get(u.id) || [], u.created_at, money) })) });
  });

  router.get('/customers/:id', needs('customers.view'), async (req, res) => {
    const money = can(req.user, 'money.view');
    const user = await find(req.params.id);
    const own = (await allOrders()).filter((o) => o.user_id === user.id);
    const [history, notes] = await Promise.all([
      // What was said, either way.
      db.all(`SELECT e.order_id, e.type, e.summary, e.data, e.created_at, u.name FROM order_events e
        JOIN orders o ON o.id = e.order_id LEFT JOIN users u ON u.id = e.user_id
        WHERE o.user_id = ? AND e.type IN ('message', 'reply', 'revision_request', 'preview_approved', 'approve', 'revision', 'decline', 'hold')
        ORDER BY e.id DESC LIMIT 100`, user.id),
      db.all(`SELECT n.kind, n.body, n.created_at, u.name FROM customer_notes n LEFT JOIN users u ON u.id = n.author_id
        WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 100`, user.id),
    ]);
    const talk = [
      ...history.map((e) => ({ order: e.order_id, title: e.summary, text: JSON.parse(e.data).message || '', by: e.name, at: e.created_at })),
      ...notes.filter((n) => n.kind === 'message').map((n) => ({ order: null, title: 'Message to the customer', text: n.body, by: n.name, at: n.created_at })),
    ].filter((entry) => entry.text).sort((a, b) => b.at.localeCompare(a.at));
    res.json({
      customer: { ...user, ...figures(own, user.created_at, money) },
      orders: own.map((o) => ({
        id: o.id, number: o.number, title: o.details.title, status: o.status, created_at: o.created_at,
        ...(money && { total: o.total, paid: o.payment.paid - (o.refunded || 0), payment: o.paymentState }),
      })),
      files: own.flatMap((o) => [...o.references, ...o.deliveries].map((f) => ({ id: f.id, name: f.name, kind: f.kind, order: o.number }))),
      talk,
      notes: notes.filter((n) => n.kind === 'note').map((n) => ({ text: n.body, by: n.name, at: n.created_at })),
    });
  });

  const write = (user, author, kind, body) => db.insert('customer_notes',
    { user_id: user.id, author_id: author.id, kind, body, created_at: new Date().toISOString() });
  const said = (body) => {
    const text = String(body.text || '').trim().slice(0, 1000);
    if (!text) throw new HttpError(400, 'Write something first.');
    return text;
  };

  router.post('/customers/:id/note', needs('customers.manage'), async (req, res) => {
    const user = await find(req.params.id);
    await write(user, req.user, 'note', said(req.body));
    await audit(req, 'Added a customer note', user.name || user.email || user.phone);
    res.json({ ok: true });
  });

  router.post('/customers/:id/message', needs('customers.manage'), async (req, res) => {
    const user = await find(req.params.id);
    const text = said(req.body);
    await write(user, req.user, 'message', text);
    await orders.notify(user.id, 'A message from BrightBloom', text, '/notifications');
    await audit(req, 'Messaged a customer', user.name || user.email || user.phone);
    res.json({ ok: true });
  });

  router.patch('/customers/:id', needs('customers.manage'), async (req, res) => {
    const user = await find(req.params.id);
    const changes = {};
    if (req.body.name !== undefined) {
      changes.name = String(req.body.name).trim().slice(0, 80);
      if (!changes.name) throw new HttpError(400, 'Enter a name.');
    }
    // The email or number is how they sign in, so only those who manage accounts may change it.
    const email = req.body.email === undefined ? user.email || '' : String(req.body.email).trim().toLowerCase();
    const phone = req.body.phone === undefined ? user.phone || '' : String(req.body.phone).trim() && normalisePhone(req.body.phone);
    if (email !== (user.email || '') || phone !== (user.phone || '')) {
      if (!can(req.user, 'accounts')) throw new HttpError(403, 'Your role does not allow this.');
      if (!email && !phone) throw new HttpError(400, 'An account needs an email or a mobile number.');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter an email address.');
      const taken = await db.get('SELECT id FROM users WHERE id != ? AND (email = ? OR phone = ?)', user.id, email || null, phone || null);
      if (taken) throw new HttpError(409, 'Another account uses that email or number.');
      Object.assign(changes, { email: email || null, phone: phone || null });
      await db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    }
    await db.update('users', user.id, changes);
    await audit(req, 'Changed a customer’s details', changes.name || user.name || user.phone || user.email);
    res.json({ ok: true });
  });
}
