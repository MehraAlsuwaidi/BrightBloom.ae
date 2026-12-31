import crypto from 'node:crypto';
import { HttpError } from './http.js';

const DAY = 86_400_000;
const SESSION_DAYS = 30;
const COOKIE = 'bb_session';

const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');

/** Accepts 05x xxx xxxx, 5xxxxxxxx, 00971… or +<country><number> and returns +E.164. */
export function normalisePhone(input) {
  let phone = String(input || '').replace(/[\s\-().]/g, '');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  else if (/^05\d{8}$/.test(phone)) phone = `+971${phone.slice(1)}`;
  else if (/^5\d{8}$/.test(phone)) phone = `+971${phone}`;
  else if (/^971\d{8,9}$/.test(phone)) phone = `+${phone}`;
  // The country code typed in front of a local number keeps its leading zero by mistake.
  phone = phone.replace(/^\+9710(?=5\d{8}$)/, '+971');
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    throw new HttpError(400, 'Enter a valid mobile number, for example 050 123 4567.');
  }
  return phone;
}

export function createAuth(db, config) {
  const readCookie = (req) => (req.headers.cookie || '')
    .split(';').map((c) => c.trim().split('='))
    .find(([name]) => name === COOKIE)?.[1];

  const cookie = (value, maxAge) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.production ? '; Secure' : ''}`;

  async function currentUser(req) {
    const token = readCookie(req);
    if (!token) return null;
    return await db.get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires > ? AND u.blocked = 0`, sha(token), Date.now()) || null;
  }

  /** Find or create the account for a verified email or phone, then start a session. */
  async function signIn(res, { email = null, phone = null, name = '' }) {
    const column = email ? 'email' : 'phone';
    const value = email || phone;
    const created = await db.run(`INSERT OR IGNORE INTO users (${column}, name, created_at) VALUES (?, ?, ?)`,
      value, name, new Date().toISOString());
    const user = await db.get(`SELECT * FROM users WHERE ${column} = ?`, value);
    if (created) {
      await db.insert('notifications', {
        user_id: user.id, title: 'Welcome to BrightBloom', body: 'Your account is ready.',
        link: '/order', created_at: new Date().toISOString(),
      });
    }
    if (user.blocked) throw new HttpError(403, 'This account is blocked. Contact us on WhatsApp.');
    const admins = email ? config.adminEmails : config.adminPhones.map(normalisePhone);
    if (admins.includes(value) && user.role !== 'admin') {
      await db.update('users', user.id, { role: 'admin' });
      user.role = 'admin';
    }
    if (!user.name && name) {
      await db.update('users', user.id, { name });
      user.name = name;
    }
    const token = crypto.randomBytes(32).toString('hex');
    await db.run('DELETE FROM sessions WHERE expires < ?', Date.now());
    await db.insert('sessions', { token_hash: sha(token), user_id: user.id, expires: Date.now() + SESSION_DAYS * DAY });
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86_400));
    return user;
  }

  async function signOut(req, res) {
    const token = readCookie(req);
    if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
    res.setHeader('Set-Cookie', cookie('', 0));
  }

  // ---------- Google ----------
  let jwks = { keys: [], fetched: 0 };

  async function googleIdentity(credential) {
    if (!config.googleClientId) throw new HttpError(503, 'Google sign-in is not set up yet.');
    const [head, body, signature] = String(credential || '').split('.');
    let header, claims;
    try {
      header = JSON.parse(Buffer.from(head, 'base64url'));
      claims = JSON.parse(Buffer.from(body, 'base64url'));
    } catch {
      throw new HttpError(401, 'Google sign-in failed. Try again.');
    }
    if (Date.now() - jwks.fetched > 3_600_000 || !jwks.keys.some((k) => k.kid === header.kid)) {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/certs');
      if (!response.ok) throw new HttpError(502, 'Could not reach Google. Try again.');
      jwks = { ...(await response.json()), fetched: Date.now() };
    }
    const jwk = jwks.keys.find((k) => k.kid === header.kid);
    const valid = jwk && header.alg === 'RS256' && crypto.verify(
      'RSA-SHA256', Buffer.from(`${head}.${body}`),
      crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature || '', 'base64url'));
    if (!valid
      || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)
      || claims.aud !== config.googleClientId
      || claims.exp * 1000 < Date.now()
      || claims.email_verified !== true) {
      throw new HttpError(401, 'Google sign-in failed. Try again.');
    }
    return { email: claims.email.toLowerCase(), name: claims.name || '' };
  }

  // ---------- Phone and one-time code ----------
  async function twilio(path, form) {
    const { sid, token, service } = config.twilio;
    const response = await fetch(`https://verify.twilio.com/v2/Services/${service}/${path}`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      body: new URLSearchParams(form),
    });
    return { ok: response.ok, data: await response.json().catch(() => ({})) };
  }

  async function sendCode(phone) {
    if (!config.twilio && !config.demo) throw new HttpError(503, 'Phone sign-in is not set up yet.');
    const now = Date.now();
    const row = await db.get('SELECT * FROM otps WHERE phone = ?', phone);
    if (row && now - row.sent_at < 30_000) throw new HttpError(429, 'Wait 30 seconds before asking for a new code.');
    const fresh = !row || now - row.window_start > 3_600_000;
    if (!fresh && row.sends >= 5) throw new HttpError(429, 'Too many codes requested. Try again in an hour.');

    let code = null;
    if (config.twilio) {
      const { ok } = await twilio('Verifications', { To: phone, Channel: 'sms' });
      if (!ok) throw new HttpError(502, 'We could not send the code. Check the number and try again.');
    } else {
      code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    }
    await db.run(`INSERT INTO otps (phone, code_hash, expires, attempts, sent_at, window_start, sends)
      VALUES (?, ?, ?, 0, ?, ?, ?) ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash,
      expires = excluded.expires, attempts = 0, sent_at = excluded.sent_at,
      window_start = excluded.window_start, sends = excluded.sends`,
      phone, code && sha(code), now + 600_000, now, fresh ? now : row.window_start, fresh ? 1 : row.sends + 1);
    // The code is only ever returned to the browser in demo mode.
    return config.twilio ? {} : { demoCode: code };
  }

  async function checkCode(phone, code) {
    const row = await db.get('SELECT * FROM otps WHERE phone = ?', phone);
    if (!row || row.expires < Date.now()) throw new HttpError(400, 'That code has expired. Ask for a new one.');
    // Counted in one statement, so guesses sent at the same moment cannot slip past the limit.
    if (!await db.run('UPDATE otps SET attempts = attempts + 1 WHERE phone = ? AND attempts < 5', phone)) {
      throw new HttpError(429, 'Too many wrong tries. Ask for a new code.');
    }
    let ok;
    if (config.twilio) {
      const result = await twilio('VerificationCheck', { To: phone, Code: String(code) });
      ok = result.ok && result.data.status === 'approved';
    } else {
      ok = config.demo && row.code_hash === sha(String(code));
    }
    if (!ok) throw new HttpError(400, 'That code is not right. Check the message and try again.');
    await db.run('UPDATE otps SET expires = 0 WHERE phone = ?', phone);
  }

  return { currentUser, signIn, signOut, googleIdentity, sendCode, checkCode };
}
