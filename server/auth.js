import crypto from 'node:crypto';
import { promisify } from 'node:util';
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

const scrypt = promisify(crypto.scrypt);

export function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new HttpError(400, 'Use a password of at least 8 characters.');
  }
  return password;
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64url')}.${(await scrypt(checkPassword(password), salt, 32)).toString('base64url')}`;
}

export async function passwordMatches(password, stored) {
  // An unknown number costs the same work as a wrong password.
  const [salt, hash] = (stored || 'AAAAAAAAAAAAAAAAAAAAAA.AAAA').split('.');
  const given = await scrypt(String(password || '').slice(0, 128), Buffer.from(salt, 'base64url'), 32);
  const want = Buffer.from(hash, 'base64url');
  return Boolean(stored) && want.length === given.length && crypto.timingSafeEqual(want, given);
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

  async function startSession(res, user) {
    if (user.blocked) throw new HttpError(403, 'This account is blocked. Contact us on WhatsApp.');
    const token = crypto.randomBytes(32).toString('hex');
    await db.run('DELETE FROM sessions WHERE expires < ?', Date.now());
    await db.insert('sessions', { token_hash: sha(token), user_id: user.id, expires: Date.now() + SESSION_DAYS * DAY });
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86_400));
    return user;
  }

  const welcome = (userId) => db.insert('notifications', {
    user_id: userId, title: 'Welcome to BrightBloom', body: 'Your account is ready.',
    link: '/order', created_at: new Date().toISOString(),
  });

  async function makeAdmin(user) {
    if (user.role === 'admin') return;
    await db.update('users', user.id, { role: 'admin' });
    user.role = 'admin';
  }

  /** Find or create the account for an email Google has verified, then start a session. */
  async function signIn(res, { email, name = '' }) {
    const created = await db.run('INSERT OR IGNORE INTO users (email, name, created_at) VALUES (?, ?, ?)',
      email, name, new Date().toISOString());
    const user = await db.get('SELECT * FROM users WHERE email = ?', email);
    if (created) await welcome(user.id);
    // The addresses named in the settings always have full access, whatever was chosen in the app.
    if (config.adminEmails.includes(email)) {
      await makeAdmin(user);
      if (user.staff_role) await db.update('users', user.id, { staff_role: '' });
      user.staff_role = '';
    }
    if (!user.name && name) {
      await db.update('users', user.id, { name });
      user.name = name;
    }
    return startSession(res, user);
  }

  // ---------- Mobile number and password ----------
  // Nothing proves who owns a number, so it never grants the admin view on a live site and never
  // takes over an account that already exists.
  async function register(res, { phone, name, password }) {
    const hash = await hashPassword(password);
    const created = await db.run('INSERT OR IGNORE INTO users (phone, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
      phone, name, hash, new Date().toISOString());
    if (!created) throw new HttpError(409, 'That number already has an account. Sign in, or message us on WhatsApp.');
    const user = await db.get('SELECT * FROM users WHERE phone = ?', phone);
    await welcome(user.id);
    if (config.demo && config.adminPhones.map(normalisePhone).includes(phone)) await makeAdmin(user);
    return startSession(res, user);
  }

  async function logIn(res, { phone, password }) {
    const user = await db.get('SELECT * FROM users WHERE phone = ?', phone);
    if (!await passwordMatches(password, user?.password_hash)) {
      throw new HttpError(401, 'The number or password is not right.');
    }
    return startSession(res, user);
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

  return { currentUser, signIn, register, logIn, signOut, googleIdentity };
}
