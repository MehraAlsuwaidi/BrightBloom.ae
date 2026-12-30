import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { HttpError, normalisePhone } from './auth.js';
import { createUploader, removeFiles, DELIVERY_TYPES } from './uploads.js';
import { DEFAULT_PRICES } from './pricing.js';

// What the admin can edit in each content list.
const CONTENT = {
  slides: { text: { word: 24, subtitle: 200 }, required: ['word'], media: true },
  works: { text: { title: 120 }, required: ['title'], media: true },
  products: { text: { title: 120, description: 500 }, required: ['title'], media: true, price: true },
  faqs: { text: { question: 200, answer: 2000 }, required: ['question', 'answer'] },
};

export function adminRoutes({ db, config, orders }) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only.');
    next();
  });

  const publicDir = path.join(config.dataDir, 'uploads', 'public');
  const privateDir = path.join(config.dataDir, 'uploads', 'private');

  // ---------- Orders ----------
  router.get('/orders', (req, res) => {
    const rows = db.all(`SELECT o.*, u.email AS account_email, u.phone AS account_phone
      FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC`);
    res.json({ orders: rows.map(orders.view) });
  });

  const findOrder = (id) => {
    const order = db.get('SELECT * FROM orders WHERE id = ?', Number(id));
    if (!order) throw new HttpError(404, 'Order not found.');
    return order;
  };

  router.patch('/orders/:id', (req, res) => {
    orders.setStatus(findOrder(req.params.id), req.body.status, req.body.note);
    res.json({ ok: true });
  });

  router.post('/orders/:id/paid', (req, res) => {
    orders.markPaid(findOrder(req.params.id).id); // for cash or bank transfer
    res.json({ ok: true });
  });

  const delivery = createUploader(config.dataDir, 'private', { types: DELIVERY_TYPES, maxMb: 300 });
  router.post('/orders/:id/delivery', delivery.single('file'), (req, res) => {
    let order;
    try {
      order = findOrder(req.params.id);
      if (!req.file) throw new HttpError(400, 'Choose a file to deliver.');
    } catch (error) {
      removeFiles(req.file);
      throw error;
    }
    db.insert('order_files', { order_id: order.id, kind: 'delivery', file: req.file.filename, name: req.file.originalname.slice(0, 120) });
    orders.notify(order.user_id, `A file was added to BB-${1000 + order.id}`,
      order.payment_status === 'paid' ? 'Download it from My orders.' : 'Pay for the order to download it.');
    res.json({ ok: true });
  });

  // ---------- Accounts ----------
  router.get('/users', (req, res) => {
    res.json({
      users: db.all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.blocked, u.created_at,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders FROM users u ORDER BY u.id DESC`),
    });
  });

  router.patch('/users/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!db.get('SELECT 1 FROM users WHERE id = ?', id)) throw new HttpError(404, 'Account not found.');
    if (id === req.user.id) throw new HttpError(400, 'You cannot change your own role or block yourself.');
    const changes = {};
    if (['admin', 'customer'].includes(req.body.role)) changes.role = req.body.role;
    if (typeof req.body.blocked === 'boolean') changes.blocked = req.body.blocked ? 1 : 0;
    db.update('users', id, changes);
    if (changes.blocked) db.run('DELETE FROM sessions WHERE user_id = ?', id);
    res.json({ ok: true });
  });

  router.post('/notify', (req, res) => {
    const title = String(req.body.title || '').trim().slice(0, 120);
    const body = String(req.body.body || '').trim().slice(0, 500);
    if (!title || !body) throw new HttpError(400, 'Write a title and a message.');
    const people = db.all('SELECT id FROM users WHERE blocked = 0');
    for (const { id } of people) orders.notify(id, title, body, '/notifications');
    res.json({ sent: people.length });
  });

  // ---------- Settings ----------
  router.put('/settings', (req, res) => {
    const prices = {};
    for (const key of Object.keys(DEFAULT_PRICES)) {
      const value = Number(req.body.prices?.[key]);
      if (!Number.isInteger(value) || value < 0 || value > 100_000) throw new HttpError(400, 'Prices must be whole dirhams.');
      prices[key] = value;
    }
    const whatsapp = normalisePhone(req.body.whatsapp).slice(1);
    const instagram = String(req.body.instagram || '').trim();
    if (!/^https:\/\/(www\.)?instagram\.com\//.test(instagram)) throw new HttpError(400, 'Enter your Instagram link.');
    db.setSetting('prices', prices);
    db.setSetting('whatsapp', whatsapp);
    db.setSetting('instagram', instagram);
    res.json({ ok: true });
  });

  // ---------- Hero slides, portfolio, products, FAQs ----------
  const upload = createUploader(config.dataDir, 'public', { maxMb: 100 });
  const productUpload = createUploader(config.dataDir, 'public', { types: DELIVERY_TYPES, maxMb: 300, maxFiles: 2 });

  const dropPublic = (media) => {
    if (media?.startsWith('/media/')) fs.rm(path.join(publicDir, path.basename(media)), { force: true }, () => {});
  };

  function readRow(kind, req, existing) {
    const spec = CONTENT[kind];
    const body = req.body || {};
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

  router.get('/content/:kind', (req, res) => {
    spec(req.params.kind);
    res.json({ items: db.all(`SELECT * FROM ${req.params.kind} ORDER BY sort, id`) });
  });

  const acceptFiles = (req, res, next) => {
    if (req.params.kind === 'products') {
      return productUpload.fields([{ name: 'media', maxCount: 1 }, { name: 'delivery', maxCount: 1 }])(req, res, next);
    }
    return upload.fields([{ name: 'media', maxCount: 1 }])(req, res, next);
  };

  function save(req, res) {
    const { kind, id } = req.params;
    const media = req.files?.media?.[0];
    const file = req.files?.delivery?.[0];
    try {
      const { media: wantsMedia } = spec(kind);
      const existing = id ? db.get(`SELECT * FROM ${kind} WHERE id = ?`, Number(id)) : null;
      if (id && !existing) throw new HttpError(404, 'Item not found.');
      const row = readRow(kind, req, existing);
      if (media && !/^(image|video)\//.test(media.mimetype)) throw new HttpError(400, 'The preview must be an image or video.');
      if (wantsMedia && !media && !existing) throw new HttpError(400, 'Choose a 9:16 image or video.');
      if (media && wantsMedia) row.media = `/media/${media.filename}`;
      if (file) {
        // The paid download must not be reachable by address, so move it out of the public folder.
        fs.renameSync(file.path, path.join(privateDir, file.filename));
        row.delivery_file = file.filename;
        row.delivery_name = file.originalname.slice(0, 120);
      }
      if (existing) {
        db.update(kind, existing.id, row);
        if (row.media) dropPublic(existing.media);
      } else {
        db.insert(kind, row);
      }
      res.json({ ok: true });
    } catch (error) {
      removeFiles([media, file]);
      throw error;
    }
  }

  router.post('/content/:kind', acceptFiles, save);
  router.patch('/content/:kind/:id', acceptFiles, save);

  router.delete('/content/:kind/:id', (req, res) => {
    const { kind, id } = req.params;
    spec(kind);
    const existing = db.get(`SELECT * FROM ${kind} WHERE id = ?`, Number(id));
    if (!existing) throw new HttpError(404, 'Item not found.');
    db.run(`DELETE FROM ${kind} WHERE id = ?`, Number(id));
    // Past orders still show the product's picture, so keep its files.
    if (kind !== 'products') dropPublic(existing.media);
    res.json({ ok: true });
  });

  return router;
}
