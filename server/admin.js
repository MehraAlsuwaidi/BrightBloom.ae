import express from 'express';
import crypto from 'node:crypto';
import { normalisePhone, hashPassword } from './auth.js';
import { HttpError } from './http.js';
import { can, staffRole, STAFF_ROLES } from './permissions.js';
import { overview } from './overview.js';
import { finance } from './finance.js';
import { createWorkflow } from './workflow.js';
import { OCCASIONS } from './orders.js';
import { customerRoutes } from './customers.js';
import { analytics } from './analytics.js';
import { DEFAULT_PRICES, DEFAULT_PACKAGES, MAX_CHARACTERS } from '../public/js/pricing.js';

// What the admin can edit in each content list.
const STATES = ['draft', 'published', 'unpublished', 'archived'];
const TYPES = ['', 'video', 'invitation', 'image'];
const yes = (value) => (['true', '1', true, 1].includes(value) ? 1 : 0);
const CONTENT = {
  slides: { text: { word: 24, subtitle: 200 }, required: ['word'], media: true },
  recent: { table: 'works', gallery: 'recent', text: { title: 120, description: 200 }, required: ['title'], media: true, states: true, category: true, featured: true },
  custom: { table: 'works', gallery: 'custom', text: { title: 120, description: 200 }, required: ['title'], media: true, states: true, category: true, featured: true },
  products: { text: { title: 120, description: 500, needs: 200 }, required: ['title'], media: true, price: true, states: true, category: true, featured: true },
  faqs: { text: { question: 200, answer: 2000, topic: 24 }, required: ['question', 'answer'], states: true },
};

export function adminRoutes({ db, orders, uploads, storage }) {
  const router = express.Router();
  const flow = createWorkflow(db, orders);
  router.use((req, res, next) => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only.');
    next();
  });
  const needs = (permission) => (req, res, next) => {
    if (![permission].flat().some((p) => can(req.user, p))) throw new HttpError(403, 'Your role does not allow this.');
    next();
  };
  const audit = (req, action, detail = '', orderId = null) => db.insert('audit_log',
    { user_id: req.user.id, action, detail: String(detail).slice(0, 2000), order_id: orderId, created_at: new Date().toISOString() });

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

  router.get('/analytics', needs('money.view'), async (req, res) => {
    const [list, ledger, customers, events] = await Promise.all([
      allOrders(),
      db.all('SELECT order_id, amount, method, type, created_at FROM transactions ORDER BY created_at, id'),
      db.all("SELECT id, name, email, phone, created_at FROM users WHERE role = 'customer'"),
      db.all("SELECT order_id, type, summary, created_at FROM order_events WHERE type IN ('approve', 'release') ORDER BY id"),
    ]);
    res.json(analytics({ orders: list, ledger, customers, events, query: req.query }));
  });

  router.get('/search', needs('orders.view'), async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ results: [] });
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const number = /^(?:bb-?)?(\d{4,})$/i.exec(q);
    const found = await db.all(`SELECT id, name, phone FROM orders WHERE name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR id = ?
      ORDER BY id DESC LIMIT 6`, like, like, number ? Number(number[1]) - 1000 : 0);
    const results = found.map((o) => ({ kind: 'Order', title: `BB-${1000 + o.id}, ${o.name}`, note: o.phone, href: `/admin/orders?q=BB-${1000 + o.id}` }));
    if (can(req.user, 'customers.view')) {
      for (const u of await db.all(`SELECT id, name, email, phone FROM users WHERE role = 'customer' AND (name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\') LIMIT 5`, like, like, like)) {
        results.push({ kind: 'Customer', title: u.name || u.email || u.phone, note: u.email || u.phone, href: `/admin/customers/${u.id}` });
      }
    }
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
      downloads: await db.all('SELECT name, created_at FROM downloads WHERE order_id = ? ORDER BY id DESC LIMIT 50', order.id),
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
  // Designers work only on the orders given to them; managers on any.
  const DESIGNER_STAGES = ['in_production', 'preview_ready', 'revising', 'design_completed'];
  const produce = (path, run) => router.post(`/orders/:id/${path}`, needs('orders.produce'), async (req, res) => {
    const order = await findOrder(req.params.id);
    mine(req.user, order);
    const label = await run(order, req);
    await audit(req, label, `BB-${1000 + order.id}`, order.id);
    res.json({ ok: true });
  });
  const mine = (user, order) => {
    if (!can(user, 'orders.manage') && order.assigned_to !== user.id) throw new HttpError(404, 'Order not found.');
  };
  produce('production', async (order, req) => {
    if (!can(req.user, 'orders.manage')) {
      if (!DESIGNER_STAGES.includes(req.body.stage)) throw new HttpError(403, 'Your role does not allow this.');
      if (!DESIGNER_STAGES.includes(order.production_status) && order.production_status !== 'queued') {
        throw new HttpError(403, 'Your role does not allow this.');
      }
    }
    await flow.production(order.id, req.user.id, req.body);
    return 'Changed a production stage';
  });
  produce('preview', async (order, req) => {
    const [file] = await uploads.claim(req.user, req.body.key, 'preview');
    if (!file) throw new HttpError(400, 'Choose a preview.');
    await flow.addPreview(order.id, req.user.id, file);
    return 'Uploaded a preview';
  });
  router.delete('/orders/:id/files/:file', needs('orders.manage'), async (req, res) => {
    const order = await findOrder(req.params.id);
    const file = await db.get("SELECT * FROM order_files WHERE id = ? AND order_id = ? AND kind IN ('preview', 'delivery')",
      Number(req.params.file) || 0, order.id);
    if (!file) throw new HttpError(404, 'File not found.');
    await db.run('DELETE FROM order_files WHERE id = ?', file.id);
    await audit(req, 'Removed a file from an order', `BB-${1000 + order.id}: ${file.name}`, order.id);
    res.json({ ok: true });
  });

  // ---------- The studio's work: board, calendar and a designer's job sheet ----------
  router.get('/schedule', needs(['orders.view', 'orders.produce']), async (req, res) => {
    const all = can(req.user, 'orders.view');
    const list = (await allOrders()).filter((o) => o.approval_status !== 'declined' && o.production_status !== 'cancelled'
      && (all || o.assigned_to === req.user.id));
    const staff = (await staffList()).map(({ id, name, email, phone }) => ({ id, name: name || (all ? email || phone : 'Team member') }));
    res.json({
      staff, daysOff: (await db.settings()).daysOff,
      jobs: list.map((o) => ({
        id: o.id, number: o.number, name: o.name, title: o.details.title, neededBy: o.details.neededBy || '',
        requestedDate: o.details.requestedDate || '', express: o.payment.express, approval: o.approval_status,
        production: o.production_status, confirmed: o.confirmed, assigned: o.assigned_to, due: o.due_date,
      })),
    });
  });

  router.get('/jobs/:id', needs('orders.produce'), async (req, res) => {
    const row = await findOrder(req.params.id);
    mine(req.user, row);
    const o = await orders.view(row);
    const events = await db.all(`SELECT e.type, e.summary, e.data, e.created_at, u.name FROM order_events e
      LEFT JOIN users u ON u.id = e.user_id WHERE e.order_id = ?
      AND e.type IN ('note', 'production', 'preview', 'preview_approved', 'revision_request', 'release', 'deadline') ORDER BY e.id DESC`, o.id);
    const { title, occasion, characters, colours, brief, neededBy } = o.details;
    res.json({
      job: {
        id: o.id, number: o.number, name: o.name, title, occasion, characters, colours, brief, neededBy, express: o.payment.express,
        production_status: o.production_status, approval_status: o.approval_status, confirmed: o.confirmed, due_date: o.due_date,
        released_at: o.released_at, preview_answer: o.preview_answer, references: o.references, previews: o.previews, deliveries: o.deliveries,
      },
      events: events.map((e) => ({ ...e, data: { message: JSON.parse(e.data).message } })),
    });
  });

  produce('note', async (order, req) => { await flow.note(order.id, req.user.id, req.body.text); return 'Added an internal note'; });
  act('message', 'orders.manage', async (id, req) => { await flow.message(id, req.user.id, req.body.text); return 'Sent a message on an order'; });
  act('release', 'orders.manage', async (id, req) => { await flow.release(id, req.user.id); return 'Released finished files'; });
  act('deadline', 'orders.manage', async (id, req) => { await flow.deadline(id, req.user.id, req.body.date); return 'Set a studio deadline'; });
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

  router.post('/orders/:id/delivery', needs('orders.produce'), async (req, res) => {
    const order = await findOrder(req.params.id);
    mine(req.user, order);
    // Once released, only a manager may add to what the customer downloads.
    if (order.released_at && !can(req.user, 'orders.manage')) throw new HttpError(403, 'Your role does not allow this.');
    const [file] = await uploads.claim(req.user, req.body.key, 'delivery');
    if (!file) throw new HttpError(400, 'Choose a file to deliver.');
    await db.insert('order_files', { order_id: order.id, kind: 'delivery', file: file.key, name: file.name });
    await audit(req, 'Uploaded a finished file', `BB-${1000 + order.id}: ${file.name}`, order.id);
    await orders.event(order.id, req.user.id, 'file', `Uploaded ${file.name}`);
    // Made-to-order files are announced when they are released.
    if (order.kind === 'product') {
      await orders.notify(order.user_id, `A file was added to BB-${1000 + order.id}`,
        order.payment_status === 'paid' ? 'Download it from My orders.' : 'Pay for the order to download it.');
    }
    res.json({ ok: true });
  });

  customerRoutes(router, { db, orders, needs, audit, allOrders });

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

  // A new team member gets a temporary password to pass on; there is no email or SMS to invite with.
  router.post('/users', needs('accounts'), async (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const phone = normalisePhone(req.body.phone);
    const role = String(req.body.role || '');
    if (!name) throw new HttpError(400, 'Enter a name.');
    if (!Object.hasOwn(STAFF_ROLES, role)) throw new HttpError(400, 'Choose a role.');
    if (await db.get('SELECT id FROM users WHERE phone = ?', phone)) {
      throw new HttpError(409, 'That number already has an account. Change its role in the list.');
    }
    const password = crypto.randomBytes(9).toString('base64url');
    await db.insert('users', { name, phone, role: 'admin', staff_role: role, password_hash: await hashPassword(password), created_at: new Date().toISOString() });
    await audit(req, 'Added a team member', `${name}: ${STAFF_ROLES[role]}`);
    res.json({ password });
  });

  router.get('/users/:id/activity', needs('accounts'), async (req, res) => {
    res.json({ activity: await db.all('SELECT action, detail, created_at FROM audit_log WHERE user_id = ? ORDER BY id DESC LIMIT 50',
      Number(req.params.id) || 0) });
  });

  router.post('/users/:id/signout', needs('accounts'), async (req, res) => {
    const id = Number(req.params.id) || 0;
    if (id === req.user.id) throw new HttpError(400, 'Use Sign out for your own account.');
    await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    await audit(req, 'Signed an account out everywhere', String(id));
    res.json({ ok: true });
  });

  router.post('/notify', needs('notify'), async (req, res) => {
    const title = String(req.body.title || '').trim().slice(0, 120);
    const body = String(req.body.body || '').trim().slice(0, 500);
    if (!title || !body) throw new HttpError(400, 'Write a title and a message.');
    // One statement, however many accounts there are.
    const sent = await db.run(`INSERT INTO notifications (user_id, title, body, link, category, created_at)
      SELECT id, ?, ?, '/notifications', 'announcements', ? FROM users WHERE blocked = 0 AND muted NOT LIKE '%announcements%'`,
      title, body, new Date().toISOString());
    await audit(req, 'Sent a notification to everyone', title);
    res.json({ sent });
  });

  // ---------- Settings ----------
  router.put('/settings', needs('settings'), async (req, res) => {
    const whatsapp = normalisePhone(req.body.whatsapp).slice(1);
    const instagram = String(req.body.instagram || '').trim();
    if (!/^https:\/\/(www\.)?instagram\.com\//.test(instagram)) throw new HttpError(400, 'Enter your Instagram link.');
    await db.setSetting('whatsapp', whatsapp);
    await db.setSetting('instagram', instagram);
    if (req.body.refundPolicy !== undefined) await db.setSetting('refundPolicy', String(req.body.refundPolicy).trim().slice(0, 2000));
    if (req.body.daysOff !== undefined) {
      const dates = (Array.isArray(req.body.daysOff.dates) ? req.body.daysOff.dates : []).map(String);
      if (dates.length > 200 || dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) {
        throw new HttpError(400, 'Write each closed date as DD-MM-YYYY.');
      }
      const weekdays = [...new Set((Array.isArray(req.body.daysOff.weekdays) ? req.body.daysOff.weekdays : []).map(Number))]
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      if (weekdays.length > 6) throw new HttpError(400, 'Leave at least one day of the week open.');
      await db.setSetting('daysOff', { dates: [...new Set(dates)].sort(), weekdays });
    }
    if (req.body.reminderDays !== undefined) {
      const days = Number(req.body.reminderDays);
      if (!Number.isInteger(days) || days < 0 || days > 30) throw new HttpError(400, 'Remind from 0 to 30 days ahead.');
      await db.setSetting('reminderDays', days);
    }
    await audit(req, 'Changed contact or policy settings');
    res.json({ ok: true });
  });

  // ---------- Packages and prices ----------
  const whole = (value, least, most, message) => {
    const n = Number(value);
    if (value === '' || !Number.isInteger(n) || n < least || n > most) throw new HttpError(400, message);
    return n;
  };

  router.get('/pricing', needs('settings'), async (req, res) => {
    const { prices, packages } = await db.settings();
    const history = await db.all(`SELECT a.detail, a.created_at, u.name, u.email, u.phone FROM audit_log a
      LEFT JOIN users u ON u.id = a.user_id WHERE a.action = 'Changed prices' ORDER BY a.id DESC LIMIT 30`);
    res.json({ prices, packages, history });
  });

  router.put('/pricing', needs('settings'), async (req, res) => {
    const before = await db.settings();
    const prices = {};
    for (const key of Object.keys(DEFAULT_PRICES)) prices[key] = whole(req.body.prices?.[key], 0, 100_000, 'Prices must be whole dirhams.');
    const packages = {};
    for (const key of Object.keys(DEFAULT_PACKAGES)) {
      const p = req.body.packages?.[key] || {};
      const name = String(p.name || '').trim().slice(0, 40);
      const items = (Array.isArray(p.items) ? p.items : []).map((i) => String(i).trim().slice(0, 80)).filter(Boolean).slice(0, 10);
      if (!name || !items.length) throw new HttpError(400, 'Each package needs a name and what it includes.');
      if (!['none', 'normal', 'custom'].includes(p.logo)) throw new HttpError(400, 'Choose the logo each package includes.');
      packages[key] = {
        name, items, logo: p.logo, card: Boolean(p.card), active: Boolean(p.active),
        description: String(p.description || '').trim().slice(0, 200),
        characters: whole(p.characters, 1, MAX_CHARACTERS, `Characters must be from 1 to ${MAX_CHARACTERS}.`),
        discount: whole(p.discount, 0, 100_000, 'A discount must be whole dirhams.'),
        sort: whole(p.sort, 0, 99, 'The position must be a number.'),
      };
      if (prices[key] - packages[key].discount < 2) throw new HttpError(400, `${name} must cost at least AED 2 after its discount.`);
    }
    // What changed, in words, for the history. Orders already placed keep their own prices.
    const changes = [
      ...Object.keys(prices).filter((k) => prices[k] !== before.prices[k]).map((k) => `${k}: ${before.prices[k]} → ${prices[k]}`),
      ...Object.keys(packages).flatMap((k) => Object.keys(packages[k])
        .filter((f) => JSON.stringify(packages[k][f]) !== JSON.stringify(before.packages[k][f]))
        .map((f) => `${k} ${f}: ${[before.packages[k][f]].flat().join(', ')} → ${[packages[k][f]].flat().join(', ')}`)),
    ];
    if (changes.length) {
      await db.batch([
        ...[['prices', prices], ['packages', packages]].map(([key, value]) =>
          ['INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]]),
      ]);
      await audit(req, 'Changed prices', changes.join('; ').slice(0, 2000));
    }
    res.json({ ok: true, changed: changes.length });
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
    if (body.active !== undefined) {
      row.active = yes(body.active);
      if (spec.states) row.state = row.active ? 'published' : 'unpublished';
    }
    if (spec.states && body.state !== undefined) {
      if (!STATES.includes(body.state)) throw new HttpError(400, 'Choose a status.');
      row.state = body.state;
      // Only published items are on the site.
      row.active = body.state === 'published' ? 1 : 0;
    }
    if (spec.category && body.category !== undefined) {
      if (body.category && !OCCASIONS.includes(body.category)) throw new HttpError(400, 'Choose a category.');
      row.category = body.category;
    }
    if (spec.featured && body.featured !== undefined) row.featured = yes(body.featured);
    if (spec.price) {
      const price = Number(body.price ?? existing?.price);
      if (!Number.isInteger(price) || price < 2) throw new HttpError(400, 'The price must be at least AED 2.');
      row.price = price;
      const promo = Number(body.promo_price ?? existing?.promo_price ?? 0);
      if (!Number.isInteger(promo) || promo < 0 || (promo && (promo < 2 || promo >= price))) {
        throw new HttpError(400, 'The sale price must be at least AED 2 and less than the price.');
      }
      row.promo_price = promo;
      if (body.type !== undefined) {
        if (!TYPES.includes(body.type)) throw new HttpError(400, 'Choose a type.');
        row.type = body.type;
      }
    }
    return row;
  }

  const spec = (kind) => {
    if (!Object.hasOwn(CONTENT, kind)) throw new HttpError(404, 'Not found.');
    return { table: kind, ...CONTENT[kind] };
  };
  // Both galleries live in one table; each sees only its own rows.
  const own = (kind) => (spec(kind).gallery ? ` AND gallery = '${spec(kind).gallery}'` : '');
  const find = async (kind, id) => {
    const item = await db.get(`SELECT * FROM ${spec(kind).table} WHERE id = ?${own(kind)}`, Number(id) || 0);
    if (!item) throw new HttpError(404, 'Item not found.');
    return item;
  };
  /** Removes an uploaded picture or video once nothing shows it any more. */
  const discard = async (url) => {
    const used = await db.get(`SELECT 1 FROM works WHERE media = ? UNION SELECT 1 FROM products WHERE media = ?
      UNION SELECT 1 FROM slides WHERE media = ?`, url, url, url);
    if (!used) await storage.removePublic(url);
  };

  router.get('/content/:kind', needs('content'), async (req, res) => {
    const { kind } = req.params;
    const { table, states, price } = spec(kind);
    let items = await db.all(`SELECT * FROM ${table} WHERE 1 = 1${own(kind)} ORDER BY sort, id`);
    if (states) items = items.map((item) => ({ ...item, state: item.state || (item.active ? 'published' : 'unpublished') }));
    if (price && can(req.user, 'money.view')) {
      const sales = await db.all(`SELECT product_id, COUNT(*) AS sold,
        SUM((CASE WHEN payment_status = 'paid' THEN total ELSE paid END) - refunded) AS revenue
        FROM orders WHERE kind = 'product' AND (paid > 0 OR payment_status = 'paid') GROUP BY product_id`);
      items = items.map((item) => {
        const row = sales.find((s) => s.product_id === item.id);
        return { ...item, sold: row?.sold || 0, revenue: row?.revenue || 0 };
      });
    }
    res.json({ items });
  });

  router.post('/content/:kind/order', needs('content'), async (req, res) => {
    const { kind } = req.params;
    spec(kind);
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Number.isInteger).slice(0, 500) : [];
    if (!ids.length) throw new HttpError(400, 'Nothing to reorder.');
    await db.batch(ids.map((id, i) => [`UPDATE ${spec(kind).table} SET sort = ? WHERE id = ?${own(kind)}`, [i, id]]));
    await audit(req, 'Reordered content', kind);
    res.json({ ok: true });
  });

  router.post('/content/:kind/:id/duplicate', needs('content'), async (req, res) => {
    const { kind, id } = req.params;
    // Only products: a copy of anything else would share a file that deleting either would remove.
    if (kind !== 'products') throw new HttpError(404, 'Not found.');
    const { id: _, ...row } = await find(kind, id);
    await db.insert(kind, { ...row, title: `${row.title} (copy)`.slice(0, 120), state: 'draft', active: 0 });
    await audit(req, 'Duplicated content', `${kind}: ${row.title}`);
    res.json({ ok: true });
  });

  async function save(req, res) {
    const { kind, id } = req.params;
    const { table, gallery, media: wantsMedia, price: hasDelivery } = spec(kind);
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
      await db.update(table, existing.id, row);
      // Past orders still show a product's old picture, so keep its files.
      if (row.media && kind !== 'products') await discard(existing.media);
    } else {
      await db.insert(table, { ...row, ...(gallery && { gallery }) });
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
    if (kind === 'products' && await db.get('SELECT id FROM orders WHERE product_id = ?', existing.id)) {
      throw new HttpError(409, 'This design has orders. Archive it instead.');
    }
    await db.run(`DELETE FROM ${spec(kind).table} WHERE id = ?`, existing.id);
    if (kind !== 'products' && existing.media) await discard(existing.media);
    await audit(req, 'Deleted content', `${kind}: ${existing.title || existing.question || existing.word || ''}`);
    res.json({ ok: true });
  });

  return router;
}
