// The production board and the delivery calendar.
import { html, api, busy, toast, state } from '../core.js';
import { showDate, dateAhead, isDayOff } from '../pricing.js';
import { APPROVAL, PRODUCTION, FINISHED } from '../stages.js';
import { lang } from '../i18n.js';
import { may } from './shell.js';

const reload = () => dispatchEvent(new Event('bb:route'));
const COLUMNS = [
  ['Confirmed and queued', ['queued']], ['In production', ['in_production']], ['Preview ready', ['preview_ready']],
  ['Revision in progress', ['revising']], ['Design completed', ['design_completed']], ['Ready for delivery', ['ready']],
  ['Completed', ['delivered', 'completed']],
];
const DELIVERED = ['delivered', 'completed'];
const dateText = (iso) => html`<span dir="ltr">${showDate(iso)}</span>`;
const late = (job, today) => job.neededBy && job.neededBy < today && !DELIVERED.includes(job.production);
/** The one thing to notice first about a delivery. */
const mark = (job, today) => (late(job, today) ? ['late', 'Overdue']
  : DELIVERED.includes(job.production) ? ['done', 'Delivered']
    : job.approval !== 'approved' ? ['wait', 'Needs approval']
      : job.express ? ['fast', 'Express'] : ['due', 'Standard']);

const view = { who: '', mode: '', month: '' };

export async function boardPage(body, actions) {
  const { jobs, staff } = await api('/admin/schedule');
  const today = dateAhead(0);
  const everyone = may('orders.view');
  const name = (id) => staff.find((s) => s.id === id)?.name;
  const active = jobs.filter((j) => j.confirmed && !FINISHED.includes(j.production));
  const shown = jobs.filter((j) => j.confirmed && (!view.who || String(j.assigned || 'none') === view.who));

  actions.innerHTML = everyone ? String(html`<label class="adm-range">Designer<select data-who>
    <option value="">Everyone</option><option value="none" ${view.who === 'none' ? 'selected' : ''}>Unassigned</option>
    ${staff.map((s) => html`<option value="${s.id}" ${view.who === String(s.id) ? 'selected' : ''} translate="no">${s.name}</option>`)}</select></label>`) : '';
  actions.querySelector('[data-who]')?.addEventListener('change', (e) => { view.who = e.target.value; reload(); });

  const card = (job) => {
    const [tone, label] = mark(job, today);
    return html`<article class="adm-job is-${tone}">
      <header><a href="/admin/orders/${job.id}"><b>${job.number}</b></a><span class="adm-tag ${tone}">${label}</span></header>
      <p translate="no">${job.name}</p>
      <p>${job.title}</p>
      ${job.neededBy && html`<p><small>Delivery</small> ${dateText(job.neededBy)}</p>`}
      ${job.due && html`<p class="${job.due < today && !FINISHED.includes(job.production) ? 'adm-late' : ''}"><small>Studio deadline</small> ${dateText(job.due)}</p>`}
      <p><small>Designer</small> ${job.assigned ? html`<span translate="no">${name(job.assigned)}</span>` : html`<span>Unassigned</span>`}</p>
      ${may('orders.produce') && job.production !== 'completed' && html`<select data-stage="${job.id}" aria-label="${`Production stage of ${job.number}`}">
        <option value="">Move to…</option>
        ${(may('orders.manage') ? ['in_production', 'preview_ready', 'revising', 'design_completed', 'ready', 'delivered', 'completed']
          : ['in_production', 'preview_ready', 'revising', 'design_completed'])
          .filter((s) => s !== job.production).map((s) => html`<option value="${s}">${PRODUCTION[s]}</option>`)}</select>`}
    </article>`;
  };
  const load = staff.map((s) => [s.name, active.filter((j) => j.assigned === s.id).length]).filter(([, n]) => n);
  const spare = active.filter((j) => !j.assigned).length;

  body.innerHTML = String(html`
    ${everyone && html`<dl class="adm-minis">
      ${load.map(([who, n]) => html`<div><dt translate="no">${who}</dt><dd>${n}</dd></div>`)}
      <div><dt>Unassigned</dt><dd>${spare}</dd></div></dl>`}
    <div class="adm-board">${COLUMNS.map(([title, stages]) => {
      const list = shown.filter((j) => stages.includes(j.production)).sort((a, b) => (a.due || a.neededBy || '9').localeCompare(b.due || b.neededBy || '9'));
      return html`<section class="adm-column"><h2>${title} <span>${list.length}</span></h2>${list.map(card)}</section>`;
    })}</div>`);

  body.querySelectorAll('[data-stage]').forEach((select) => select.addEventListener('change', () => {
    busy(select, async () => {
      try {
        await api(`/admin/orders/${select.dataset.stage}/production`, { method: 'POST', body: { stage: select.value } });
        toast('Production updated.');
      } finally {
        reload();
      }
    });
  }));
}

// ---------- Delivery calendar ----------
const day = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const add = (date, n) => iso(new Date(day(date).getTime() + n * 86_400_000));
const format = (options) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: 'UTC', ...options });
const monthName = format({ month: 'long', year: 'numeric' });
const weekday = format({ weekday: 'short' });
const full = format({ weekday: 'long', day: 'numeric', month: 'long' });

export async function calendarPage(body, actions) {
  const { jobs, daysOff } = await api('/admin/schedule');
  const today = dateAhead(0);
  view.mode ||= matchMedia('(max-width: 767px)').matches ? 'list' : 'month';
  view.month ||= today;
  const dated = jobs.filter((j) => j.neededBy).sort((a, b) => a.neededBy.localeCompare(b.neededBy));
  const on = (date) => dated.filter((j) => j.neededBy === date);
  const entry = (job) => {
    const [tone, label] = mark(job, today);
    return html`<a class="adm-event ${tone}" href="/admin/orders/${job.id}" title="${`${job.number}, ${label}`}"><b>${job.number}</b> <span translate="no">${job.name}</span></a>`;
  };

  actions.innerHTML = String(html`<div class="adm-range">
    <label>View<select data-mode>${[['month', 'Month'], ['week', 'Week'], ['list', 'List']].map(([k, v]) => html`<option value="${k}" ${k === view.mode ? 'selected' : ''}>${v}</option>`)}</select></label>
    ${view.mode !== 'list' && html`<button type="button" class="btn small light" data-step="-1">Earlier</button>
      <button type="button" class="btn small light" data-step="0">Today</button>
      <button type="button" class="btn small light" data-step="1">Later</button>`}</div>`);
  actions.querySelector('[data-mode]').addEventListener('change', (e) => { view.mode = e.target.value; reload(); });
  actions.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.step);
    if (!n) view.month = today;
    else if (view.mode === 'week') view.month = add(view.month, n * 7);
    else {
      const date = day(`${view.month.slice(0, 7)}-01`);
      date.setUTCMonth(date.getUTCMonth() + n);
      view.month = iso(date);
    }
    reload();
  }));

  const key = html`<ul class="adm-key">${[['due', 'Standard'], ['fast', 'Express'], ['wait', 'Needs approval'], ['late', 'Overdue'], ['done', 'Delivered']]
    .map(([tone, label]) => html`<li><i class="adm-tag ${tone}"></i>${label}</li>`)}</ul>`;

  if (view.mode === 'list') {
    const open = dated.filter((j) => j.neededBy >= today || late(j, today));
    body.innerHTML = String(html`${key}${open.length ? html`<div class="adm-table"><table>
      <thead><tr><th>Delivery date</th><th>Order</th><th>Customer</th><th>Approval</th><th>Production</th><th>Mark</th></tr></thead>
      <tbody>${open.map((j) => {
        const [tone, label] = mark(j, today);
        return html`<tr><td>${dateText(j.neededBy)}${j.requestedDate && j.requestedDate !== j.neededBy && html`<br><small>Asked for</small> <small dir="ltr">${showDate(j.requestedDate)}</small>`}</td>
          <td><a href="/admin/orders/${j.id}"><b>${j.number}</b></a></td><td translate="no">${j.name}</td>
          <td>${APPROVAL[j.approval]}</td><td>${PRODUCTION[j.production]}</td><td><span class="adm-tag ${tone}">${label}</span></td></tr>`;
      })}</tbody></table></div>` : html`<p class="adm-panel adm-empty">No upcoming deliveries.</p>`}`);
    return;
  }

  const first = view.mode === 'week' ? view.month : `${view.month.slice(0, 7)}-01`;
  const start = add(first, -day(first).getUTCDay());
  const end = view.mode === 'week' ? 7 : Math.ceil((day(first).getUTCDay() + new Date(Date.UTC(day(first).getUTCFullYear(), day(first).getUTCMonth() + 1, 0)).getUTCDate()) / 7) * 7;
  const days = Array.from({ length: end }, (_, i) => add(start, i));
  body.innerHTML = String(html`
    ${key}
    <h2 class="adm-month" translate="no">${monthName.format(day(first))}</h2>
    <div class="adm-cal ${view.mode === 'week' ? 'is-week' : ''}">
      ${days.slice(0, 7).map((d) => html`<b class="adm-weekday" translate="no">${weekday.format(day(d))}</b>`)}
      ${days.map((d) => {
        const list = on(d);
        const outside = view.mode === 'month' && d.slice(0, 7) !== first.slice(0, 7);
        return html`<div class="adm-day ${outside ? 'is-outside' : ''} ${d === today ? 'is-today' : ''} ${isDayOff(d, daysOff) ? 'is-off' : ''} ${list.length ? '' : 'is-empty'}">
          <time datetime="${d}" translate="no"><span class="adm-day-full">${full.format(day(d))}</span><span class="adm-day-n">${Number(d.slice(8))}</span></time>
          ${isDayOff(d, daysOff) && html`<small>Closed</small>`}
          ${list.map(entry)}</div>`;
      })}
    </div>`);
}
