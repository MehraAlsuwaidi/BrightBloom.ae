// Previews and finished files: shared by the order screen and a designer's job sheet.
import { html, api, uploadFile, busy, toast } from '../core.js';
import { t } from '../i18n.js';

const reload = () => dispatchEvent(new Event('bb:route'));

/** A copy of a picture with “BrightBloom preview” written across it. */
async function watermark(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const pen = canvas.getContext('2d');
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const size = Math.max(18, Math.round(canvas.width / 14));
  pen.font = `600 ${size}px sans-serif`;
  pen.textAlign = 'center';
  pen.fillStyle = 'rgba(255, 255, 255, 0.5)';
  pen.strokeStyle = 'rgba(60, 10, 30, 0.35)';
  pen.translate(canvas.width / 2, canvas.height / 2);
  pen.rotate(-Math.PI / 6);
  const reach = canvas.width + canvas.height;
  for (let y = -reach / 2; y < reach / 2; y += size * 4) {
    for (let x = -reach / 2; x < reach / 2; x += size * 12) {
      pen.strokeText('BrightBloom preview', x, y);
      pen.fillText('BrightBloom preview', x, y);
    }
  }
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  return new File([blob], `preview-${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' });
}

const list = (files, removable, view) => files.map((f) => html`
  <span class="adm-file"><a class="chip" href="/api/files/${f.id}" ${view ? html`target="_blank" rel="noopener"` : 'download'} translate="no">${f.name}</a>
    ${removable && html`<button type="button" class="adm-icon" data-remove-file="${f.id}" aria-label="Remove">✕</button>`}</span>`);

/** `may`: upload previews and files, release them, and remove them. */
export const workFiles = (job, { upload, release, remove }) => html`
  <h3>Previews for the customer</h3>
  <div class="actions">${list(job.previews, remove, true)}${!job.previews.length && html`<p>No previews yet.</p>`}</div>
  ${job.preview_answer === 'approved' && html`<p class="terms">The customer approved the latest preview.</p>`}
  ${upload && job.confirmed && !job.released_at && html`
    <label class="btn small light file">Upload preview<input type="file" data-preview-file accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"></label>
    <p class="adm-hint">Pictures are watermarked for you. Watermark videos before uploading them.</p>`}
  <h3>Finished files</h3>
  <div class="actions">${list(job.deliveries, remove, false)}${!job.deliveries.length && html`<p>None uploaded yet.</p>`}</div>
  ${upload && (!job.released_at || remove) && html`<label class="btn small light file">Upload finished file<input type="file" data-deliver></label>`}
  ${job.released_at ? html`<p class="terms">Released to the customer. They can download once the order is paid in full.</p>`
    : release && job.deliveries.length > 0 && ['design_completed', 'ready'].includes(job.production_status)
      ? html`<button type="button" class="btn small" data-release>Release to the customer</button>`
      : html`<p class="adm-hint">The customer sees finished files only after the design is completed and released.</p>`}`;

export function bindWorkFiles(body, id) {
  const send = (button, path, options, done) => busy(button, async () => {
    await api(`/admin/orders/${id}/${path}`, options);
    toast(done);
    reload();
  });
  for (const [selector, path, purpose, done] of [['[data-preview-file]', 'preview', 'preview', 'Preview sent to the customer.'],
    ['[data-deliver]', 'delivery', 'delivery', 'File added to the order.']]) {
    body.querySelector(selector)?.addEventListener('change', (event) => busy(null, async () => {
      let file = event.target.files[0];
      if (!file) return;
      if (purpose === 'preview' && file.type.startsWith('image/')) file = await watermark(file);
      toast('Uploading…');
      const key = await uploadFile(file, purpose);
      await api(`/admin/orders/${id}/${path}`, { method: 'POST', body: { key } });
      toast(done);
      reload();
    }));
  }
  body.querySelector('[data-release]')?.addEventListener('click', (event) => {
    if (!confirm(t('Release the finished files to the customer?'))) return;
    send(event.target, 'release', { method: 'POST', body: {} }, 'Files released.');
  });
  body.querySelectorAll('[data-remove-file]').forEach((button) => button.addEventListener('click', () => {
    if (!confirm(t('Remove this file from the order?'))) return;
    send(button, `files/${button.dataset.removeFile}`, { method: 'DELETE' }, 'File removed.');
  }));
}
