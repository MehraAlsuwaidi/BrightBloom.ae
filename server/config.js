import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const list = (value) => (value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** A Vercel Blob store is reached with its read-write token, or with its store id. */
function store(token, storeId) {
  if (token) return { token };
  if (storeId) return { storeId };
  return null;
}

/** The address Vercel gave this deployment, used to bring buyers back after paying. */
function vercelUrl() {
  const host = env.VERCEL_ENV === 'production' ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
  return host ? `https://${host}` : '';
}

export function verificationCode(value = '') {
  const code = value.match(/content\s*=\s*["']([^"']+)["']/)?.[1] ?? value.trim();
  return /^[\w-]{20,}$/.test(code) ? code : '';
}

export function loadConfig(overrides = {}) {
  const vercel = Boolean(env.VERCEL);
  const dataDir = path.resolve(env.DATA_DIR || path.join(root, 'data'));
  const config = {
    root,
    vercel,
    port: Number(env.PORT) || 3000,
    dataDir,
    databaseUrl: env.TURSO_DATABASE_URL || '',
    databaseToken: env.TURSO_AUTH_TOKEN || '',
    publicStore: store(env.BLOB_READ_WRITE_TOKEN, env.BLOB_STORE_ID),
    privateStore: store(env.PRIVATE_BLOB_READ_WRITE_TOKEN, env.PRIVATE_BLOB_STORE_ID),
    publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || vercelUrl()).replace(/\/$/, ''),
    production: vercel || env.NODE_ENV === 'production',
    demo: env.DEMO_MODE === 'true',
    adminEmails: list(env.ADMIN_EMAILS),
    adminPhones: list(env.ADMIN_PHONES),
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    // Accepts the code alone or the whole <meta> tag copied from Search Console.
    siteVerification: verificationCode(env.GOOGLE_SITE_VERIFICATION),
    contactEmail: /^[^@\s<>"']+@[^@\s<>"']+$/.test(env.CONTACT_EMAIL || '') ? env.CONTACT_EMAIL : '',
    twilio: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SID
      ? { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN, service: env.TWILIO_VERIFY_SID }
      : null,
    ziinaKey: env.ZIINA_API_KEY || '',
    ziinaTest: env.ZIINA_TEST_MODE === 'true',
    ...overrides,
  };
  // Demo mode lets anyone sign in as anyone, so it must never run on a live site.
  if (config.demo && config.production) {
    throw new Error('DEMO_MODE cannot be used on a live site.');
  }
  if (config.production && !config.publicUrl) {
    throw new Error('Set PUBLIC_URL to your site address.');
  }
  return config;
}
