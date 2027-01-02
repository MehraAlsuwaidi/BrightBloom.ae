import express from 'express';
import crypto from 'node:crypto';
import { normalisePhone, hashPassword } from './auth.js';
import { HttpError } from './http.js';
import { can, staffRole, STAFF_ROLES } from './permissions.js';
import { overview } from './overview.js';
import { finance } from './finance.js';
import { createWorkflow } from './workflow.js';
import { DEFAULT_PRICES } from '../public/js/pricing.js';

// What the admin can edit in each content list.
const CONTENT = {
  slides: { text: { word: 24, subtitle: 200 }, required: ['word'], media: true },
  works: { text: { title: 120, description: 200 }, required: ['title'], media: true },
  products: { text: { title: 120, description: 500 }, required: ['title'], media: true, price: true },
  faqs: { text: { question: 200, answer: 2000, topic: 24 }, required: ['question', 'answer'] },
};

export function adminRoutes({ db, orders, uploads, storage }) {
  const router = express.Router();
  const flow = createWorkflow(db, orders);
  router.use((req, res, next) => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only.');
    next();
  });
  const needs = (permission) => (req, res, next) => {
    if (!can(req.user, permission)) throw new HttpError(403, 'Your role does not allow this.');
    next();
  };
  const audit = (req, action, detail = '', orderId = null) => db.insert('audit_log',
    { user_id: req.user.id, action, detail: String(detail).slice(0, 200), order_id: orderId, created_at: new Date().toISOString() });

  /** Staff without sight of money get the order without any. */
  const forStaff = (user, order) => {
    if (can(user, 'money.view')) return order;
    const { total, paid, payment, details, payment_status: _, paymentState: __, ...rest } = order;
    return {
      ...rest,
      payment: { express: payment.express },
      details: { ...details, rates: undefined, lines: details.lines.map(({ label }) => ({ label })) },
    };
  };
  const allOrders = async () => {
    await orders.syncRecent();
    const rows = await db.all(`SELECT o.*, u.email AS account_email, u.phone AS account_phone
      FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC`);
    return Promise.all(rows.map(orders.view));
  };

  // ---------- Overview and search ----------
  router.get('/overview', needs('orders.view'), async (req, res) => {
    const money = can(req.user, 'money.view');
    const [list, ledger, { n }, activity] = await Promise.all([
      allOrders(),
      money ? db.all('SELECT order_id, amount, method, created_at FROM transactions ORDER BY created_at, id') : [],
      db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'"),
      db.all(`SELECT a.action, a.detail, a.order_id, a.created_at, u.name, u.email, u.phone
        FROM audit_log a JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 8`),
    ]);
    // What staff did about money is for those who may see money.
    res.json(overview({ orders: list, ledger, customers: n, money, query: req.query,
      activity: money ? activity : activity.filter((row) => !row.action.startsWith('Recorded')) }));
  });

  router.get('/search', needs('orders.view'), async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ results: [] });
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const number = /^(?:bb-?)?(\d{4,})$/i.exec(q);
    const found = await db.all(`SELECT id, name, phone FROM orders WHERE name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR id = ?
      ORDER BY id DESC LIMIT 6`, like, like, number ? Number(number[1]) - 1000 : 0);
    const results = found.map((o) => ({ kind: 'Order', title: `BB-${1000 + o.id}, ${o.name}`, note: o.phone, href: `/admin/orders?q=BB-${1000 + o.id}` }));
    if (can(req.user, 'accounts')) {
      for (const u of await db.all(`SELECT name, email, phone FROM users WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' LIMIT 5`, like, like, like)) {
        const who = u.email || u.phone;
        results.push({ kind: 'Account', title: u.name || who, note: who, href: `/admin/users?q=${encodeURIComponent(who)}` });
      }
    }
    if (can(req.user, 'content')) {
      for (const p of await db.all("SELECT title FROM products WHERE title LIKE ? ESCAPE '\\' LIMIT 5", like)) {
        results.push({ kind: 'Product', title: p.title, note: '', href: '/admin/products' });
      }
    }
    res.json({ results });
  });

  // ---------- Orders ----------
  router.get('/orders', needs('orders.view'), async (req, res) => {
    res.json({ orders: (await allOrders()).map((order) => forStaff(req.user, order)) });
  });

  const findOrder = flow.get;
  const staffList = () => db.all("SELECT id, name, email, phone FROM users WHERE role = 'admin' AND blocked = 0 ORDER BY name");

  router.get('/staff', needs('orders.view'), async (req, res) => {
    res.json({ staff: await staffList() });
  });

  router.get('/orders/:id', needs('orders.view'), async (req, res) => {
    await orders.syncPayment(Number(req.params.id) || 0);
    const order = await findOrder(req.params.id);
    const [view, customer, events, staff, ledger] = await Promise.all([
      orders.view(order),
      db.get('SELECT id, name, email, phone, created_at, (SELECT COUNT(*) FROM orders o WHERE o.user_id = users.id) AS orders FROM users WHERE id = ?', order.user_id),
      db.all(`SELECT e.type, e.summary, e.data, e.internal, e.created_at, u.name, u.email, u.phone
        FROM order_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.order_id = ? ORDER BY e.id DESC`, order.id),
      staffList(),
      can(req.user, 'money.view') ? db.all('SELECT amount, method, type, note, reference, created_at FROM transactions WHERE order_id = ? ORDER BY id', order.id) : [],
    ]);
    const money = can(req.user, 'money.view');
    // Other open orders wanted on the same day, to judge whether the studio can take this one.
    const due = view.details.neededBy;
    const sameDay = due ? (await db.all("SELECT details FROM orders WHERE id != ? AND status IN ('pending', 'approved')", order.id))
      .filter((row) => JSON.parse(row.details).neededBy === due).length : 0;
    res.json({
      order: forStaff(req.user, view), customer, staff, sameDay, transactions: ledger,
      // Without sight of money, the history keeps what happened and leaves out the sums.
      events: events.map((e) => {
        const data = JSON.parse(e.data);
        return { ...e, data: money ? data : { message: data.message, version: data.version, neededBy: data.neededBy } };
      }),
    });
  });

  const act = (path, permission, run) => router.post(`/orders/:id/${path}`, needs(permission), async (req, res) => {
    const order = await findOrder(req.params.id);
    const label = await run(order.id, req);
    if (label) await audit(req, label, `BB-${1000 + order.id}`, order.id);
    res.json({ ok: true });
  });
  act('approval', 'orders.manage', async (id, req) => {
    await flow.approval(id, req.user.id, req.body);
    return { approve: 'Approved a request', revision: 'Asked for changes', hold: 'Put a request on hold', decline: 'Declined a request', reopen: 'Reopened a request' }[req.body.action];
  });
  act('quotation', 'orders.manage', async (id, req) => { await flow.quotation(id, req.user.id, req.body); return 'Updated a quotation'; });
  act('production', 'orders.manage', async (id, req) => { await flow.production(id, req.user.id, req.body); return 'Changed a production stage'; });
  act('note', 'orders.manage', async (id, req) => { await flow.note(id, req.user.id, req.body.text); return 'Added an internal note'; });
  act('message', 'orders.manage', async (id, req) => { await flow.message(id, req.user.id, req.body.text); return 'Sent a message on an order'; });
  act('assign', 'orders.manage', async (id, req) => { await flow.assign(id, req.user.id, req.body.userId); return 'Assigned an order'; });

  router.post('/assign', needs('orders.manage'), async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 100) : [];
    if (!ids.length) throw new HttpError(400, 'Choose at least one order.');
    for (const id of ids) await flow.assign(id, req.user.id, req.body.userId);
    await audit(req, 'Assigned orders', `${ids.length} orders`);
    res.json({ ok: true });
  });

  router.post('/orders/:id/refund', needs('money.record'), async (req, res) => {
    const order = await findOrder(req.params.id);
    await orders.refund(order.id, req.body, req.user.id);
    await audit(req, 'Recorded a refund', `BB-${1000 + order.id}: AED ${Number(req.body.amount)}`, order.id);
    res.json({ ok: true });
  });

  router.get('/transactions', needs('money.view'), async (req, res) => {
    const [list, ledger, attempts] = await Promise.all([
      allOrders(),
      db.all('SELECT * FROM transactions ORDER BY created_at, id'),
      db.all("SELECT * FROM payments WHERE counted = 0 AND state != '' ORDER BY created_at"),
    ]);
    res.json(finance({ orders: list, ledger, attempts, query: req.query }));
  });

  router.post('/orders/:id/paid', needs('money.record'), async (req, res) => {
    const { id } = await findOrder(req.params.id);
    const amount = await orders.markPaid(id, req.user.id); // for cash or bank transfer
    if (amount) await audit(req, 'Recorded a payment', `BB-${1000 + id}: AED ${amount}`, id);
    res.json({ ok: true });
  });

  router.post('/orders/:id/delivery', needs('orders.manage'), async (req, res) => {
    const order = await findOrder(req.params.id);
    const [file] = await uploads.claim(req.user, req.body.key, 'delivery');
    if (!file) throw new HttpError(400, 'Choose a file to deliver.');
    await db.insert('order_files', { order_id: order.id, kind: 'delivery', file: file.key, name: file.name });
    await audit(req, 'Uploaded a finished file', `BB-${1000 + order.id}: ${file.name}`, order.id);
    await orders.event(order.id, req.user.id, 'file', `Uploaded ${file.name}`);
    await orders.notify(order.user_id, `A file was added to BB-${1000 + order.id}`,
      order.payment_status === 'paid' ? 'Download it from My orders.' : 'Pay for the order to download it.');
    res.json({ ok: true });
  });

  // ---------- Accounts ----------
  router.get('/users', needs('accounts'), async (req, res) => {
    res.json({
      users: await db.all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.staff_role, u.blocked, u.created_at,
        u.phone IS NOT NULL AS can_reset,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders FROM users u ORDER BY u.id DESC`),
    });
  });

  router.patch('/users/:id', needs('accounts'), async (req, res) => {
    const id = Number(req.params.id) || 0;
    const account = await db.get('SELECT * FROM users WHERE id = ?', id);
    if (!account) throw new HttpError(404, 'Account not found.');
    if (id === req.user.id) throw new HttpError(400, 'You cannot change your own role or block yourself.');
    const changes = {};
    // 'customer', or a staff role. 'admin' on its own still means full access.
    const role = req.body.role === 'admin' ? 'owner' : req.body.role;
    if (role === 'customer') Object.assign(changes, { role: 'customer', staff_role: '' });
    else if (Object.hasOwn(STAFF_ROLES, role || '')) Object.assign(changes, { role: 'admin', staff_role: role });
    if (typeof req.body.blocked === 'boolean') changes.blocked = req.body.blocked ? 1 : 0;
    await db.update('users', id, changes);
    if (changes.blocked) await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    const who = account.name || account.email || account.phone;
    if (changes.role && (changes.role !== account.role || changes.staff_role !== staffRole(account))) {
      await audit(req, 'Changed an account role', `${who}: ${STAFF_ROLES[changes.staff_role] || 'Customer'}`);
    }
    if (changes.blocked !== undefined) await audit(req, changes.blocked ? 'Blocked an account' : 'Unblocked an account', who);
    res.json({ ok: true });
  });

  // There is no SMS or email to reset a password with, so an admin gives a temporary one.
  router.post('/users/:id/password', needs('accounts'), async (req, res) => {
    const id = Number(req.params.id) || 0;
    const account = await db.get('SELECT phone FROM users WHERE id = ?', id);
    if (!account?.phone) throw new HttpError(404, 'That account does not sign in with a password.');
    if (id === req.user.id) throw new HttpError(400, 'Change your own password under Manage account.');
    const password = crypto.randomBytes(9).toString('base64url');
    await db.update('users', id, { password_hash: await hashPassword(password) });
    await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    await db.run('DELETE FROM rate WHERE key = ?', `login:${account.phone}`);
    await audit(req, 'Gave a temporary password', account.phone);
    res.json({ password });
  });

  router.post('/notify', needs('notify'), async (req, res) => {
    const title = String(req.body.title || '').trim().slice(0, 120);
    const body = String(req.body.body || '').trim().slice(0, 500);
    if (!title || !body) throw new HttpError(400, 'Write a title and a message.');
    // One statement, however many accounts there are.
    const sent = await db.run(`INSERT INTO notifications (user_id, title, body, link, created_at)
      SELECT id, ?, ?, '/notifications', ? FROM users WHERE blocked = 0`, title, body, new Date().toISOString());
    await audit(req, 'Sent a notification to everyone', title);
    res.json({ sent });
  });

  // ---------- Settings ----------
  router.put('/settings', needs('settings'), async (req, res) => {
    const prices = {};
    for (const key of Object.keys(DEFAULT_PRICES)) {
      const value = Number(req.body.prices?.[key]);
      if (!Number.isInteger(value) || value < 0 || value > 100_000) throw new HttpError(400, 'Prices must be whole dirhams.');
      prices[key] = value;
    }
    const whatsapp = normalisePhone(req.body.whatsapp).slice(1);
    const instagram = String(req.body.instagram || '').trim();
    if (!/^https:\/\/(www\.)?instagram\.com\//.test(instagram)) throw new HttpError(400, 'Enter your Instagram link.');
    await db.setSetting('prices', prices);
    await db.setSetting('whatsapp', whatsapp);
    await db.setSetting('instagram', instagram);
    if (req.body.refundPolicy !== undefined) await db.setSetting('refundPolicy', String(req.body.refundPolicy).trim().slice(0, 2000));
    await audit(req, 'Changed prices or contact settings');
    res.json({ ok: true });
  });

  // ---------- Hero slides, portfolio, products, FAQs ----------
  function readRow(kind, body, existing) {
    const spec = CONTENT[kind];
    const row = {};
    for (const [field, max] of Object.entries(spec.text)) {
      if (body[field] !== undefined) row[field] = String(body[field]).trim().slice(0, max);
    }
    for (const field of spec.required) {
      if (!(row[field] ?? existing?.[field])) throw new HttpError(400, `Enter the ${field}.`);
    }
    if (body.sort !== undefined) row.sort = Math.trunc(Number(body.sort)) || 0;
    if (body.active !== undefined) row.active = ['true', '1', true, 1].includes(body.active) ? 1 : 0;
    if (spec.price) {
      const price = Number(body.price ?? existing?.price);
      if (!Number.isInteger(price) || price < 2) throw new HttpError(400, 'The price must be at least AED 2.');
      row.price = price;
    }
    return row;
  }

  const spec = (kind) => {
    if (!Object.hasOwn(CONTENT, kind)) throw new HttpError(404, 'Not found.');
    return CONTENT[kind];
  };
  const find = async (kind, id) => {
    const item = await db.get(`SELECT * FROM ${kind} WHERE id = ?`, Number(id) || 0);
    if (!item) throw new HttpError(404, 'Item not found.');
    return item;
  };

  router.get('/content/:kind', needs('content'), async (req, res) => {
    spec(req.params.kind);
    res.json({ items: await db.all(`SELECT * FROM ${req.params.kind} ORDER BY sort, id`) });
  });

  async function save(req, res) {
    const { kind, id } = req.params;
    const { media: wantsMedia, price: hasDelivery } = spec(kind);
    const existing = id ? await find(kind, id) : null;
    const row = readRow(kind, req.body, existing);
    if (wantsMedia && !req.body.mediaKey && !existing) throw new HttpError(400, 'Choose a 9:16 image or video.');
    const [media] = wantsMedia ? await uploads.claim(req.user, req.body.mediaKey, 'media') : [];
    if (media) row.media = media.url;
    const [file] = hasDelivery ? await uploads.claim(req.user, req.body.deliveryKey, 'delivery') : [];
    if (file) {
      row.delivery_file = file.key;
      row.delivery_name = file.name;
    }
    if (existing) {
      await db.update(kind, existing.id, row);
      // Past orders still show a product's old picture, so keep its files.
      if (row.media && kind !== 'products') await storage.removePublic(existing.media);
    } else {
      await db.insert(kind, row);
    }
    await audit(req, existing ? 'Edited content' : 'Added content', `${kind}: ${row.title || row.question || existing?.title || existing?.question || existing?.word || ''}`);
    res.json({ ok: true });
  }

  router.post('/content/:kind', needs('content'), save);
  router.patch('/content/:kind/:id', needs('content'), save);

  router.delete('/content/:kind/:id', needs('content'), async (req, res) => {
    const { kind, id } = req.params;
    spec(kind);
    const existing = await find(kind, id);
    await db.run(`DELETE FROM ${kind} WHERE id = ?`, existing.id);
    if (kind !== 'products') await storage.removePublic(existing.media);
    await audit(req, 'Deleted content', `${kind}: ${existing.title || existing.question || existing.word || ''}`);
    res.json({ ok: true });
  });

  return router;
}
