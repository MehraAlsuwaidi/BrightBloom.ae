import express from 'express';
import crypto from 'node:crypto';
import { normalisePhone, hashPassword } from './auth.js';
import { HttpError } from './http.js';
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
  router.use((req, res, next) => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only.');
    next();
  });

  // ---------- Orders ----------
  router.get('/orders', async (req, res) => {
    await orders.syncRecent();
    const rows = await db.all(`SELECT o.*, u.email AS account_email, u.phone AS account_phone
      FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC`);
    res.json({ orders: await Promise.all(rows.map(orders.view)) });
  });

  const findOrder = async (id) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', Number(id) || 0);
    if (!order) throw new HttpError(404, 'Order not found.');
    return order;
  };

  router.patch('/orders/:id', async (req, res) => {
    await orders.setStatus(await findOrder(req.params.id), req.body.status, req.body.note);
    res.json({ ok: true });
  });

  router.post('/orders/:id/paid', async (req, res) => {
    await orders.markPaid((await findOrder(req.params.id)).id); // for cash or bank transfer
    res.json({ ok: true });
  });

  router.post('/orders/:id/delivery', async (req, res) => {
    const order = await findOrder(req.params.id);
    const [file] = await uploads.claim(req.user, req.body.key, 'delivery');
    if (!file) throw new HttpError(400, 'Choose a file to deliver.');
    await db.insert('order_files', { order_id: order.id, kind: 'delivery', file: file.key, name: file.name });
    await orders.notify(order.user_id, `A file was added to BB-${1000 + order.id}`,
      order.payment_status === 'paid' ? 'Download it from My orders.' : 'Pay for the order to download it.');
    res.json({ ok: true });
  });

  // ---------- Accounts ----------
  router.get('/users', async (req, res) => {
    res.json({
      users: await db.all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.blocked, u.created_at,
        u.phone IS NOT NULL AS can_reset,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders FROM users u ORDER BY u.id DESC`),
    });
  });

  router.patch('/users/:id', async (req, res) => {
    const id = Number(req.params.id) || 0;
    if (!await db.get('SELECT 1 FROM users WHERE id = ?', id)) throw new HttpError(404, 'Account not found.');
    if (id === req.user.id) throw new HttpError(400, 'You cannot change your own role or block yourself.');
    const changes = {};
    if (['admin', 'customer'].includes(req.body.role)) changes.role = req.body.role;
    if (typeof req.body.blocked === 'boolean') changes.blocked = req.body.blocked ? 1 : 0;
    await db.update('users', id, changes);
    if (changes.blocked) await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    res.json({ ok: true });
  });

  // There is no SMS or email to reset a password with, so an admin gives a temporary one.
  router.post('/users/:id/password', async (req, res) => {
    const id = Number(req.params.id) || 0;
    const account = await db.get('SELECT phone FROM users WHERE id = ?', id);
    if (!account?.phone) throw new HttpError(404, 'That account does not sign in with a password.');
    if (id === req.user.id) throw new HttpError(400, 'Change your own password under Manage account.');
    const password = crypto.randomBytes(9).toString('base64url');
    await db.update('users', id, { password_hash: await hashPassword(password) });
    await db.run('DELETE FROM sessions WHERE user_id = ?', id);
    await db.run('DELETE FROM rate WHERE key = ?', `login:${account.phone}`);
    res.json({ password });
  });

  router.post('/notify', async (req, res) => {
    const title = String(req.body.title || '').trim().slice(0, 120);
    const body = String(req.body.body || '').trim().slice(0, 500);
    if (!title || !body) throw new HttpError(400, 'Write a title and a message.');
    // One statement, however many accounts there are.
    const sent = await db.run(`INSERT INTO notifications (user_id, title, body, link, created_at)
      SELECT id, ?, ?, '/notifications', ? FROM users WHERE blocked = 0`, title, body, new Date().toISOString());
    res.json({ sent });
  });

  // ---------- Settings ----------
  router.put('/settings', async (req, res) => {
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

  router.get('/content/:kind', async (req, res) => {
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
    res.json({ ok: true });
  }

  router.post('/content/:kind', save);
  router.patch('/content/:kind/:id', save);

  router.delete('/content/:kind/:id', async (req, res) => {
    const { kind, id } = req.params;
    spec(kind);
    const existing = await find(kind, id);
    await db.run(`DELETE FROM ${kind} WHERE id = ?`, existing.id);
    if (kind !== 'products') await storage.removePublic(existing.media);
    res.json({ ok: true });
  });

  return router;
}
