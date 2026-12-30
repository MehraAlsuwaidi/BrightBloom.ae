// Runs the real Vercel Blob library against a small stand-in for the Blob service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { uploadPresigned } from '@vercel/blob/client';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

const stored = new Map();
const listen = (server) => new Promise((resolve) => server.listen(0, () => resolve(`http://127.0.0.1:${server.address().port}`)));

const fakeBlob = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://blob');
  const body = Buffer.concat(await req.toArray());
  const reply = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  const describe = (pathname) => {
    const file = stored.get(pathname);
    const address = `https://store.public.blob.vercel-storage.com/${pathname}`;
    return { url: address, downloadUrl: address, pathname, size: file.body.length, contentType: file.type,
      contentDisposition: 'inline', cacheControl: '', uploadedAt: new Date().toISOString(), etag: '1' };
  };
  if (url.pathname === '/signed-token') {
    const scope = { ...JSON.parse(body), storeId: 'store' };
    const delegationToken = `${Buffer.from(JSON.stringify(scope)).toString('base64url')}.signature`;
    return reply(200, { delegationToken, clientSigningToken: 'secret', validUntil: scope.validUntil });
  }
  if (req.method === 'PUT') {
    const pathname = url.searchParams.get('pathname');
    assert.ok(url.searchParams.get('vercel-blob-signature'), 'upload address is signed');
    stored.set(pathname, { body, type: req.headers['x-content-type'] });
    return reply(200, describe(pathname));
  }
  const pathname = url.searchParams.get('url');
  if (stored.has(pathname)) return reply(200, describe(pathname));
  return reply(404, { error: { code: 'not_found' } });
});

test('uploads and private downloads go through Blob', async (t) => {
  process.env.VERCEL_BLOB_API_URL = await listen(fakeBlob);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-blob-'));
  const app = createApp(loadConfig({
    dataDir, vercel: false, databaseUrl: '', demo: true, production: false, publicUrl: '', ziinaKey: '', twilio: null,
    publicStore: { token: 'vercel_blob_rw_publicstore_x' }, privateStore: { token: 'vercel_blob_rw_privatestore_x' },
    adminPhones: ['+971500000001'], adminEmails: [],
  }));
  const server = http.createServer(app);
  const base = await listen(server);
  t.after(() => {
    server.close(); fakeBlob.close(); app.locals.db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let cookie = '';
  const call = async (url, { method = 'GET', body } = {}) => {
    const response = await fetch(base + url, {
      method, redirect: 'manual', body: body && JSON.stringify(body),
      headers: { 'x-bb': '1', cookie, ...(body && { 'content-type': 'application/json' }) },
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: response.status, location: response.headers.get('location'), data: await response.json().catch(() => null) };
  };
  const sent = await call('/api/auth/otp/send', { method: 'POST', body: { phone: '0500000001' } });
  await call('/api/auth/otp/verify', { method: 'POST', body: { phone: '0500000001', code: sent.data.demoCode } });

  const upload = async (purpose, type, content, name) => {
    const { data } = await call('/api/uploads', { method: 'POST', body: { purpose, type, name, size: content.length } });
    assert.equal(data.driver, 'blob');
    await uploadPresigned(data.key, new Blob([content], { type }), {
      access: data.access, contentType: type, handleUploadUrl: `${base}/api/uploads/blob`, headers: { 'x-bb': '1', cookie },
    });
    return data.key;
  };

  const mediaKey = await upload('media', 'video/mp4', 'preview', 'preview.mp4');
  const deliveryKey = await upload('delivery', 'application/zip', 'design', 'My Pack.zip');
  assert.match(deliveryKey, /^private\/\w+\/My-Pack\.zip$/);
  const added = await call('/api/admin/content/products', { method: 'POST', body: { title: 'Pack', price: 50, mediaKey, deliveryKey } });
  assert.equal(added.status, 200, added.data?.error);
  const site = await call('/api/site');
  const pack = site.data.products.find((p) => p.title === 'Pack');
  assert.match(pack.media, /^https:\/\/store\.public\.blob\.vercel-storage\.com\/public\//);

  const bought = await call('/api/purchases', { method: 'POST', body: { productId: pack.id, name: 'A', phone: '0500000001' } });
  const pay = await call(`/api/orders/${bought.data.order.id}/pay`, { method: 'POST' });
  await call(`/api/demo-pay/${pay.data.url.split('/').pop()}`, { method: 'POST' });
  const [order] = (await call('/api/orders')).data.orders;
  const download = await call(`/api/files/${order.deliveries[0].id}`);
  assert.equal(download.status, 302);
  assert.match(download.location, /\.private\.blob\.vercel-storage\.com\/private\//);
  assert.match(download.location, /vercel-blob-signature=/);
});
