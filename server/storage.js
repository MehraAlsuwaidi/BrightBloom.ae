// Where files live: two Vercel Blob stores on Vercel, or folders on this computer.
// "public" holds the portfolio; "private" holds paid downloads and customers' photos.
import { issueSignedToken, presignUrl, head, del, getDownloadUrl } from '@vercel/blob';
import { handleUploadPresigned } from '@vercel/blob/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { HttpError } from './http.js';

const MINUTE = 60_000;

export function createStorage(config) {
  const blob = Boolean(config.vercel || config.publicStore || config.privateStore);
  const isPrivate = (key) => key.startsWith('private/');

  function storeFor(key) {
    const credentials = isPrivate(key) ? config.privateStore : config.publicStore;
    if (!credentials) {
      throw new HttpError(503, `File storage is not set up yet: the ${isPrivate(key) ? 'private' : 'public'} Blob store is missing.`);
    }
    return credentials;
  }

  const local = (key) => path.join(config.dataDir, 'uploads', ...key.split('/'));

  return {
    driver: blob ? 'blob' : 'local',

    /** Answers the Blob browser library with a signed, one-file, size-limited upload address. */
    async blobUpload(req, ticketFor) {
      if (req.body?.type !== 'blob.generate-presigned-url') throw new HttpError(400, 'Bad upload request.');
      return handleUploadPresigned({
        request: req,
        body: req.body,
        webhookPublicKey: 'unused', // completion callbacks are refused above; uploads are checked with head()
        getSignedToken: async (pathname) => {
          const { type, maxBytes } = await ticketFor(pathname);
          const limits = { allowedContentTypes: [type], maximumSizeInBytes: maxBytes };
          const token = await issueSignedToken({
            ...storeFor(pathname), ...limits, pathname, operations: ['put'], validUntil: Date.now() + 60 * MINUTE,
          });
          return { token, urlOptions: { ...limits, addRandomSuffix: false, allowOverwrite: false } };
        },
      });
    },

    /** Local development: save the request body, stopping at the size limit. */
    async localUpload(req, key, maxBytes) {
      const target = local(key);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      let size = 0;
      const limit = new Transform({
        transform(chunk, encoding, done) {
          size += chunk.length;
          done(size > maxBytes ? new HttpError(413, 'That file is too large.') : null, chunk);
        },
      });
      try {
        await pipeline(req, limit, fs.createWriteStream(target, { flags: 'wx' }));
      } catch (error) {
        if (error.code === 'EEXIST') throw new HttpError(409, 'That file was already uploaded.');
        fs.rmSync(target, { force: true });
        throw error;
      }
    },

    /** Confirm the file really arrived, and get the address it is shown at. */
    async stat(key) {
      if (blob) {
        const found = await head(key, storeFor(key)).catch(() => null);
        if (!found) return null;
        return { size: found.size, url: found.url };
      }
      const found = fs.statSync(local(key), { throwIfNoEntry: false });
      return found && { size: found.size, url: `/media/${path.basename(key)}` };
    },

    /** Send a private file to someone who has already been checked. */
    async download(res, key, name, { inline = false } = {}) {
      if (blob) {
        const validUntil = Date.now() + 5 * MINUTE;
        const token = await issueSignedToken({ ...storeFor(key), pathname: key, operations: ['get'], validUntil });
        const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname: key, access: 'private', validUntil });
        return res.redirect(302, inline ? presignedUrl : getDownloadUrl(presignedUrl));
      }
      return inline ? res.sendFile(path.resolve(local(key))) : res.download(local(key), name);
    },

    /** Delete a public file the site no longer shows. Sample artwork is left alone. */
    async removePublic(url) {
      try {
        if (url?.startsWith('/media/')) fs.rmSync(local(`public/${path.basename(url)}`), { force: true });
        else if (url?.includes('.blob.vercel-storage.com/')) await del(url, config.publicStore);
      } catch (error) {
        console.error('Could not delete a file', error.message);
      }
    },

    newKey(visibility, name, extension) {
      const id = crypto.randomBytes(16).toString('hex');
      if (visibility === 'public') return `public/${id}${extension}`;
      const safe = name.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
      return `private/${id}/${safe || 'file'}${extension}`;
    },
  };
}
