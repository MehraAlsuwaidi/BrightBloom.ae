import express from 'express';
import path from 'node:path';
import { openDb } from './db.js';
import { createAuth, HttpError, normalisePhone } from './auth.js';
import { createZiina } from './ziina.js';
import { createOrders, STATUSES, OCCASIONS } from './orders.js';
import { createUploader, removeFiles } from './uploads.js';
import { adminRoutes } from './admin.js';

export function createApp(config) {
  const db = openDb(config.dataDir);
  const auth = createAuth(db, config);
  const ziina = createZiina(db, config);
  const orders = createOrders(db, ziina);

  // Catches payments where the buyer never came back and no webhook arrived.
  if (ziina.mode === 'live') {
    setInterval(async () => {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const open = db.all(`SELECT DISTINCT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.payment_status != 'paid' AND p.created_at > ?`, since);
      for (const { order_id: id } of open) await orders.syncPayment(id).catch((e) => console.error(e.message));
    }, 180_000).unref();
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self' https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
        "font-src https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "connect-src 'self' https://accounts.google.com/gsi/",
        "frame-src https://accounts.google.com/gsi/",
      ].join('; '),
    });
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(config.root, 'public'), { index: false }));
  app.use('/media', express.static(path.join(config.dataDir, 'uploads', 'public'), { index: false }));
  app.get('/pricing.js', (req, res) => res.sendFile(path.join(config.root, 'server', 'pricing.js')));

  // ---------- Ziina webhook ----------
  // The body is only a hint. The order is marked paid after asking Ziina directly.
  app.post('/api/ziina/webhook', async (req, res) => {
    const id = req.body?.data?.id;
    const payment = typeof id === 'string' && db.get('SELECT order_id FROM payments WHERE intent_id = ?', id);
    if (payment) await orders.syncPayment(payment.order_id);
    res.json({ ok: true });
  });

  const api = express.Router();
  app.use('/api', api);

  // Other sites cannot send a custom header, which blocks cross-site form posts.
  api.use((req, res, next) => {
    if (req.method !== 'GET' && req.get('x-bb') !== '1') throw new HttpError(403, 'Request blocked.');
    req.body ||= {};
    req.user = auth.currentUser(req);
    res.set('Cache-Control', 'no-store');
    next();
  });

  const signedIn = (req, res, next) => {
    if (!req.user) throw new HttpError(401, 'Sign in to continue.');
    next();
  };

  const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role };

  api.get('/site', (req, res) => {
    const { prices, whatsapp, instagram } = db.settings();
    res.json({
      user: publicUser(req.user),
      prices, whatsapp, instagram, occasions: OCCASIONS, statuses: STATUSES,
      googleClientId: config.googleClientId,
      phoneLogin: Boolean(config.twilio || config.demo),
      demo: config.demo,
      slides: db.all('SELECT id, word, subtitle, media FROM slides WHERE active = 1 ORDER BY sort, id'),
      works: db.all('SELECT id, title, media FROM works WHERE active = 1 ORDER BY sort, id'),
      products: db.all('SELECT id, title, description, price, media FROM products WHERE active = 1 ORDER BY sort, id'),
      faqs: db.all('SELECT id, question, answer FROM faqs WHERE active = 1 ORDER BY sort, id'),
    });
  });

  // ---------- Accounts ----------
  api.post('/auth/google', async (req, res) => {
    const identity = await auth.googleIdentity(req.body.credential);
    res.json({ user: publicUser(auth.signIn(res, identity)) });
  });

  api.post('/auth/demo-google', (req, res) => {
    if (!config.demo) throw new HttpError(404, 'Not found.');
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter an email address.');
    res.json({ user: publicUser(auth.signIn(res, { email, name: String(req.body.name || '').slice(0, 80) })) });
  });

  const codeRequests = new Map(); // per-address cap, so one visitor cannot message many numbers
  api.post('/auth/otp/send', async (req, res) => {
    const phone = normalisePhone(req.body.phone);
    const recent = (codeRequests.get(req.ip) || []).filter((t) => Date.now() - t < 3_600_000);
    if (recent.length >= 10) throw new HttpError(429, 'Too many codes requested. Try again later.');
    codeRequests.set(req.ip, [...recent, Date.now()]);
    res.json({ phone, ...(await auth.sendCode(phone)) });
  });

  api.post('/auth/otp/verify', async (req, res) => {
    const phone = normalisePhone(req.body.phone);
    await auth.checkCode(phone, req.body.code);
    const name = String(req.body.name || '').trim().slice(0, 80);
    res.json({ user: publicUser(auth.signIn(res, { phone, name })) });
  });

  api.post('/auth/signout', (req, res) => {
    auth.signOut(req, res);
    res.json({ ok: true });
  });

  api.patch('/me', signedIn, (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    db.update('users', req.user.id, { name });
    res.json({ user: publicUser({ ...req.user, name }) });
  });

  // ---------- Notifications ----------
  api.get('/notifications', signedIn, (req, res) => {
    res.json({
      items: db.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', req.user.id),
      unread: db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', req.user.id).n,
    });
  });

  api.post('/notifications/read', signedIn, (req, res) => {
    if (req.body.id) db.run('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?', req.user.id, Number(req.body.id));
    else db.run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id);
    res.json({ ok: true });
  });

  // ---------- Orders ----------
  const ownOrder = (req) => {
    const order = db.get('SELECT * FROM orders WHERE id = ?', Number(req.params.id));
    if (!order || (order.user_id !== req.user.id && req.user.role !== 'admin')) throw new HttpError(404, 'Order not found.');
    return order;
  };

  const references = createUploader(config.dataDir, 'private', { maxMb: 15, maxFiles: 6 });

  api.post('/orders', signedIn, references.array('references', 6), (req, res) => {
    try {
      const id = orders.createCustom(req.user, req.body || {});
      for (const file of req.files || []) {
        db.insert('order_files', { order_id: id, kind: 'reference', file: file.filename, name: file.originalname.slice(0, 120) });
      }
      res.status(201).json({ order: orders.view(db.get('SELECT * FROM orders WHERE id = ?', id)) });
    } catch (error) {
      removeFiles(req.files);
      throw error;
    }
  });

  api.post('/purchases', signedIn, (req, res) => {
    const id = orders.createPurchase(req.user, req.body);
    res.status(201).json({ order: orders.view(db.get('SELECT * FROM orders WHERE id = ?', id)) });
  });

  api.get('/orders', signedIn, (req, res) => {
    const rows = db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', req.user.id);
    res.json({ orders: rows.map(orders.view) });
  });

  const origin = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

  api.post('/orders/:id/pay', signedIn, async (req, res) => {
    const order = ownOrder(req);
    res.json({ url: await orders.startPayment(order, origin(req)) });
  });

  api.post('/orders/:id/verify', signedIn, async (req, res) => {
    const { id } = ownOrder(req);
    await orders.syncPayment(id);
    res.json({ order: orders.view(db.get('SELECT * FROM orders WHERE id = ?', id)) });
  });

  api.post('/demo-pay/:intent', signedIn, (req, res) => {
    if (ziina.mode !== 'demo') throw new HttpError(404, 'Not found.');
    const payment = db.get(`SELECT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.intent_id = ? AND o.user_id = ?`, req.params.intent, req.user.id);
    if (!payment) throw new HttpError(404, 'Payment not found.');
    orders.markPaid(payment.order_id);
    res.json({ orderId: payment.order_id });
  });

  api.get('/files/:id', signedIn, (req, res) => {
    const file = db.get(`SELECT f.*, o.user_id, o.payment_status FROM order_files f
      JOIN orders o ON o.id = f.order_id WHERE f.id = ?`, Number(req.params.id));
    const admin = req.user.role === 'admin';
    if (!file || (!admin && file.user_id !== req.user.id)) throw new HttpError(404, 'File not found.');
    if (!admin && file.kind === 'delivery' && file.payment_status !== 'paid') {
      throw new HttpError(402, 'Pay for this order to download the file.');
    }
    res.download(path.join(config.dataDir, 'uploads', 'private', path.basename(file.file)), file.name);
  });

  api.use('/admin', signedIn, adminRoutes({ db, config, orders }));
  api.use(() => { throw new HttpError(404, 'Not found.'); });

  // Every other address is a page of the app.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || path.extname(req.path)) return res.status(404).type('text').send('Not found');
    res.sendFile(path.join(config.root, 'public', 'index.html'));
  });

  app.use((error, req, res, next) => {
    const status = error.status || (error.code?.startsWith('LIMIT_') ? 413 : 500);
    if (status === 500) console.error(error);
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.'
      : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE' ? 'Too many files.'
      : status === 500 ? 'Something went wrong on our side. Try again.'
      : error.message;
    res.status(status).json({ error: message });
  });

  app.locals.db = db;
  return app;
}
