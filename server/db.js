import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_PRICES, DEFAULT_PACKAGES } from '../public/js/pricing.js';
import { HttpError } from './http.js';
import { seed } from './seed.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', email TEXT UNIQUE, phone TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'customer', blocked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uploads (
  key TEXT PRIMARY KEY, user_id INTEGER NOT NULL, purpose TEXT NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS slides (
  id INTEGER PRIMARY KEY, word TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '', media TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS works (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, media TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL,
  media TEXT NOT NULL, delivery_file TEXT, delivery_name TEXT,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
  product_id INTEGER, details TEXT NOT NULL, total INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
  status TEXT NOT NULL, payment_status TEXT NOT NULL DEFAULT 'unpaid', admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_files (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, file TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  intent_id TEXT PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL,
  redirect_url TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL DEFAULT '/notifications',
  read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, amount INTEGER NOT NULL, method TEXT NOT NULL,
  reference TEXT UNIQUE, recorded_by INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS customer_notes (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, author_id INTEGER NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, user_id INTEGER NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  order_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payment_acks (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version TEXT NOT NULL, terms TEXT NOT NULL,
  quote_version INTEGER NOT NULL, amount INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, user_id INTEGER,
  type TEXT NOT NULL, summary TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', internal INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL);
`;

// Columns added after sites were already running. "CREATE TABLE IF NOT EXISTS" leaves old tables as they are.
const ADDED = [
  ['orders', 'approval_status', "TEXT NOT NULL DEFAULT ''"], ['orders', 'production_status', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'quote_version', 'INTEGER NOT NULL DEFAULT 1'], ['orders', 'needs_accept', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'assigned_to', 'INTEGER'],
  ['orders', 'refunded', 'INTEGER NOT NULL DEFAULT 0'], ['orders', 'payment_failed', 'INTEGER NOT NULL DEFAULT 0'],
  ['payments', 'type', "TEXT NOT NULL DEFAULT ''"], ['payments', 'state', "TEXT NOT NULL DEFAULT ''"],
  ['transactions', 'type', "TEXT NOT NULL DEFAULT ''"], ['transactions', 'note', "TEXT NOT NULL DEFAULT ''"],
  ['products', 'state', "TEXT NOT NULL DEFAULT ''"], ['works', 'state', "TEXT NOT NULL DEFAULT ''"], ['faqs', 'state', "TEXT NOT NULL DEFAULT ''"],
  ['products', 'category', "TEXT NOT NULL DEFAULT ''"], ['products', 'type', "TEXT NOT NULL DEFAULT ''"],
  ['products', 'promo_price', 'INTEGER NOT NULL DEFAULT 0'], ['products', 'needs', "TEXT NOT NULL DEFAULT ''"],
  ['products', 'featured', 'INTEGER NOT NULL DEFAULT 0'], ['works', 'category', "TEXT NOT NULL DEFAULT ''"],
  ['works', 'featured', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'due_date', "TEXT NOT NULL DEFAULT ''"], ['orders', 'released_at', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'preview_answer', "TEXT NOT NULL DEFAULT ''"],
  ['works', 'gallery', "TEXT NOT NULL DEFAULT ''"], ['notifications', 'category', "TEXT NOT NULL DEFAULT 'orders'"], ['users', 'muted', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'password_hash', 'TEXT'], ['users', 'staff_role', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'paid', 'INTEGER NOT NULL DEFAULT 0'], ['payments', 'counted', 'INTEGER NOT NULL DEFAULT 0'], ['works', 'description', "TEXT NOT NULL DEFAULT ''"], ['faqs', 'topic', "TEXT NOT NULL DEFAULT ''"]];

async function addColumns(client) {
  for (const [table, column, type] of ADDED) {
    try {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    } catch (error) {
      if (!/duplicate column/i.test(error.message)) throw error;
    }
  }
}

/**
 * Files became downloadable only once released. Orders whose files customers could already reach, or were
 * waiting only on payment for, are released once so that nobody loses a download.
 */
async function releaseEarlierFiles(client) {
  const tx = await client.transaction('write');
  try {
    const claimed = await tx.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('released-2027', 'true')");
    if (claimed.rowsAffected) {
      const withFiles = "kind != 'product' AND id IN (SELECT order_id FROM order_files WHERE kind = 'delivery')";
      await tx.execute(`UPDATE orders SET production_status = 'ready', status = 'completed' WHERE ${withFiles}
        AND payment_status = 'paid' AND production_status IN ('queued', 'in_production', 'preview_ready', 'revising')`);
      await tx.execute(`UPDATE orders SET released_at = updated_at WHERE ${withFiles} AND released_at = ''
        AND production_status IN ('design_completed', 'ready', 'delivered', 'completed')`);
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}

/**
 * The price list of 31 December 2026. A price list saved from the admin panel outlives the defaults,
 * so the two prices that changed are moved on once, and only where they still held the old figure.
 */
async function newPrices(client) {
  const tx = await client.transaction('write');
  try {
    const claimed = await tx.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('prices-2027', 'true')");
    if (claimed.rowsAffected) {
      for (const [key, was, now] of [['extraCharacter', 150, 200], ['customLogo', 200, 250]]) {
        await tx.execute({
          sql: `UPDATE settings SET value = json_set(value, '$.${key}', ?) WHERE key = 'prices' AND json_extract(value, '$.${key}') = ?`,
          args: [now, was],
        });
      }
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}

/** The stock answer from before deposits. An answer the owner has rewritten is left alone. */
async function newPaymentAnswer(client) {
  await client.execute({
    sql: 'UPDATE faqs SET answer = ? WHERE answer = ?',
    args: ['Custom orders are paid after we approve them: 50% to confirm the order, which is non-refundable, and the rest when your design is ready. Express delivery is paid in full on approval, or the order is not confirmed. Use the Pay button in My orders. Ready-made designs are paid in full when you buy them. Payments are handled by Ziina.',
      'Custom orders are paid after we approve them, using the Pay button in My orders. Ready-made designs are paid when you buy them. Payments are handled by Ziina.'],
  });
}

/**
 * Money taken before there was a ledger is entered once, dated from the order's last change. Those
 * orders' Ziina payments are marked as counted, so they can never be entered a second time.
 */
async function openLedger(client) {
  const tx = await client.transaction('write');
  try {
    const claimed = await tx.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('ledger-1', 'true')");
    if (claimed.rowsAffected) {
      await tx.execute(`INSERT INTO transactions (order_id, amount, method, created_at)
        SELECT id, CASE WHEN payment_status = 'paid' THEN total ELSE paid END, 'earlier', updated_at
        FROM orders WHERE payment_status = 'paid' OR paid > 0`);
      await tx.execute("UPDATE payments SET counted = 1 WHERE order_id IN (SELECT id FROM orders WHERE payment_status = 'paid')");
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}

/**
 * Recent Work and Customized Designs were one list. Each now has its own, so what was there is
 * copied once into both. Runs after the starting content, so a new site gets both too.
 */
async function splitGalleries(client) {
  const tx = await client.transaction('write');
  try {
    const claimed = await tx.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('galleries-1', 'true')");
    if (claimed.rowsAffected) {
      const columns = 'title, media, description, active, sort, state, category, featured';
      await tx.execute(`INSERT INTO works (${columns}, gallery) SELECT ${columns}, 'custom' FROM works WHERE gallery = '' ORDER BY id`);
      await tx.execute("UPDATE works SET gallery = 'recent' WHERE gallery = ''");
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}

/**
 * Orders from when there was a single status are given an approval and a production state. Only
 * rows without one are touched, so it is safe to run every time. "status" itself is not changed.
 */
async function splitStatuses(client) {
  const money = "(paid > 0 OR payment_status = 'paid')";
  await client.execute(`UPDATE orders SET
    approval_status = CASE
      WHEN status = 'pending' THEN 'pending'
      WHEN status = 'on_hold' AND NOT ${money} THEN 'on_hold'
      ELSE 'approved' END,
    production_status = CASE
      WHEN status = 'completed' THEN (CASE WHEN payment_status = 'paid'
        AND EXISTS (SELECT 1 FROM order_files f WHERE f.order_id = orders.id AND f.kind = 'delivery') THEN 'completed' ELSE 'design_completed' END)
      WHEN status = 'on_hold' AND ${money} THEN 'on_hold'
      WHEN status = 'approved' AND ${money} THEN 'queued'
      ELSE 'not_started' END
    WHERE approval_status = ''`);
}

export const DEFAULT_SETTINGS = {
  prices: DEFAULT_PRICES,
  whatsapp: '971527719930',
  instagram: 'https://www.instagram.com/brightbloom.ae/',
  refundPolicy: '',
  packages: DEFAULT_PACKAGES,
  daysOff: { dates: [], weekdays: [] },
  reminderDays: 3,
};

/** Turso in production; a file on this computer otherwise. Both speak SQLite. */
export function openDb(config) {
  let client;
  let starting;

  const connect = () => {
    if (client) return client;
    if (config.databaseUrl) {
      client = createClient({ url: config.databaseUrl, authToken: config.databaseToken });
    } else if (config.vercel) {
      // Vercel forgets local files, so never fall back to one there.
      throw new HttpError(503, 'The database is not connected yet. Add Turso under Storage in the Vercel project.');
    } else {
      fs.mkdirSync(config.dataDir, { recursive: true });
      client = createClient({ url: pathToFileURL(path.join(config.dataDir, 'brightbloom.db')).href });
    }
    return client;
  };

  const execute = (sql, args) => connect().execute({ sql, args });
  const plain = (result) => result.rows.map((row) => Object.fromEntries(result.columns.map((c, i) => [c, row[i]])));

  const db = {
    get: async (sql, ...args) => plain(await execute(sql, args))[0],
    all: async (sql, ...args) => plain(await execute(sql, args)),
    /** Several changes that happen together or not at all. Returns the rows each one changed. */
    async batch(statements) {
      const results = await connect().batch(statements.map(([sql, args]) => ({ sql, args })), 'write');
      return results.map((result) => result.rowsAffected);
    },
    /** Returns the number of rows changed. */
    run: async (sql, ...args) => (await execute(sql, args)).rowsAffected,
    async insert(table, row) {
      const keys = Object.keys(row);
      const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
      return Number((await execute(sql, Object.values(row))).lastInsertRowid);
    },
    async update(table, id, row) {
      const keys = Object.keys(row);
      if (!keys.length) return;
      await execute(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`,
        [...Object.values(row), id]);
    },
    async settings() {
      const out = { ...DEFAULT_SETTINGS };
      for (const row of await db.all('SELECT key, value FROM settings')) out[row.key] = JSON.parse(row.value);
      // A saved list may be older than a price added since.
      out.prices = { ...DEFAULT_PRICES, ...out.prices };
      out.packages = Object.fromEntries(Object.entries(DEFAULT_PACKAGES).map(([k, p]) => [k, { ...p, ...out.packages?.[k] }]));
      // The stand-in number from before launch may have been saved along with other settings.
      if (out.whatsapp === '971500000000') out.whatsapp = DEFAULT_SETTINGS.whatsapp;
      return out;
    },
    async setSetting(key, value) {
      await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key, JSON.stringify(value));
    },
    /** Creates the tables on first use. A failed attempt is retried on the next request. */
    ready() {
      starting ||= (async () => {
        await connect().executeMultiple(SCHEMA);
        await addColumns(connect());
        await seed(connect());
        await newPrices(connect());
        await newPaymentAnswer(connect());
        await openLedger(connect());
        await splitStatuses(connect());
        await releaseEarlierFiles(connect());
        await splitGalleries(connect());
      })().catch((error) => { starting = null; throw error; });
      return starting;
    },
    close: () => client?.close(),
  };
  return db;
}
