import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';
import { quote, DEFAULT_PRICES } from '../server/pricing.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-test-'));
let server, base, db;

before(async () => {
  const app = createApp(loadConfig({
    dataDir, demo: true, production: false, publicUrl: '', ziinaKey: '', twilio: null,
    googleClientId: '', adminPhones: ['+971500000001'], adminEmails: [],
  }));
  db = app.locals.db;
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (url, { method = 'GET', body, form, headers = {} } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: { 'x-bb': '1', cookie, ...(body && { 'content-type': 'application/json' }), ...headers },
      body: form || (body && JSON.stringify(body)),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* a file */ }
    return { status: response.status, data };
  };
}

async function phoneUser(phone, name) {
  const call = client();
  const sent = await call('/api/auth/otp/send', { method: 'POST', body: { phone } });
  const verified = await call('/api/auth/otp/verify', { method: 'POST', body: { phone, code: sent.data.demoCode, name } });
  assert.equal(verified.status, 200);
  return call;
}

const total = (selection) => quote(selection, DEFAULT_PRICES).total;

test('prices follow the price list', () => {
  assert.equal(total({ plan: 'package1', characters: 2 }), 650);
  assert.equal(total({ plan: 'package1', characters: 3 }), 800);
  assert.equal(total({ plan: 'package2', characters: 1 }), 750);
  assert.equal(total({ plan: 'package2', characters: 4 }), 1050);
  assert.equal(total({ plan: 'custom', characters: 2, logo: 'none' }), 650);
  assert.equal(total({ plan: 'custom', characters: 3, logo: 'custom', image: true }), 1150);
  // Add-ons only apply to Custom.
  assert.equal(total({ plan: 'package1', characters: 2, logo: 'custom', image: true }), 650);
  assert.throws(() => total({ plan: 'package1', characters: 0 }));
  assert.throws(() => total({ plan: 'toString', characters: 2 }));
});

test('an order goes from request to approval, payment and download', async () => {
  const customer = await phoneUser('050 111 2222', 'Test Customer');
  const admin = await phoneUser('0500000001', 'Owner');
  const stranger = await phoneUser('0553334444', 'Stranger');

  const form = new FormData();
  Object.entries({ plan: 'custom', characters: '3', logo: 'custom', image: 'true', name: 'Test Customer',
    phone: '0501112222', occasion: 'Birthday', brief: 'A party', total: '1' }).forEach(([k, v]) => form.append(k, v));
  form.append('references', new Blob(['photo'], { type: 'image/png' }), 'face.png');
  const made = await customer('/api/orders', { method: 'POST', form });
  assert.equal(made.status, 201);
  const { id, total: price, status, phone, references } = made.data.order;
  assert.deepEqual([price, status, phone], [1150, 'pending', '+971501112222']);

  assert.equal((await customer(`/api/orders/${id}/pay`, { method: 'POST' })).status, 409, 'cannot pay before approval');
  assert.equal((await customer('/api/admin/orders')).status, 403);
  assert.equal((await stranger(`/api/orders/${id}/pay`, { method: 'POST' })).status, 404);
  assert.equal((await stranger(`/api/files/${references[0].id}`)).status, 404);
  assert.equal((await client()(`/api/files/${references[0].id}`)).status, 401);

  const listed = await admin('/api/admin/orders');
  assert.equal(listed.data.orders[0].phone, '+971501112222');
  assert.ok(listed.data.orders[0].created_at);
  assert.equal((await admin(`/api/admin/orders/${id}`, { method: 'PATCH', body: { status: 'approved' } })).status, 200);

  const delivery = new FormData();
  delivery.append('file', new Blob(['finished video'], { type: 'video/mp4' }), 'final.mp4');
  await admin(`/api/admin/orders/${id}/delivery`, { method: 'POST', form: delivery });
  const fileId = (await customer('/api/orders')).data.orders[0].deliveries[0].id;
  assert.equal((await customer(`/api/files/${fileId}`)).status, 402, 'locked until paid');

  const pay = await customer(`/api/orders/${id}/pay`, { method: 'POST' });
  const intent = pay.data.url.split('/').pop();
  assert.equal((await stranger(`/api/demo-pay/${intent}`, { method: 'POST' })).status, 404);
  assert.equal((await customer(`/api/demo-pay/${intent}`, { method: 'POST' })).status, 200);
  assert.equal((await customer(`/api/files/${fileId}`)).data, 'finished video');

  const notes = (await customer('/api/notifications')).data.items.map((n) => n.title).join(' | ');
  assert.match(notes, /Request BB-\d+ sent/);
  assert.match(notes, /Approved/);
  assert.match(notes, /Payment received/);
});

test('a paid ready-made design is delivered straight away', async () => {
  const admin = await phoneUser('+971500000001 ', 'Owner').catch(async () => {
    db.run('DELETE FROM otps'); return phoneUser('+971500000001', 'Owner');
  });
  const form = new FormData();
  form.append('title', 'Story pack');
  form.append('price', '50');
  form.append('media', new Blob(['preview'], { type: 'image/png' }), 'preview.png');
  form.append('delivery', new Blob(['secret design'], { type: 'application/zip' }), 'pack.zip');
  assert.equal((await admin('/api/admin/content/products', { method: 'POST', form })).status, 200);
  const product = db.get("SELECT * FROM products WHERE title = 'Story pack'");
  assert.equal((await client()(`/media/${product.delivery_file}`)).status, 404, 'paid file is not public');

  const buyer = await phoneUser('0567778888', 'Buyer');
  const bought = await buyer('/api/purchases', { method: 'POST', body: { productId: product.id, name: 'Buyer', phone: '0567778888' } });
  const pay = await buyer(`/api/orders/${bought.data.order.id}/pay`, { method: 'POST' });
  await buyer(`/api/demo-pay/${pay.data.url.split('/').pop()}`, { method: 'POST' });
  const [order] = (await buyer('/api/orders')).data.orders;
  assert.equal(order.status, 'completed');
  assert.equal((await buyer(`/api/files/${order.deliveries[0].id}`)).data, 'secret design');
});

test('requests from other sites and wrong codes are refused', async () => {
  const call = client();
  assert.equal((await call('/api/auth/otp/send', { method: 'POST', body: { phone: '0529990000' }, headers: { 'x-bb': '' } })).status, 403);
  await call('/api/auth/otp/send', { method: 'POST', body: { phone: '0529990000' } });
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('/api/auth/otp/verify', { method: 'POST', body: { phone: '0529990000', code: 'nope' } })).status, 400);
  }
  assert.equal((await call('/api/auth/otp/verify', { method: 'POST', body: { phone: '0529990000', code: 'nope' } })).status, 429);
});

test('demo mode refuses to start in production', () => {
  assert.throws(() => loadConfig({ demo: true, production: true, publicUrl: 'https://example.com' }));
});
