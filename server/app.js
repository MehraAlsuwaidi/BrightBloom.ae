import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { openDb, DEFAULT_SETTINGS } from './db.js';
import { createAuth, normalisePhone, checkPassword, hashPassword, passwordMatches } from './auth.js';
import { HttpError } from './http.js';
import { createZiina } from './ziina.js';
import { createOrders, STATUSES, OCCASIONS } from './orders.js';
import { createStorage } from './storage.js';
import { createUploads, REFERENCE_RULES } from './uploads.js';
import { adminRoutes } from './admin.js';
import { can, permissions, staffRole } from './permissions.js';
import { mutable, remind } from './notices.js';
import { downloadable, paidInFull } from '../public/js/stages.js';
import { createWorkflow } from './workflow.js';

// Read this way, so Vercel knows to ship the file with the server.
const PAGE = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const PRIVACY = fs.readFileSync(new URL('./privacy.html', import.meta.url), 'utf8');

export function securityPolicy(extraConnect = '') {
  const blobFiles = 'https://*.public.blob.vercel-storage.com';
  return [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
    'font-src https://fonts.gstatic.com',
    `img-src 'self' data: blob: ${blobFiles}`,
    `media-src 'self' blob: ${blobFiles}`,
    `connect-src 'self' https://accounts.google.com/gsi/ https://vercel.com/api/blob/ ${extraConnect}`.trim(),
    'frame-src https://accounts.google.com/gsi/',
  ].join('; ');
}

export function createApp(config) {
  const db = openDb(config);
  const auth = createAuth(db, config);
  const ziina = createZiina(db, config);
  const storage = createStorage(config);
  const uploads = createUploads(db, storage);
  const orders = createOrders(db, ziina, uploads);
  const flow = createWorkflow(db, orders);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const blobApi = process.env.VERCEL_BLOB_API_URL; // only set when testing against a stand-in
  const policy = securityPolicy(blobApi ? new URL(blobApi).origin : '');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': policy,
    });
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  // On Vercel the public folder is served by its network, and these two lines do nothing.
  app.use(express.static(path.join(config.root, 'public'), { index: false }));
  app.use('/media', express.static(path.join(config.dataDir, 'uploads', 'public'), { index: false }));

  const api = express.Router();
  app.use('/api', api);

  api.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.body ||= {};
    await db.ready();
    next();
  });

  // ---------- Ziina webhook ----------
  // The body is only a hint. The order is marked paid after asking Ziina directly.
  api.post('/ziina/webhook', async (req, res) => {
    const id = req.body?.data?.id;
    const payment = typeof id === 'string' && await db.get('SELECT order_id FROM payments WHERE intent_id = ?', id);
    if (payment) await orders.syncPayment(payment.order_id);
    res.json({ ok: true });
  });

  // Other sites cannot send a custom header, which blocks cross-site form posts.
  api.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.get('x-bb') !== '1') throw new HttpError(403, 'Request blocked.');
    req.user = await auth.currentUser(req);
    next();
  });

  const signedIn = (req, res, next) => {
    if (!req.user) throw new HttpError(401, 'Sign in to continue.');
    next();
  };

  const publicUser = (u) => u && {
    id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, hasPassword: Boolean(u.password_hash),
    staffRole: staffRole(u), permissions: permissions(u), muted: (u.muted || '').split(',').filter(Boolean),
  };

  api.get('/site', async (req, res) => {
    const [{ prices, packages, daysOff, reminderDays, whatsapp, instagram, refundPolicy }, slides, gallery, products, faqs] = await Promise.all([
      db.settings(),
      db.all('SELECT id, word, subtitle, media FROM slides WHERE active = 1 ORDER BY sort, id'),
      db.all('SELECT id, title, description, category, featured, media, gallery FROM works WHERE active = 1 ORDER BY featured DESC, sort, id'),
      db.all('SELECT id, title, description, price, promo_price, category, needs, media FROM products WHERE active = 1 ORDER BY featured DESC, sort, id'),
      db.all('SELECT id, question, answer, topic FROM faqs WHERE active = 1 ORDER BY sort, id'),
    ]);
    res.json({
      user: publicUser(req.user),
      prices, packages, daysOff, reminderDays, whatsapp, instagram, refundPolicy, occasions: OCCASIONS, statuses: STATUSES, uploadRules: REFERENCE_RULES,
      googleClientId: config.googleClientId,
      demo: config.demo,
      slides, products, faqs,
      works: gallery.filter((w) => w.gallery === 'recent'), customWorks: gallery.filter((w) => w.gallery === 'custom'),
    });
  });

  // ---------- Accounts ----------
  api.post('/auth/google', async (req, res) => {
    const identity = await auth.googleIdentity(req.body.credential);
    res.json({ user: publicUser(await auth.signIn(res, identity)) });
  });

  api.post('/auth/demo-google', async (req, res) => {
    if (!config.demo) throw new HttpError(404, 'Not found.');
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter an email address.');
    res.json({ user: publicUser(await auth.signIn(res, { email, name: String(req.body.name || '').slice(0, 80) })) });
  });

  // Caps on guessing and on making accounts. Kept in the database because Vercel may run
  // several copies of the server.
  async function limit(key, most, minutes) {
    const since = Date.now() - minutes * 60_000;
    await db.run(`INSERT INTO rate (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN window_start < ? THEN 1 ELSE count + 1 END,
      window_start = CASE WHEN window_start < ? THEN excluded.window_start ELSE window_start END`,
      key, Date.now(), since, since);
    const { count } = await db.get('SELECT count FROM rate WHERE key = ?', key);
    if (count > most) throw new HttpError(429, 'Too many tries. Wait a while and try again.');
  }

  api.post('/auth/register', async (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(req.body.phone);
    checkPassword(req.body.password);
    if (req.body.accept !== true) throw new HttpError(400, 'Please agree to the Privacy Policy.');
    await limit(`signup:${req.ip}`, 20, 60);
    res.json({ user: publicUser(await auth.register(res, { phone, name, password: req.body.password })) });
  });

  api.post('/auth/login', async (req, res) => {
    const phone = normalisePhone(req.body.phone);
    await limit(`login-ip:${req.ip}`, 60, 15);
    await limit(`login:${phone}`, 8, 15);
    const user = await auth.logIn(res, { phone, password: req.body.password });
    await db.run('DELETE FROM rate WHERE key = ?', `login:${phone}`);
    res.json({ user: publicUser(user) });
  });

  api.post('/auth/signout', async (req, res) => {
    await auth.signOut(req, res);
    res.json({ ok: true });
  });

  api.post('/me/password', signedIn, async (req, res) => {
    await limit(`password:${req.user.id}`, 8, 15);
    if (!await passwordMatches(req.body.current, req.user.password_hash)) {
      throw new HttpError(400, 'Your current password is not right.');
    }
    await db.update('users', req.user.id, { password_hash: await hashPassword(req.body.password) });
    // Signs out everywhere else, then keeps this browser signed in.
    await db.run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
    await auth.logIn(res, { phone: req.user.phone, password: req.body.password });
    res.json({ ok: true });
  });

  api.patch('/me', signedIn, async (req, res) => {
    const changes = {};
    if (req.body.name !== undefined || req.body.muted === undefined) {
      changes.name = String(req.body.name || '').trim().slice(0, 80);
      if (!changes.name) throw new HttpError(400, 'Enter your name.');
    }
    if (req.body.muted !== undefined) {
      changes.muted = [req.body.muted].flat().filter((c) => mutable(req.user).includes(c)).join(',');
    }
    await db.update('users', req.user.id, changes);
    res.json({ user: publicUser({ ...req.user, ...changes }) });
  });

  // ---------- Notifications ----------
  api.get('/notifications', signedIn, async (req, res) => {
    if (req.user.role === 'admin') await remind(db, orders);
    const [items, { n }] = await Promise.all([
      db.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', req.user.id),
      db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', req.user.id),
    ]);
    res.json({ items, unread: n });
  });

  api.post('/notifications/read', signedIn, async (req, res) => {
    if (req.body.id) await db.run('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?', req.user.id, Number(req.body.id));
    else await db.run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id);
    res.json({ ok: true });
  });

  // ---------- Uploads ----------
  api.post('/uploads', signedIn, async (req, res) => {
    res.status(201).json(await uploads.start(req.user, req.body));
  });

  api.post('/uploads/blob', signedIn, async (req, res) => {
    if (storage.driver !== 'blob') throw new HttpError(404, 'Not found.');
    res.json(await storage.blobUpload(req, (key) => uploads.ticket(req.user, key)));
  });

  api.put('/uploads/local', signedIn, async (req, res) => {
    if (storage.driver !== 'local') throw new HttpError(404, 'Not found.');
    const ticket = await uploads.ticket(req.user, req.query.key);
    await storage.localUpload(req, ticket.key, ticket.maxBytes);
    res.json({ ok: true });
  });

  // ---------- Orders ----------
  const ownOrder = async (req) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', Number(req.params.id) || 0);
    if (!order || (order.user_id !== req.user.id && !can(req.user, 'orders.view'))) throw new HttpError(404, 'Order not found.');
    return order;
  };
  const orderById = async (id) => orders.view(await db.get('SELECT * FROM orders WHERE id = ?', id));

  api.post('/orders', signedIn, async (req, res) => {
    const id = await orders.createCustom(req.user, req.body);
    res.status(201).json({ order: await orderById(id) });
  });

  api.post('/purchases', signedIn, async (req, res) => {
    const id = await orders.createPurchase(req.user, req.body);
    res.status(201).json({ order: await orderById(id) });
  });

  api.get('/orders', signedIn, async (req, res) => {
    await orders.syncRecent(req.user.id);
    const rows = await db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', req.user.id);
    const list = await Promise.all(rows.map(orders.view));
    // Who in the studio has the order is not the customer's business.
    res.json({ orders: list.map(({ assigned_to: _, due_date: __, ...order }) => order) });
  });

  // Only the person who placed an order can accept its quotation or answer for it.
  const myOrder = async (req) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ? AND user_id = ?', Number(req.params.id) || 0, req.user.id);
    if (!order) throw new HttpError(404, 'Order not found.');
    return order;
  };
  api.post('/orders/:id/accept', signedIn, async (req, res) => {
    await flow.accept(await myOrder(req), req.user.id, req.body.version);
    res.json({ order: await orderById(Number(req.params.id)) });
  });
  api.post('/orders/:id/preview', signedIn, async (req, res) => {
    await flow.previewReply((await myOrder(req)).id, req.user, req.body);
    res.json({ ok: true });
  });

  api.post('/orders/:id/reply', signedIn, async (req, res) => {
    const order = await myOrder(req);
    await flow.reply(order, req.user.id, req.body, () => uploads.claim(req.user, req.body.references, 'reference', 6));
    res.json({ order: await orderById(order.id) });
  });

  const origin = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

  api.post('/orders/:id/pay', signedIn, async (req, res) => {
    const order = await ownOrder(req);
    res.json({ url: await orders.startPayment(order, origin(req), req.user.id, req.body) });
  });

  api.post('/orders/:id/verify', signedIn, async (req, res) => {
    const { id } = await ownOrder(req);
    await orders.syncPayment(id);
    res.json({ order: await orderById(id) });
  });

  api.post('/demo-pay/:intent', signedIn, async (req, res) => {
    if (ziina.mode !== 'demo') throw new HttpError(404, 'Not found.');
    const payment = await db.get(`SELECT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.intent_id = ? AND o.user_id = ?`, req.params.intent, req.user.id);
    if (!payment) throw new HttpError(404, 'Payment not found.');
    if (req.body.fail) await orders.failed(req.params.intent, 'failed');
    else await orders.credit(req.params.intent);
    res.json({ orderId: payment.order_id });
  });

  api.get('/files/:id', signedIn, async (req, res) => {
    const file = await db.get(`SELECT f.*, o.user_id, o.payment_status, o.refunded, o.total, o.kind AS order_kind,
      o.released_at, o.production_status, o.assigned_to FROM order_files f JOIN orders o ON o.id = f.order_id
      WHERE f.id = ?`, Number(req.params.id) || 0);
    const own = file?.user_id === req.user.id;
    // A designer reaches the files of the orders given to them, and no others.
    const making = Boolean(file) && file.assigned_to === req.user.id && can(req.user, 'orders.produce');
    const staff = can(req.user, 'orders.manage') || making;
    if (!file || (!own && !staff && !can(req.user, 'orders.view'))) throw new HttpError(404, 'File not found.');
    // Finished files go to the buyer once paid and released, and to the staff who handle them.
    if (file.kind === 'delivery' && !staff) {
      if (!own) throw new HttpError(404, 'File not found.');
      if (!downloadable({ ...file, kind: file.order_kind })) {
        throw new HttpError(402, paidInFull(file) ? 'These files have not been released yet.' : 'Pay for this order to download the file.');
      }
      await db.insert('downloads', { order_id: file.order_id, user_id: req.user.id, name: file.name, created_at: new Date().toISOString() });
    }
    await storage.download(res, file.file, file.name, { inline: file.kind === 'preview' });
  });

  api.use('/admin', signedIn, adminRoutes({ db, orders, uploads, storage }));
  api.use(() => { throw new HttpError(404, 'Not found.'); });

  // A plain page, so Google's reviewers can read it without running the app.
  app.get('/privacy', async (req, res) => {
    // The policy must load even if the database is down.
    const { whatsapp, instagram } = await db.ready().then(() => db.settings()).catch(() => DEFAULT_SETTINGS);
    const links = [
      config.contactEmail && `email <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>`,
      `<a href="https://wa.me/${encodeURIComponent(whatsapp)}">WhatsApp</a>`,
      `<a href="${encodeURI(instagram)}">Instagram</a>`,
    ].filter(Boolean);
    res.type('html').send(PRIVACY.replace('<!--contact-->', `Reach BrightBloom by ${links.join(' or ')}.`));
  });

  const home = config.siteVerification
    ? PAGE.replace('<!--site-verification-->', `<meta name="google-site-verification" content="${config.siteVerification}">`)
    : PAGE;

  // Every other address is a page of the app.
  app.use((req, res) => {
    if (req.method !== 'GET' || path.extname(req.path)) return res.status(404).type('text').send('Not found');
    res.type('html').send(home);
  });

  app.use((error, req, res, next) => {
    const status = error.status || 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on our side. Try again.' : error.message });
  });

  app.locals.db = db;
  return app;
}
