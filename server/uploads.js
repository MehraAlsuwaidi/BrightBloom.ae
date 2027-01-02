// An upload happens in three steps: ask for a ticket, send the file to storage, then use the key.
import { HttpError } from './http.js';

// SVG and HTML are left out on purpose: they can carry scripts.
const MEDIA = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
};
const PURPOSES = {
  media: { visibility: 'public', types: MEDIA, maxMb: 100, admin: true },
  delivery: { visibility: 'private', types: { ...MEDIA, 'application/zip': '.zip', 'application/pdf': '.pdf' }, maxMb: 300, admin: true },
  preview: { visibility: 'private', types: MEDIA, maxMb: 100, admin: true },
  reference: {
    visibility: 'private', types: { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }, maxMb: 15, admin: false,
  },
};

/** What a customer may attach to an order, so the form can say so before uploading. */
export const REFERENCE_RULES = { types: Object.keys(PURPOSES.reference.types), maxMb: PURPOSES.reference.maxMb };

export function createUploads(db, storage) {
  const max = (purpose) => PURPOSES[purpose].maxMb * 1024 * 1024;

  /** The ticket for a key, only for the person who asked for it. */
  async function ticket(user, key) {
    const row = await db.get('SELECT * FROM uploads WHERE key = ? AND user_id = ? AND used = 0', String(key), user.id);
    if (!row) throw new HttpError(404, 'Upload not found. Try again.');
    return { ...row, maxBytes: max(row.purpose) };
  }

  async function start(user, { purpose, type, name, size }) {
    const rule = Object.hasOwn(PURPOSES, purpose) && PURPOSES[purpose];
    if (!rule) throw new HttpError(400, 'Unknown upload.');
    if (rule.admin && user.role !== 'admin') throw new HttpError(403, 'Admins only.');
    if (!Object.hasOwn(rule.types, type)) throw new HttpError(400, 'That file type is not supported.');
    if (!(size > 0 && size <= max(purpose))) throw new HttpError(413, `Files here can be up to ${rule.maxMb} MB.`);
    const hourAgo = Date.now() - 3_600_000;
    const recent = await db.get('SELECT COUNT(*) AS n FROM uploads WHERE user_id = ? AND created_at > ?', user.id, hourAgo);
    if (user.role !== 'admin' && recent.n >= 30) throw new HttpError(429, 'Too many uploads. Try again later.');

    const fileName = String(name || 'file').slice(0, 120);
    const key = storage.newKey(rule.visibility, fileName, rule.types[type]);
    await db.insert('uploads', { key, user_id: user.id, purpose, type, name: fileName, created_at: Date.now() });
    return { key, type, driver: storage.driver, access: rule.visibility };
  }

  /** Turn uploaded keys into files, checking each one belongs to this person and really arrived. */
  async function claim(user, keys, purpose, limit = 1) {
    const list = [keys].flat().filter(Boolean);
    if (list.length > limit) throw new HttpError(400, `Choose up to ${limit} files.`);
    const files = [];
    for (const key of new Set(list)) {
      const row = await ticket(user, key);
      if (row.purpose !== purpose) throw new HttpError(400, 'That upload cannot be used here.');
      const found = await storage.stat(row.key);
      if (!found || found.size > row.maxBytes) throw new HttpError(400, 'The upload did not finish. Choose the file again.');
      files.push({ key: row.key, name: row.name, type: row.type, url: found.url });
    }
    for (const { key } of files) await db.run('UPDATE uploads SET used = 1 WHERE key = ?', key);
    return files;
  }

  return { start, ticket, claim };
}
