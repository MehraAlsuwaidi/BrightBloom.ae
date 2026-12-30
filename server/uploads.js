import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { HttpError } from './auth.js';

// SVG and HTML are left out on purpose: they can carry scripts.
const TYPES = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
};
const DELIVERY_TYPES = { ...TYPES, 'application/zip': '.zip', 'application/x-zip-compressed': '.zip', 'application/pdf': '.pdf' };

export function createUploader(dataDir, folder, { types = TYPES, maxMb = 80, maxFiles = 1 } = {}) {
  return multer({
    storage: multer.diskStorage({
      destination: path.join(dataDir, 'uploads', folder),
      filename: (req, file, done) => done(null, crypto.randomBytes(16).toString('hex') + types[file.mimetype]),
    }),
    limits: { fileSize: maxMb * 1024 * 1024, files: maxFiles, fields: 30 },
    fileFilter: (req, file, done) => {
      if (Object.hasOwn(types, file.mimetype)) done(null, true);
      else done(new HttpError(400, 'That file type is not supported. Use JPG, PNG, WebP, MP4, WebM or MOV.'));
    },
  });
}

export { DELIVERY_TYPES };

export const removeFiles = (files) => {
  for (const file of [files].flat().filter(Boolean)) fs.rm(file.path, { force: true }, () => {});
};
