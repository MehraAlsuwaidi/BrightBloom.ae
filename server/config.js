import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const list = (value) => (value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export function loadConfig(overrides = {}) {
  const config = {
    root,
    port: Number(env.PORT) || 3000,
    dataDir: path.resolve(env.DATA_DIR || path.join(root, 'data')),
    publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
    production: env.NODE_ENV === 'production',
    demo: env.DEMO_MODE === 'true',
    adminEmails: list(env.ADMIN_EMAILS),
    adminPhones: list(env.ADMIN_PHONES),
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    twilio: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SID
      ? { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN, service: env.TWILIO_VERIFY_SID }
      : null,
    ziinaKey: env.ZIINA_API_KEY || '',
    ziinaTest: env.ZIINA_TEST_MODE === 'true',
    ...overrides,
  };
  // Demo mode lets anyone sign in as anyone, so it must never run on a live site.
  if (config.demo && config.production) {
    throw new Error('DEMO_MODE cannot be used when NODE_ENV=production.');
  }
  if (config.production && !config.publicUrl) {
    throw new Error('Set PUBLIC_URL to your site address when NODE_ENV=production.');
  }
  return config;
}
