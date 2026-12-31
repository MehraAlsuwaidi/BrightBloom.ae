// Shared helpers: safe HTML, API calls, state, navigation.
import { holdScroll } from './smooth.js';
import { lang } from './i18n.js';
class Safe {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const render = (value) => {
  if (value instanceof Safe) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  if (value === null || value === undefined || value === false) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
};
/** Tagged template. Everything interpolated is escaped unless it is itself html``. */
export const html = (strings, ...values) =>
  new Safe(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));

export const state = { site: null };
export const user = () => state.site?.user;

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'x-bb': '1' };
  if (body) headers['content-type'] = 'application/json';
  let response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: body && JSON.stringify(body) });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: response.status });
  }
  return data;
}

/** Send one file to storage and return the key that stands for it. */
export async function uploadFile(file, purpose, onProgress) {
  const type = file.type === 'application/x-zip-compressed' ? 'application/zip' : file.type;
  const ticket = await api('/uploads', { method: 'POST', body: { purpose, type, name: file.name, size: file.size } });
  try {
    if (ticket.driver === 'blob') {
      // Straight from the browser to Vercel Blob, so large videos do not pass through the server.
      const { uploadPresigned } = await import('/js/vendor/blob-client.js');
      await uploadPresigned(ticket.key, file, {
        access: ticket.access, contentType: ticket.type,
        handleUploadUrl: '/api/uploads/blob', headers: { 'x-bb': '1' },
        onUploadProgress: onProgress && (({ percentage }) => onProgress(percentage)),
      });
    } else {
      // XMLHttpRequest rather than fetch, because it can say how far it has got.
      await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('PUT', `/api/uploads/local?key=${encodeURIComponent(ticket.key)}`);
        request.setRequestHeader('x-bb', '1');
        request.setRequestHeader('content-type', ticket.type);
        if (onProgress) request.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
        request.onload = () => (request.status < 300 ? resolve() : reject(new Error(request.responseText)));
        request.onerror = () => reject(new Error('No connection.'));
        request.send(file);
      });
    }
  } catch (error) {
    console.error(error);
    throw new Error(`${file.name} did not upload. Check your connection and try again.`);
  }
  return ticket.key;
}

export async function refreshSite() {
  state.site = await api('/site');
}

let toastTimer;
export function toast(message, error = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = error ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 4500);
}

/** Run a request from a button or form, blocking double taps and showing errors. */
export async function busy(button, task) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    return await task();
  } catch (error) {
    toast(error.message, true);
  } finally {
    if (button) button.disabled = false;
  }
}

export function go(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  dispatchEvent(new Event('bb:route'));
}

export const aed = (n) => (lang === 'ar' ? `${Number(n).toLocaleString('en-AE')} د.إ` : `AED ${Number(n).toLocaleString('en-AE')}`);
export const when = (iso) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isVideo = (src) => /\.(mp4|webm|mov)$/i.test(src);

export function media(src, label, { autoplay = false } = {}) {
  if (!isVideo(src)) return html`<img src="${src}" alt="${label}" loading="lazy">`;
  const poster = src.startsWith('/assets/samples/') ? src.replace(/\.mp4$/, '.jpg') : '';
  return html`<video src="${src}" ${poster && html`poster="${poster}"`} aria-label="${label}" muted loop playsinline
    preload="${poster ? 'none' : 'metadata'}" ${autoplay && !reducedMotion() ? 'autoplay' : ''}></video>`;
}

export function lightbox(src, label) {
  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.innerHTML = String(html`
    <figure class="frame">${media(src, label)}</figure>
    <p>${label}</p>
    <form method="dialog"><button class="btn light">Close</button></form>`);
  const video = dialog.querySelector('video');
  if (video) { video.controls = true; video.muted = false; video.play().catch(() => {}); }
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { holdScroll(false); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  holdScroll(true);
}

export const needSignIn = (next) => go(`/login?next=${encodeURIComponent(next)}`, { replace: true });
