// The customer's reference pictures on the order form: added, uploaded one by one, replaced or
// removed. The list lives here, so an upload carries on if the visitor looks at another page.
import { uploadFile } from './core.js';

export const MAX_FILES = 6;
let list = [];
let owner = null;
let changed = () => {};
let lastId = 0;

const save = () => changed();

/** Call when the order page opens. `saved` is what the draft remembers of finished uploads. */
export function openFiles(userId, saved, onChange) {
  if (owner !== userId) list = [];
  owner = userId;
  if (!list.length && saved?.owner === userId) list = saved.files.map((f) => ({ ...f, id: ++lastId, status: 'done' }));
  changed = onChange;
}

export const files = () => list;
export const uploadedKeys = () => list.filter((f) => f.status === 'done').map((f) => f.key);
/** What the draft keeps, so a reload does not lose finished uploads. */
export const savedFiles = () => ({ owner, files: list.filter((f) => f.status === 'done').map(({ key, name, size }) => ({ key, name, size })) });

async function send(item) {
  item.status = 'uploading';
  item.progress = 0;
  item.error = '';
  save();
  try {
    item.key = await uploadFile(item.file, 'reference', (percent) => {
      item.progress = percent;
      save();
    });
    item.status = 'done';
  } catch (error) {
    item.status = 'error';
    item.error = error.message;
  }
  save();
}

/** Returns why any file was turned away. `replace` is the id of one to swap out. */
export function addFiles(picked, rules, replace) {
  const problems = [];
  for (const file of picked) {
    if (!rules.types.includes(file.type)) { problems.push(`${file.name}: use a JPG, PNG or WebP picture.`); continue; }
    if (file.size > rules.maxMb * 1024 * 1024) { problems.push(`${file.name} is over ${rules.maxMb} MB.`); continue; }
    const at = replace ? list.findIndex((f) => f.id === replace) : -1;
    if (at < 0 && list.length >= MAX_FILES) { problems.push(`Choose up to ${MAX_FILES} photos.`); break; }
    const item = { id: ++lastId, name: file.name, size: file.size, file, url: URL.createObjectURL(file) };
    if (at < 0) list.push(item);
    else {
      drop(list[at]);
      list[at] = item;
      replace = null;
    }
    send(item);
  }
  return problems;
}

const drop = (item) => { if (item.url) URL.revokeObjectURL(item.url); };
export function removeFile(id) {
  list.filter((f) => f.id === id).forEach(drop);
  list = list.filter((f) => f.id !== id);
  save();
}
export function retryFile(id) {
  const item = list.find((f) => f.id === id);
  if (item?.file) send(item);
}
export function clearFiles() {
  list.forEach(drop);
  list = [];
}
