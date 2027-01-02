import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, verificationCode } from '../server/config.js';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { quote, dateAhead, deliveryProblem, DEFAULT_PRICES, TERMS_VERSION } from '../public/js/pricing.js';

const agreed = { accept: true, version: TERMS_VERSION };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-test-'));
let server, base, db;

const testConfig = (dir) => ({
  dataDir: dir, vercel: false, databaseUrl: '', publicStore: null, privateStore: null,
  demo: true, production: false, publicUrl: '', ziinaKey: '',
  googleClientId: '', adminPhones: ['+971500000001'], adminEmails: [],
});

before(async () => {
  const app = createApp(loadConfig(testConfig(dataDir)));
  db = app.locals.db;
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client(at = () => base) {
  let cookie = '';
  const call = async (url, { method = 'GET', body, raw, headers = {} } = {}) => {
    const response = await fetch(at() + url, {
      method,
      redirect: 'manual',
      headers: { 'x-bb': '1', cookie, ...(body && { 'content-type': 'application/json' }), ...headers },
      body: raw ?? (body && JSON.stringify(body)),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* a file */ }
    return { status: response.status, data, location: response.headers.get('location') };
  };
  call.cookie = () => cookie;
  return call;
}

async function upload(call, purpose, type, content, name) {
  const ticket = await call('/api/uploads', { method: 'POST', body: { purpose, type, name, size: content.length } });
  assert.equal(ticket.status, 201, ticket.data.error);
  const sent = await call(`/api/uploads/local?key=${encodeURIComponent(ticket.data.key)}`, {
    method: 'PUT', raw: content, headers: { 'content-type': type },
  });
  assert.equal(sent.status, 200, sent.data.error);
  return ticket.data.key;
}

async function phoneUser(phone, name) {
  const call = client();
  const body = { phone, name, password: 'test-password', accept: true };
  let made = await call('/api/auth/register', { method: 'POST', body });
  if (made.status === 409) made = await call('/api/auth/login', { method: 'POST', body });
  assert.equal(made.status, 200, made.data.error);
  return call;
}

const total = (selection) => quote(selection, DEFAULT_PRICES).total;

test('prices follow the price list', () => {
  assert.equal(total({ plan: 'package1', characters: 2 }), 650);
  assert.equal(total({ plan: 'package1', characters: 3 }), 850);
  assert.equal(total({ plan: 'package2', characters: 1 }), 750);
  assert.equal(total({ plan: 'package2', characters: 4 }), 1150);
  assert.equal(total({ plan: 'package3', characters: 2 }), 950);
  assert.equal(total({ plan: 'custom', characters: 2, logo: 'none' }), 650);
  assert.equal(total({ plan: 'custom', characters: 3, logo: 'custom', image: true }), 1250);
  assert.equal(total({ plan: 'custom', characters: 2, image: true }), 800);
  assert.equal(total({ plan: 'custom', characters: 2, logo: 'custom', image: true }), 1050);
  // Without a video there are no characters to charge for.
  assert.equal(total({ plan: 'custom', video: false, characters: 5, logo: 'custom' }), 250);
  assert.equal(total({ plan: 'custom', video: false, logo: 'none', image: true }), 150);
  assert.throws(() => total({ plan: 'custom', video: false, logo: 'none' }));
  // Add-ons only apply to Custom.
  assert.equal(total({ plan: 'package1', characters: 2, logo: 'custom', image: true }), 650);
  assert.throws(() => total({ plan: 'package1', characters: 0 }));
  assert.throws(() => total({ plan: 'toString', characters: 2 }));
});

test('an order goes from request to approval, payment and download', async () => {
  const customer = await phoneUser('050 111 2222', 'Test Customer');
  const admin = await phoneUser('0500000001', 'Owner');
  const stranger = await phoneUser('0553334444', 'Stranger');

  const photo = await upload(customer, 'reference', 'image/png', 'photo', 'face.png');
  const request = { plan: 'custom', characters: 3, logo: 'custom', image: true, name: 'Test Customer',
    phone: '0501112222', occasion: 'Birthday', brief: 'A party', total: 1, references: [photo], neededBy: dateAhead(30), colours: ['#c65b7c', '#C65B7C', '#FFFFFF'] };
  assert.equal((await stranger('/api/orders', { method: 'POST', body: request })).status, 404, 'cannot use another person’s photo');
  for (const neededBy of ['', dateAhead(13), dateAhead(61), '2027-02-31']) {
    assert.equal((await customer('/api/orders', { method: 'POST', body: { ...request, neededBy } })).status, 400, `date ${neededBy}`);
  }
  assert.equal(deliveryProblem(dateAhead(14)), '');
  assert.equal(quote({ ...request, neededBy: dateAhead(29) }, DEFAULT_PRICES).total, 1500, 'express');
  assert.equal(quote({ ...request, neededBy: dateAhead(30) }, DEFAULT_PRICES).total, 1250, 'usual delivery');
  assert.equal((await customer('/api/orders', { method: 'POST', body: { ...request, colours: ['red;x:y'] } })).status, 400, 'only HEX colours');
  const made = await customer('/api/orders', { method: 'POST', body: request });
  assert.deepEqual(made.data.order.details.colours, ['#C65B7C', '#FFFFFF']);
  assert.equal(made.status, 201);
  const { id, total: price, status, phone, references } = made.data.order;
  assert.deepEqual([price, status, phone], [1250, 'pending', '+971501112222']);

  assert.equal((await customer(`/api/orders/${id}/pay`, { method: 'POST', body: agreed })).status, 409, 'cannot pay before approval');
  assert.equal((await customer('/api/admin/orders')).status, 403);
  assert.equal((await stranger(`/api/orders/${id}/pay`, { method: 'POST', body: agreed })).status, 404);
  assert.equal((await stranger(`/api/files/${references[0].id}`)).status, 404);
  assert.equal((await client()(`/api/files/${references[0].id}`)).status, 401);

  const listed = await admin('/api/admin/orders');
  assert.equal(listed.data.orders[0].phone, '+971501112222');
  assert.ok(listed.data.orders[0].created_at);
  assert.equal((await admin(`/api/admin/orders/${id}/approval`, { method: 'POST', body: { action: 'approve' } })).status, 200);

  const video = await upload(admin, 'delivery', 'video/mp4', 'finished video', 'final.mp4');
  assert.equal((await admin(`/api/admin/orders/${id}/delivery`, { method: 'POST', body: { key: video } })).status, 200);
  const fileId = (await customer('/api/orders')).data.orders[0].deliveries[0].id;
  assert.equal((await customer(`/api/files/${fileId}`)).status, 402, 'locked until paid');

  const mine = async () => (await customer('/api/orders')).data.orders[0];
  const payDemo = async () => {
    const pay = await customer(`/api/orders/${id}/pay`, { method: 'POST', body: agreed });
    const intent = pay.data.url.split('/').pop();
    assert.equal((await stranger(`/api/demo-pay/${intent}`, { method: 'POST' })).status, 404);
    assert.equal((await customer(`/api/demo-pay/${intent}`, { method: 'POST' })).status, 200);
    // The same payment arriving twice is counted once.
    await customer(`/api/demo-pay/${intent}`, { method: 'POST' });
  };

  // Half on approval confirms the order, and does not open the download.
  assert.equal((await mine()).payment.due, 625);
  await payDemo();
  let order = await mine();
  assert.deepEqual([order.payment_status, order.payment.paid, order.payment.remaining, order.payment.due], ['part', 625, 625, 0]);
  assert.equal((await customer(`/api/files/${fileId}`)).status, 402, 'half paid is still locked');
  assert.equal((await customer(`/api/orders/${id}/pay`, { method: 'POST', body: agreed })).status, 409, 'the rest waits for the finished design');

  await admin(`/api/admin/orders/${id}/production`, { method: 'POST', body: { stage: 'design_completed' } });
  assert.equal((await mine()).payment.due, 625);
  await payDemo();
  order = await mine();
  assert.deepEqual([order.payment_status, order.payment.paid, order.released], ['paid', 1250, false]);
  assert.equal((await customer(`/api/files/${fileId}`)).status, 402, 'paid, but not released yet');
  assert.equal((await admin(`/api/admin/orders/${id}/release`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await mine()).released, true);
  assert.equal((await customer(`/api/files/${fileId}`)).data, 'finished video');
  assert.equal((await admin(`/api/admin/orders/${id}`)).data.downloads.length, 1, 'the download is logged');

  const notes = (await customer('/api/notifications')).data.items.map((n) => n.title).join(' | ');
  assert.match(notes, /Request BB-\d+ sent/);
  assert.match(notes, /Approved/);
  assert.match(notes, /Payment received/);
});

test('express work is paid in full on approval', async () => {
  const customer = await phoneUser('0558889999', 'In A Hurry');
  const admin = await phoneUser('0500000001', 'Owner');
  const made = await customer('/api/orders', { method: 'POST', body: { plan: 'package1', characters: 2, name: 'In A Hurry',
    phone: '0558889999', occasion: 'Birthday', brief: 'Soon', neededBy: dateAhead(20) } });
  const { id } = made.data.order;
  await admin(`/api/admin/orders/${id}/approval`, { method: 'POST', body: { action: 'approve' } });
  const [order] = (await customer('/api/orders')).data.orders;
  assert.deepEqual([order.payment.express, order.payment.due, order.total], [true, 900, 900]);
  // Money taken outside the site is recorded the same way.
  await admin(`/api/admin/orders/${id}/paid`, { method: 'POST' });
  assert.equal((await customer('/api/orders')).data.orders[0].payment_status, 'paid');
});

test('a paid ready-made design is delivered straight away', async () => {
  const admin = await phoneUser('+971500000001', 'Owner');
  const mediaKey = await upload(admin, 'media', 'image/png', 'preview', 'preview.png');
  const deliveryKey = await upload(admin, 'delivery', 'application/zip', 'secret design', 'pack.zip');
  const added = await admin('/api/admin/content/products', { method: 'POST', body: { title: 'Story pack', price: 50, mediaKey, deliveryKey } });
  assert.equal(added.status, 200, added.data.error);
  const product = await db.get("SELECT * FROM products WHERE title = 'Story pack'");
  assert.equal((await client()(`/media/${product.delivery_file.split('/').pop()}`)).status, 404, 'paid file is not public');

  const buyer = await phoneUser('0567778888', 'Buyer');
  const bought = await buyer('/api/purchases', { method: 'POST', body: { productId: product.id, name: 'Buyer', phone: '0567778888' } });
  const pay = await buyer(`/api/orders/${bought.data.order.id}/pay`, { method: 'POST', body: agreed });
  await buyer(`/api/demo-pay/${pay.data.url.split('/').pop()}`, { method: 'POST' });
  const [order] = (await buyer('/api/orders')).data.orders;
  assert.equal(order.status, 'completed');
  assert.equal((await buyer(`/api/files/${order.deliveries[0].id}`)).data, 'secret design');
});

test('requests from other sites and wrong passwords are refused', async () => {
  const call = client();
  const body = { phone: '0529990000', name: 'Guess', password: 'right-password', accept: true };
  const post = (url, more, headers) => call(url, { method: 'POST', body: { ...body, ...more }, headers });
  assert.equal((await post('/api/auth/register', {}, { 'x-bb': '' })).status, 403);
  assert.equal((await post('/api/auth/register', { password: 'short' })).status, 400);
  assert.equal((await post('/api/auth/register', { accept: false })).status, 400);
  assert.equal((await post('/api/auth/register', {})).status, 200);
  assert.doesNotMatch(String((await db.get("SELECT password_hash FROM users WHERE phone = '+971529990000'")).password_hash), /right-password/);
  // A second sign-up cannot take the account over.
  assert.equal((await post('/api/auth/register', { password: 'someone-elses' })).status, 409);
  assert.equal((await post('/api/auth/login', {})).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await post('/api/auth/login', { password: 'wrong-password' })).status, 401);
  assert.equal((await post('/api/auth/login', {})).status, 429);
});

test('a password can be changed, and an admin can replace a forgotten one', async () => {
  const customer = await phoneUser('0524445555', 'Forgetful');
  const admin = await phoneUser('0500000001', 'Owner');
  assert.equal((await customer('/api/me/password', { method: 'POST', body: { current: 'wrong', password: 'brand-new-pass' } })).status, 400);
  assert.equal((await customer('/api/me/password', { method: 'POST', body: { current: 'test-password', password: 'brand-new-pass' } })).status, 200);
  assert.equal((await customer('/api/orders')).status, 200);
  const { id } = await db.get("SELECT id FROM users WHERE phone = '+971524445555'");
  assert.equal((await customer(`/api/admin/users/${id}/password`, { method: 'POST' })).status, 403);
  const reset = await admin(`/api/admin/users/${id}/password`, { method: 'POST' });
  assert.equal(reset.status, 200, reset.data.error);
  assert.equal((await customer('/api/orders')).status, 401);
  const again = await client()('/api/auth/login', { method: 'POST', body: { phone: '0524445555', password: reset.data.password } });
  assert.equal(again.status, 200);
});

test('only admins upload public or delivery files, and size limits hold', async () => {
  const customer = await phoneUser('0521230000', 'Someone');
  const ask = (purpose, type, size) => customer('/api/uploads', { method: 'POST', body: { purpose, type, size, name: 'x' } });
  assert.equal((await ask('media', 'image/png', 5)).status, 403);
  assert.equal((await ask('delivery', 'video/mp4', 5)).status, 403);
  assert.equal((await ask('reference', 'image/svg+xml', 5)).status, 400);
  assert.equal((await ask('reference', 'image/png', 16 * 1024 * 1024)).status, 413);
});

test('demo mode refuses to start in production', () => {
  assert.throws(() => loadConfig({ demo: true, production: true, publicUrl: 'https://example.com' }));
});

test('the Google verification value works as a bare code or a whole tag', () => {
  const code = 'abcDEF1234567890abcDEF_-xyz';
  assert.equal(verificationCode(code), code);
  assert.equal(verificationCode(`<meta name="google-site-verification" content="${code}" />`), code);
  assert.equal(verificationCode('"><script>alert(1)</script>'), '');
});

test('an older database gains the portfolio description column and keeps its work', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-old-'));
  const old = createClient({ url: pathToFileURL(path.join(dir, 'brightbloom.db')).href });
  await old.executeMultiple(`CREATE TABLE works (id INTEGER PRIMARY KEY, title TEXT NOT NULL, media TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
    INSERT INTO works (title, media) VALUES ('Already there', '/assets/samples/eid.mp4');`);
  old.close();
  const upgraded = openDb(loadConfig(testConfig(dir)));
  await upgraded.ready();
  await upgraded.ready();
  const work = await upgraded.get('SELECT title, description FROM works WHERE title = ?', 'Already there');
  assert.deepEqual(work, { title: 'Already there', description: '' });
  upgraded.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('each staff role is held to its own work, and money is recorded once in the ledger', async () => {
  const owner = await phoneUser('0500000001', 'Owner');
  const helper = await phoneUser('0586660000', 'Helper');
  const customer = await phoneUser('0586661111', 'Ledger');
  const made = await customer('/api/orders', { method: 'POST', body: { plan: 'package1', characters: 2, name: 'Ledger',
    phone: '0586661111', occasion: 'Birthday', brief: 'x', neededBy: dateAhead(40) } });
  const { id } = made.data.order;
  const { id: helperId } = await db.get("SELECT id FROM users WHERE phone = '+971586660000'");
  const as = (role) => owner(`/api/admin/users/${helperId}`, { method: 'PATCH', body: { role } });
  const status = async (url, method = 'GET', body) => (await helper(url, { method, body })).status;

  await as('support');
  const seen = (await helper('/api/admin/orders')).data.orders[0];
  assert.deepEqual([seen.total, seen.paid, seen.payment.due, seen.details.lines[0].amount], [undefined, undefined, undefined, undefined]);
  assert.equal((await helper('/api/admin/overview')).data.money, null);
  assert.equal(await status(`/api/admin/orders/${id}/approval`, 'POST', { action: 'approve' }), 403);
  assert.equal(await status('/api/admin/users'), 403);

  await as('orders');
  assert.equal(await status(`/api/admin/orders/${id}/approval`, 'POST', { action: 'approve' }), 200);
  assert.equal(await status(`/api/admin/orders/${id}/paid`, 'POST'), 403);
  assert.equal(await status('/api/admin/settings', 'PUT', {}), 403);

  await as('finance');
  assert.equal(await status(`/api/admin/orders/${id}/paid`, 'POST'), 200);
  assert.equal(await status(`/api/admin/orders/${id}/production`, 'POST', { stage: 'design_completed' }), 403);
  const rows = await db.all('SELECT amount, method, recorded_by FROM transactions WHERE order_id = ?', id);
  assert.deepEqual(rows.map((r) => [r.amount, r.method, r.recorded_by]), [[325, 'manual', helperId]]);

  await as('customer');
  assert.equal(await status('/api/admin/orders'), 403);
});

test('approval, quotation and production only move in the allowed order', async () => {
  const admin = await phoneUser('0500000001', 'Owner');
  const customer = await phoneUser('0586662222', 'Flow');
  const stranger = await phoneUser('0586663333', 'Other');
  const made = await customer('/api/orders', { method: 'POST', body: { plan: 'package1', characters: 2, name: 'Flow',
    phone: '0586662222', occasion: 'Birthday', brief: 'x', neededBy: dateAhead(40) } });
  const { id } = made.data.order;
  const act = async (path, body) => (await admin(`/api/admin/orders/${id}/${path}`, { method: 'POST', body })).status;
  const mine = async () => (await customer('/api/orders')).data.orders[0];
  const detail = async () => (await admin(`/api/admin/orders/${id}`)).data;

  assert.equal(await act('production', { stage: 'in_production' }), 409, 'not approved');
  assert.equal(await act('approval', { action: 'decline' }), 400, 'a reason is needed');
  assert.equal(await act('approval', { action: 'revision', message: 'Send a clearer photo.' }), 200);
  assert.equal((await mine()).approval_status, 'revision');
  assert.equal((await stranger(`/api/orders/${id}/reply`, { method: 'POST', body: { text: 'Hi' } })).status, 404);
  assert.equal((await customer(`/api/orders/${id}/reply`, { method: 'POST', body: { text: 'Here it is.' } })).status, 200);
  assert.equal((await mine()).approval_status, 'pending');
  assert.equal(await act('approval', { action: 'approve' }), 200);
  assert.equal(await act('approval', { action: 'approve' }), 409);
  assert.equal(await act('production', { stage: 'queued' }), 409, 'approved is not yet confirmed');

  // A change to the quotation has to be accepted before it can be paid.
  assert.equal(await act('quotation', { characters: 3, adjustments: [{ label: 'Loyalty discount', amount: -50 }] }), 200);
  let order = await mine();
  assert.deepEqual([order.total, order.needs_accept, order.payment.due], [800, 1, 0]);
  assert.equal((await customer(`/api/orders/${id}/pay`, { method: 'POST', body: agreed })).status, 409);
  assert.equal((await customer(`/api/orders/${id}/accept`, { method: 'POST', body: { version: 1 } })).status, 409, 'an old version');
  assert.equal((await customer(`/api/orders/${id}/accept`, { method: 'POST', body: { version: 2 } })).status, 200);
  assert.equal((await mine()).payment.due, 400);

  // Moving the date inside 30 days makes it express, paid in full.
  assert.equal(await act('quotation', { neededBy: dateAhead(20) }), 200);
  assert.equal(await act('quotation', { neededBy: dateAhead(5) }), 400);
  order = await mine();
  assert.deepEqual([order.total, order.payment.express, order.payment.deposit], [1050, true, 1050]);
  await customer(`/api/orders/${id}/accept`, { method: 'POST', body: { version: 3 } });

  assert.equal(await act('paid'), 200);
  assert.equal((await mine()).production_status, 'queued', 'payment confirms the order');
  assert.equal(await act('quotation', { characters: 2 }), 409, 'locked once paid');
  assert.equal(await act('approval', { action: 'hold' }), 409);
  assert.equal(await act('production', { stage: 'in_production' }), 200);
  assert.equal(await act('production', { stage: 'delivered' }), 409, 'no finished file yet');
  assert.equal(await act('note', { text: 'Only for us' }), 200);
  assert.equal(await act('assign', { userId: (await detail()).customer.id }), 400, 'not a team member');
  assert.equal(await act('production', { stage: 'cancelled' }), 400, 'a reason is needed');
  assert.equal(await act('production', { stage: 'cancelled', message: 'Asked to stop.' }), 200);
  order = await mine();
  assert.deepEqual([order.status, order.payment.due, order.assigned_to], ['cancelled', 0, undefined]);
  const seen = await detail();
  assert.ok(seen.events.some((e) => e.type === 'note') && seen.events.some((e) => e.type === 'quote'));
  assert.ok(!JSON.stringify((await customer('/api/orders')).data).includes('Only for us'));
});

test('payment needs the terms accepted; failures and refunds are recorded without counting money', async () => {
  const admin = await phoneUser('0500000001', 'Owner');
  const customer = await phoneUser('0586664444', 'Money');
  const made = await customer('/api/orders', { method: 'POST', body: { plan: 'package2', characters: 2, name: 'Money',
    phone: '0586664444', occasion: 'Birthday', brief: 'x', neededBy: dateAhead(40) } });
  const { id } = made.data.order;
  await admin(`/api/admin/orders/${id}/approval`, { method: 'POST', body: { action: 'approve' } });
  const pay = (body) => customer(`/api/orders/${id}/pay`, { method: 'POST', body });
  const mine = async () => (await customer('/api/orders')).data.orders[0];
  assert.equal((await pay({})).status, 400);
  assert.equal((await pay({ accept: true, version: 'old' })).status, 400);

  const first = (await pay(agreed)).data.url.split('/').pop();
  await customer(`/api/demo-pay/${first}`, { method: 'POST', body: { fail: true } });
  let order = await mine();
  assert.deepEqual([order.paid, order.paymentState, order.payment.due], [0, 'Payment failed', 375]);

  const second = (await pay(agreed)).data.url.split('/').pop();
  await customer(`/api/demo-pay/${second}`, { method: 'POST' });
  await customer(`/api/demo-pay/${second}`, { method: 'POST' });
  order = await mine();
  assert.deepEqual([order.paid, order.paymentState, order.production_status], [375, 'Partially paid', 'queued']);
  const acks = await db.all('SELECT version, amount, terms FROM payment_acks WHERE order_id = ?', id);
  assert.equal(acks.length, 2);
  assert.match(acks[0].terms, /^A non-refundable 50% upfront payment is required/);

  const refund = (amount, reason = 'Goodwill') => admin(`/api/admin/orders/${id}/refund`, { method: 'POST', body: { amount, reason } });
  assert.equal((await refund(376)).status, 400, 'no more than was received');
  assert.equal((await refund(100, '')).status, 400);
  assert.equal((await customer(`/api/admin/orders/${id}/refund`, { method: 'POST', body: { amount: 1, reason: 'x' } })).status, 403);
  assert.equal((await refund(100)).status, 200);
  order = await mine();
  assert.deepEqual([order.refunded, order.paymentState, order.payment.due], [100, 'Partially refunded', 0]);

  const { rows, totals } = (await admin('/api/admin/transactions?range=today')).data;
  const own = rows.filter((r) => r.orderId === id).map((r) => [r.status, r.type, r.amount]).sort();
  assert.deepEqual(own, [['Failed', 'deposit', 375], ['Refunded', 'refund', 100], ['Successful', 'deposit', 375]]);
  assert.equal(totals.net, totals.gross - totals.refunds);
  assert.ok(totals.refunds >= 100);
  assert.equal((await customer('/api/admin/transactions')).status, 403);
});

test('packages and prices are edited with history, and placed orders keep their own', async () => {
  await db.run('DELETE FROM rate'); // earlier tests used up the sign-up allowance
  const admin = await phoneUser('0500000001', 'Owner');
  const customer = await phoneUser('0586665555', 'Packs');
  const order = () => customer('/api/orders', { method: 'POST', body: { plan: 'package1', characters: 3, name: 'Packs',
    phone: '0586665555', occasion: 'Birthday', brief: 'x', neededBy: dateAhead(40) } });
  const before = (await order()).data.order;

  const { prices, packages } = (await admin('/api/admin/pricing')).data;
  const save = (p, k) => admin('/api/admin/pricing', { method: 'PUT', body: { prices: p, packages: k } });
  assert.equal((await customer('/api/admin/pricing', { method: 'PUT', body: { prices, packages } })).status, 403);
  assert.equal((await save({ ...prices, package1: 1 }, packages)).status, 400);
  const changed = { ...packages, package1: { ...packages.package1, name: 'Starter', characters: 3, discount: 50 } };
  assert.equal((await save({ ...prices, package1: 700 }, changed)).status, 200);

  const site = (await customer('/api/site')).data;
  assert.equal(site.packages.package1.name, 'Starter');
  const after = (await order()).data.order;
  assert.equal(after.total, 650, '700 less 50, with the third character now included');
  assert.equal(after.details.title, 'Starter');
  const kept = (await customer('/api/orders')).data.orders.find((o) => o.id === before.id);
  assert.equal(kept.total, before.total);
  assert.match((await admin('/api/admin/pricing')).data.history[0].detail, /package1: 650 → 700/);

  assert.equal((await save(prices, { ...packages, package1: { ...packages.package1, active: false } })).status, 200);
  assert.equal((await order()).status, 400, 'a package off sale cannot be ordered');
  await save(prices, packages);
});

test('products have statuses, sale prices, copies and an order, and sold ones are kept', async () => {
  await db.run('DELETE FROM rate'); // earlier tests used up the sign-up allowance
  const admin = await phoneUser('0500000001', 'Owner');
  const customer = await phoneUser('0586665555', 'Packs');
  const products = async () => (await admin('/api/admin/content/products')).data.items;
  const shop = async () => (await customer('/api/site')).data.products;
  const [first] = await products();
  const edit = (body) => admin(`/api/admin/content/products/${first.id}`, { method: 'PATCH', body });

  assert.equal((await edit({ promo_price: first.price })).status, 400);
  assert.equal((await edit({ category: 'Nonsense' })).status, 400);
  assert.equal((await edit({ state: 'published', promo_price: 20, category: 'Birthday', featured: true })).status, 200);
  assert.equal((await shop())[0].id, first.id, 'featured comes first');
  const bought = (await customer('/api/purchases', { method: 'POST', body: { productId: first.id, name: 'Packs', phone: '0586665555' } })).data.order;
  assert.equal(bought.total, 20);

  assert.equal((await admin(`/api/admin/content/products/${first.id}/duplicate`, { method: 'POST', body: {} })).status, 200);
  const copy = (await products()).find((p) => p.title === `${first.title} (copy)`);
  assert.equal(copy.state, 'draft');
  assert.ok(!(await shop()).some((p) => p.id === copy.id));
  const ids = (await products()).map((p) => p.id).reverse();
  assert.equal((await admin('/api/admin/content/products/order', { method: 'POST', body: { ids } })).status, 200);
  assert.deepEqual((await products()).map((p) => p.id), ids);

  assert.equal((await admin(`/api/admin/content/products/${first.id}`, { method: 'DELETE' })).status, 409);
  assert.equal((await edit({ state: 'archived' })).status, 200);
  assert.ok(!(await shop()).some((p) => p.id === first.id));
});

test('previews, revisions, a designer who sees only their own work, and closed days', async () => {
  await db.run('DELETE FROM rate');
  const admin = await phoneUser('0500000001', 'Owner');
  const customer = await phoneUser('0586667777', 'Studio');
  const designer = await phoneUser('0586668888', 'Dana');
  const designerId = (await designer('/api/site')).data.user.id;
  assert.equal((await admin(`/api/admin/users/${designerId}`, { method: 'PATCH', body: { role: 'designer' } })).status, 200);

  const make = async (neededBy) => customer('/api/orders', { method: 'POST', body: { plan: 'package1', characters: 2, name: 'Studio',
    phone: '0586667777', occasion: 'Birthday', brief: 'Roses', neededBy } });
  const day = dateAhead(40);
  assert.equal((await admin('/api/admin/settings', { method: 'PUT', body: { whatsapp: '+971527719930',
    instagram: 'https://instagram.com/brightbloom.ae', daysOff: { dates: [day], weekdays: [] } } })).status, 200);
  assert.equal((await make(day)).status, 400, 'a closed day cannot be chosen');
  const { id } = (await make(dateAhead(41))).data.order;
  const other = (await make(dateAhead(42))).data.order.id;

  const post = (who, order, path, body = {}) => who(`/api/admin/orders/${order}/${path}`, { method: 'POST', body });
  const preview = async (who) => post(who, id, 'preview', { key: await upload(who, 'preview', 'image/png', 'preview', 'p.png') });
  await post(admin, id, 'approval', { action: 'approve' });
  assert.equal((await preview(admin)).status, 409, 'nothing is made before the deposit');
  await post(admin, id, 'paid');
  assert.equal((await preview(designer)).status, 404, 'not theirs yet');
  await post(admin, id, 'assign', { userId: designerId });

  assert.deepEqual((await designer('/api/admin/schedule')).data.jobs.map((j) => j.id), [id]);
  for (const path of ['/api/admin/orders', `/api/admin/orders/${id}`, '/api/admin/overview', '/api/admin/transactions']) {
    assert.equal((await designer(path)).status, 403, path);
  }
  assert.equal((await designer(`/api/admin/jobs/${other}`)).status, 404);
  const sheet = (await designer(`/api/admin/jobs/${id}`)).data;
  assert.equal(sheet.job.brief, 'Roses');
  assert.doesNotMatch(JSON.stringify(sheet), /0586667777|971586667777|total|paid/);

  assert.equal((await preview(designer)).status, 200);
  const mine = async () => (await customer('/api/orders')).data.orders.find((o) => o.id === id);
  let order = await mine();
  assert.equal(order.production_status, 'preview_ready');
  assert.equal((await customer(`/api/files/${order.previews[0].id}`)).data, 'preview');
  const reply = (body) => customer(`/api/orders/${id}/preview`, { method: 'POST', body });
  assert.equal((await reply({ action: 'changes' })).status, 400);
  assert.equal((await reply({ action: 'changes', text: 'Softer pink' })).status, 200);
  assert.equal((await mine()).production_status, 'revising');
  await preview(designer);
  assert.equal((await reply({ action: 'approve' })).status, 200);
  assert.equal((await reply({ action: 'approve' })).status, 409);

  assert.equal((await post(designer, id, 'release')).status, 403);
  assert.equal((await post(designer, id, 'production', { stage: 'cancelled', message: 'x' })).status, 403);
  assert.equal((await post(designer, id, 'production', { stage: 'design_completed' })).status, 200);
  assert.equal((await post(admin, id, 'release')).status, 409, 'no finished file yet');
  const file = await upload(designer, 'delivery', 'video/mp4', 'film', 'film.mp4');
  assert.equal((await post(designer, id, 'delivery', { key: file })).status, 200);
  assert.equal((await post(admin, id, 'release')).status, 200);
  order = await mine();
  assert.deepEqual([order.released, order.production_status], [false, 'ready'], 'half is still owed');
  assert.equal((await customer(`/api/files/${order.deliveries[0].id}`)).status, 402);
  await post(admin, id, 'paid');
  assert.equal((await customer(`/api/files/${order.deliveries[0].id}`)).data, 'film');

  await admin('/api/admin/settings', { method: 'PUT', body: { whatsapp: '+971527719930',
    instagram: 'https://instagram.com/brightbloom.ae', daysOff: { dates: [], weekdays: [] } } });
});

test('customer records, new team members and notification choices', async () => {
  await db.run('DELETE FROM rate');
  const ahead = (days) => new Date(Date.now() + (4 + days * 24) * 3_600_000).toISOString().slice(0, 10);
  const admin = client();
  await admin('/api/auth/login', { method: 'POST', body: { phone: '0500000001', password: 'test-password' } });
  const customer = await phoneUser('0587778888', 'Noor');
  const me = (await customer('/api/site')).data.user;
  await customer('/api/orders', { method: 'POST', body: { plan: 'package2', characters: 2, name: 'Noor', phone: '0587778888',
    occasion: 'Birthday', brief: 'Roses', neededBy: ahead(40) } });

  const row = (await admin('/api/admin/customers')).data.customers.find((c) => c.id === me.id);
  assert.deepEqual([row.orders, row.active, row.completed, row.paid, row.segments], [1, 1, 0, 0, ['new', 'active']]);

  await admin(`/api/admin/customers/${me.id}/note`, { method: 'POST', body: { text: 'Prefers pink' } });
  await admin(`/api/admin/customers/${me.id}/message`, { method: 'POST', body: { text: 'Hello Noor' } });
  const profile = (await admin(`/api/admin/customers/${me.id}`)).data;
  assert.equal(profile.notes[0].text, 'Prefers pink');
  assert.equal(profile.talk[0].text, 'Hello Noor');
  const inbox = async () => (await customer('/api/notifications')).data.items;
  assert.equal((await inbox()).filter((n) => n.body === 'Hello Noor' && n.category === 'messages').length, 1);
  assert.doesNotMatch(JSON.stringify(await inbox()), /Prefers pink/);
  // The same unread message is not delivered twice.
  await admin(`/api/admin/customers/${me.id}/message`, { method: 'POST', body: { text: 'Hello Noor' } });
  assert.equal((await inbox()).filter((n) => n.body === 'Hello Noor').length, 1);

  await customer('/api/me', { method: 'PATCH', body: { muted: ['announcements', 'payments'] } });
  assert.deepEqual((await customer('/api/site')).data.user.muted, ['announcements'], 'order updates cannot be switched off');
  await admin('/api/admin/notify', { method: 'POST', body: { title: 'Offer', body: 'New designs' } });
  assert.equal((await inbox()).some((n) => n.title === 'Offer'), false);

  // The team is reminded of a delivery that is close.
  await admin('/api/admin/settings', { method: 'PUT', body: { whatsapp: '+971527719930',
    instagram: 'https://instagram.com/brightbloom.ae', reminderDays: 30 } });
  await customer('/api/orders', { method: 'POST', body: { plan: 'package2', characters: 2, name: 'Noor', phone: '0587778888',
    occasion: 'Birthday', brief: 'Roses', neededBy: ahead(20) } });
  await db.run("DELETE FROM rate WHERE key LIKE 'remind:%'");
  const reminders = async () => (await admin('/api/notifications')).data.items.filter((n) => n.category === 'reminders');
  const first = (await reminders()).length;
  assert.ok(first > 0);
  assert.equal((await reminders()).length, first, 'once a day');

  const added = await admin('/api/admin/users', { method: 'POST', body: { name: 'Sara', phone: '0589990000', role: 'support' } });
  assert.equal(added.status, 200);
  const sara = client();
  assert.equal((await sara('/api/auth/login', { method: 'POST', body: { phone: '0589990000', password: added.data.password } })).status, 200);
  const seen = (await sara(`/api/admin/customers/${me.id}`)).data;
  assert.equal(seen.customer.paid, undefined);
  assert.equal(seen.orders[0].total, undefined);
  assert.equal((await sara(`/api/admin/customers/${me.id}`, { method: 'PATCH', body: { phone: '0581112222' } })).status, 403);
  assert.equal((await sara('/api/admin/users')).status, 403);
  assert.equal((await customer('/api/admin/customers')).status, 403);
  const id = (await sara('/api/site')).data.user.id;
  await admin(`/api/admin/users/${id}/signout`, { method: 'POST', body: {} });
  assert.equal((await sara('/api/admin/customers')).status, 401);
});

test('Recent Work and Customized Designs are kept apart, and analytics add up', async () => {
  await db.run('DELETE FROM rate');
  const admin = client();
  await admin('/api/auth/login', { method: 'POST', body: { phone: '0500000001', password: 'test-password' } });
  const site = async () => (await admin('/api/site')).data;
  const before = await site();
  assert.ok(before.works.length && before.customWorks.length, 'both galleries start with the samples');
  const recent = (await admin('/api/admin/content/recent')).data.items;
  const custom = (await admin('/api/admin/content/custom')).data.items;
  assert.equal(recent.length, custom.length);
  assert.equal((await admin(`/api/admin/content/custom/${recent[0].id}`, { method: 'DELETE' })).status, 404, 'not in that gallery');
  assert.equal((await admin(`/api/admin/content/custom/${custom[0].id}`, { method: 'DELETE' })).status, 200);
  const after = await site();
  assert.equal(after.customWorks.length, before.customWorks.length - 1);
  assert.equal(after.works.length, before.works.length);
  assert.equal('price' in after.works[0], false);

  const { data } = await admin('/api/admin/analytics?range=all');
  const { total } = await db.get('SELECT SUM(amount) AS total FROM transactions');
  assert.equal(data.now.net, total);
  assert.equal(data.now.gross - data.now.refunds, data.now.net);
  assert.equal(data.revenue.deposits + data.revenue.finals + data.revenue.inFull, data.now.gross);
  assert.equal(data.series.reduce((s, p) => s + p.amount, 0), data.now.net);
  assert.equal(data.previous, null);
  assert.notEqual(data.studio.approvalHours, null);
  assert.notEqual(data.studio.productionDays, null);
  assert.ok((await admin('/api/admin/analytics?range=30d')).data.previous);
  const customer = await phoneUser('0586660001', 'Lulu');
  assert.equal((await customer('/api/admin/analytics')).status, 403);
});

test('the two payments of an odd total add back to it in whole dirhams', async () => {
  const { paymentPlan } = await import('../public/js/pricing.js');
  for (const total of [3, 751, 1001, 1249]) {
    const first = paymentPlan({ total, paid: 0, status: 'approved', kind: 'custom', payment_status: 'unpaid' }, false);
    const rest = paymentPlan({ total, paid: first.due, status: 'completed', kind: 'custom', payment_status: 'part' }, false);
    assert.ok(Number.isInteger(first.due) && Number.isInteger(rest.due), `${total}`);
    assert.equal(first.due + rest.due, total);
  }
});
