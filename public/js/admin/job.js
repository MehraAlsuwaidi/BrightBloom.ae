// A designer's sheet for one order: what to make, and where to put it. No money and no contact details.
import { html, api, busy, toast, when } from '../core.js';
import { showDate } from '../pricing.js';
import { PRODUCTION } from '../stages.js';
import { swatchRow } from '../colour-picker.js';
import { workFiles, bindWorkFiles } from './work.js';

const reload = () => dispatchEvent(new Event('bb:route'));
const STAGES = ['in_production', 'preview_ready', 'revising', 'design_completed'];

export async function jobPage(body, id) {
  const { job: o, events } = await api(`/admin/jobs/${id}`);
  const open = o.confirmed && (STAGES.includes(o.production_status) || o.production_status === 'queued');
  const facts = [['Customer', html`<span translate="no">${o.name}</span>`], ['Package or product', o.title],
    o.occasion && ['Occasion', o.occasion], o.characters && ['Characters', o.characters],
    o.neededBy && ['Delivery date', html`<span dir="ltr">${showDate(o.neededBy)}</span>`],
    o.neededBy && ['Delivery', o.express ? 'Express' : 'Standard'],
    o.due_date && ['Studio deadline', html`<span dir="ltr">${showDate(o.due_date)}</span>`],
    ['Production', PRODUCTION[o.production_status]]].filter(Boolean);

  body.innerHTML = String(html`
    <div class="adm-order">
      <div class="adm-order-main">
        <section class="adm-panel"><h2>Request</h2>
          <dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
          ${o.colours?.length > 0 && html`<div role="group" aria-label="Preferred colours">${swatchRow(o.colours)}</div>`}
          ${o.brief && html`<p class="note">${o.brief}</p>`}
          <h3>From the customer</h3>
          <div class="actions">${o.references.map((f) => html`<a class="chip" href="/api/files/${f.id}" download translate="no">${f.name}</a>`)}${!o.references.length && html`<p>No reference files.</p>`}</div>
        </section>
        <section class="adm-panel"><h2>Files</h2>${workFiles(o, { upload: true })}</section>
        <section class="adm-panel"><h2>Activity</h2>
          ${events.length ? html`<ul class="adm-list">${events.map((e) => html`<li><div><span><b>${e.summary}</b>${e.data.message && html`<small>${e.data.message}</small>`}</span><em>${when(e.created_at)}</em></div></li>`)}</ul>`
          : html`<p class="adm-empty">Nothing yet.</p>`}
        </section>
      </div>
      <aside class="adm-order-side">
        <section class="adm-panel">
          <h2>Your work</h2>
          ${open ? html`<form class="adm-act" data-stage>
            <label>Production stage<select name="stage" required><option value="">Choose a stage</option>
              ${STAGES.filter((s) => s !== o.production_status).map((s) => html`<option value="${s}">${PRODUCTION[s]}</option>`)}</select></label>
            <button class="btn small">Update production</button></form>`
          : html`<p class="adm-empty">There is nothing to change at this stage.</p>`}
          <form class="adm-compose" data-note><textarea name="text" rows="3" maxlength="1000" required aria-label="Internal note" placeholder="Note for your team"></textarea><button class="btn small light">Add note</button></form>
        </section>
      </aside>
    </div>`);

  for (const [selector, path, done] of [['[data-stage]', 'production', 'Production updated.'], ['[data-note]', 'note', 'Note added.']]) {
    body.querySelector(`form${selector}`)?.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(event.target.querySelector('button'), async () => {
        await api(`/admin/orders/${id}/${path}`, { method: 'POST', body: Object.fromEntries(new FormData(event.target)) });
        toast(done);
        reload();
      });
    });
  }
  bindWorkFiles(body, id);
}
