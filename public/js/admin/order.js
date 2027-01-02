// One order, with everything about it and the actions it can take next.
import { html, state, api, busy, toast, aed, when } from '../core.js';
import { showDate, dateAhead, DELIVERY, MAX_CHARACTERS } from '../pricing.js';
import { APPROVAL, PRODUCTION, ACTIVE } from '../stages.js';
import { swatchRow } from '../colour-picker.js';
import { t } from '../i18n.js';
import { may } from './shell.js';
import { workFiles, bindWorkFiles } from './work.js';

const METHODS = { ziina: 'Ziina', manual: 'Recorded by staff', earlier: 'Before this ledger', refund: 'Refund' };
const reload = () => dispatchEvent(new Event('bb:route'));
const facts = (rows) => html`<dl class="facts">${rows.filter(Boolean).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const panel = (title, content) => html`<section class="adm-panel"><h2>${title}</h2>${content}</section>`;
const day = (iso) => html`<span dir="ltr">${showDate(iso)}</span>`;
const adjustmentRow = (line = { label: '', amount: '' }) => html`<div class="adm-adjust">
  <input data-label maxlength="60" value="${line.label}" placeholder="Surcharge or discount" aria-label="Name of the adjustment">
  <input data-amount type="number" step="1" value="${line.amount}" placeholder="AED" aria-label="Amount in dirhams, negative for a discount">
  <button type="button" class="adm-icon" data-remove aria-label="Remove">✕</button></div>`;

export async function orderPage(body, id) {
  const { order: o, customer, staff, transactions, events, sameDay, downloads } = await api(`/admin/orders/${id}`);
  const money = may('money.view');
  const manage = may('orders.manage');
  const d = o.details;
  const pay = o.payment;
  const cancelled = o.production_status === 'cancelled';
  const who = (s) => s.name || s.email || s.phone;
  // The approval moves that make sense from where the order is.
  const moves = cancelled ? [] : [
    ['approve', 'Approve', ['pending', 'revision', 'on_hold']],
    ['revision', 'Request changes', ['pending', 'on_hold']],
    ['hold', 'Put on hold', ['pending', 'revision', 'approved'], true],
    ['decline', 'Decline', ['pending', 'revision', 'on_hold'], true],
    ['reopen', 'Reopen', ['declined']],
  ].filter(([, , from, unpaidOnly]) => from.includes(o.approval_status) && !(unpaidOnly && (pay.paid || o.released)));
  const stages = o.approval_status !== 'approved' ? ['cancelled']
    : o.confirmed ? [...ACTIVE, 'on_hold', 'cancelled'] : ['on_hold', 'cancelled'];
  const canStage = manage && !cancelled && o.production_status !== 'completed' && o.approval_status !== 'declined';
  const canQuote = money && manage && o.kind !== 'product' && !pay.paid && !cancelled && o.approval_status !== 'declined';
  const history = events.filter((e) => e.type === 'note');
  const messages = events.filter((e) => ['message', 'reply'].includes(e.type) || (!e.internal && e.data.message));
  const entry = (e) => html`<li><div><span><b>${e.summary}</b>
    ${e.data.message && html`<small>${e.data.message}</small>`}
    ${e.data.before && html`<small>${`AED ${e.data.before.total} → AED ${e.data.total}`}</small>`}</span>
    <em><span translate="no">${e.name || e.email || e.phone || ''}</span><br>${when(e.created_at)}</em></div></li>`;

  body.innerHTML = String(html`
    <div class="adm-order">
      <div class="adm-order-main">
        ${panel('Customer', facts([
          ['Name', html`<span translate="no">${o.name}</span>`],
          ['Mobile', html`<a href="https://wa.me/${o.phone.slice(1)}" target="_blank" rel="noopener" dir="ltr">${o.phone}</a>`],
          ['Account', html`<a href="/admin/users?q=${encodeURIComponent(customer.email || customer.phone)}" translate="no">${customer.email || customer.phone}</a>`],
          ['Customer since', when(customer.created_at)],
          ['Orders', customer.orders],
        ]))}
        ${panel(o.kind === 'product' ? 'Ready-made design' : 'Request', html`
          ${facts([
            ['Package or product', d.title],
            d.occasion && ['Occasion', d.occasion],
            d.characters && ['Characters', d.characters],
            d.neededBy && ['Delivery', pay.express ? 'Express' : 'Standard'],
            d.requestedDate && ['Requested date', day(d.requestedDate)],
            d.neededBy && ['Agreed date', day(d.neededBy)],
            d.neededBy && ['Days from today', Math.round((Date.parse(d.neededBy) - Date.parse(dateAhead(0))) / 864e5)],
            d.neededBy && ['Other orders that day', sameDay],
          ])}
          ${d.colours?.length > 0 && html`<div role="group" aria-label="Preferred colours">${swatchRow(d.colours)}</div>`}
          ${d.brief && html`<p class="note">${d.brief}</p>`}`)}
        ${panel('Files', html`
          <h3>From the customer</h3>
          <div class="actions">${o.references.map((f) => html`<a class="chip" href="/api/files/${f.id}" download>${f.name}</a>`)}${!o.references.length && html`<p>No reference files.</p>`}</div>
          ${workFiles(o, { upload: may('orders.produce') && !cancelled, release: manage && !cancelled, remove: manage })}
          ${money && o.payment_status !== 'paid' && o.deliveries.length > 0 && html`<p class="terms">Locked for the customer until the order is paid in full.</p>`}
          <h3>Downloads by the customer</h3>
          ${downloads.length ? html`<ul class="adm-list">${downloads.map((x) => html`<li><div><span translate="no">${x.name}</span><em>${when(x.created_at)}</em></div></li>`)}</ul>`
          : html`<p>Not downloaded yet.</p>`}`)}
        ${panel('Quotation', html`
          <table class="adm-lines"><tbody>${d.lines.map((l) => html`<tr><td>${l.label}</td>${money && html`<td>${l.amount ? aed(l.amount) : t('included')}</td>`}</tr>`)}</tbody>
            ${money && html`<tfoot><tr><th>${`Total, version ${o.quote_version}`}</th><th>${aed(o.total)}</th></tr></tfoot>`}</table>
          ${o.needs_accept ? html`<p class="terms">Waiting for the customer to accept this quotation. It cannot be paid until then.</p>` : ''}
          ${money && html`<h3>Payment schedule</h3>${facts(pay.full
            ? [['100% on approval', aed(o.total)]]
            : [['50% on approval', aed(pay.deposit)], ['50% when ready', aed(o.total - pay.deposit)]])}`}
          ${canQuote && html`<details class="adm-edit"><summary>Change the quotation</summary>
            <form data-quote>
              <div class="fields">
                ${d.characters && html`<label>Characters<input name="characters" type="number" min="1" max="${MAX_CHARACTERS}" value="${d.characters}"></label>`}
                ${d.neededBy && html`<label>Delivery date<input name="neededBy" type="date" min="${dateAhead(DELIVERY.min)}" max="${dateAhead(DELIVERY.max)}" value="${d.neededBy}"></label>`}
              </div>
              <div data-adjustments>${d.lines.filter((l) => l.adjustment).map((l) => adjustmentRow(l))}</div>
              <button type="button" class="btn small light" data-add>Add surcharge or discount</button>
              <p>The customer is told about the change and must accept it before paying.</p>
              <button class="btn small">Save quotation</button>
            </form></details>`}`)}
        ${money && panel('Transactions', transactions.length
          ? html`<ul class="adm-list">${transactions.map((x) => html`<li><div><span><b>${METHODS[x.method]}</b><small dir="ltr">${x.reference || x.note || ''}</small></span><em><span dir="ltr">${x.amount < 0 && '− '}${aed(Math.abs(x.amount))}</span><br>${when(x.created_at)}</em></div></li>`)}</ul>`
          : html`<p class="adm-empty">No money received yet.</p>`)}
        ${may('money.record') && pay.paid - o.refunded > 0 && panel('Refund', html`
          ${facts([['Received', aed(pay.paid)], ['Refunded', aed(o.refunded)], ['Balance', aed(pay.remaining)]])}
          <p class="terms">${pay.express ? 'Express payments are not automatically non-refundable. Decide under your cancellation policy.'
            : 'The 50% upfront payment is non-refundable, subject to mandatory consumer rights.'}</p>
          ${state.site.refundPolicy && html`<p class="pay-policy">${state.site.refundPolicy}</p>`}
          <details class="adm-edit"><summary>Record a refund</summary>
            <form data-refund>
              <div class="fields">
                <label>Amount in AED<input name="amount" type="number" min="1" max="${pay.paid - o.refunded}" step="1" required></label>
                <label class="wide">Reason (your team only)<input name="reason" maxlength="500" required></label>
              </div>
              <p>Send the money back in Ziina first. This only records it; it does not move money.</p>
              <button class="btn small light">Record refund</button>
            </form></details>`)}
        ${panel('Internal notes', html`
          ${history.length ? html`<ul class="adm-list">${history.map(entry)}</ul>` : html`<p class="adm-empty">No notes. Only your team can see these.</p>`}
          ${manage && html`<form data-note class="adm-compose"><textarea name="text" rows="2" maxlength="1000" required aria-label="Internal note" placeholder="Note for your team"></textarea><button class="btn small light">Add note</button></form>`}`)}
        ${panel('Messages', html`
          ${messages.length ? html`<ul class="adm-list">${messages.map(entry)}</ul>` : html`<p class="adm-empty">No messages yet.</p>`}
          ${manage && html`<form data-message class="adm-compose"><textarea name="text" rows="2" maxlength="1000" required aria-label="Message to the customer" placeholder="Message to the customer"></textarea><button class="btn small light">Send message</button></form>`}`)}
        ${panel('Activity', events.length ? html`<ul class="adm-list">${events.map(entry)}</ul>` : html`<p class="adm-empty">This order was placed before history was kept.</p>`)}
      </div>

      <aside class="adm-order-side">
        <section class="adm-panel">
          <h2>Summary</h2>
          ${money && facts([['Total', aed(o.total)], ['Paid', aed(pay.paid)], ['Balance', aed(pay.remaining)]])}
          <dl class="adm-states">
            <div><dt>Approval</dt><dd>${APPROVAL[o.approval_status]}</dd></div>
            ${money && html`<div><dt>Payment</dt><dd>${o.paymentState}</dd></div>`}
            <div><dt>Production</dt><dd>${PRODUCTION[o.production_status]}</dd></div>
            <div><dt>Confirmed</dt><dd>${o.confirmed ? 'Yes' : 'No'}</dd></div>
          </dl>
          ${manage && moves.length > 0 && html`<div class="adm-act">
            <label>Message or reason<textarea data-reason rows="2" maxlength="1000"></textarea></label>
            <div class="actions">${moves.map(([key, label], i) => html`<button type="button" class="btn small ${i ? 'light' : ''}" data-move="${key}">${label}</button>`)}</div>
          </div>`}
          ${canStage && html`<form class="adm-act" data-production>
            <label>Production stage<select name="stage" required><option value="">Choose a stage</option>
              ${stages.filter((s) => s !== o.production_status).map((s) => html`<option value="${s}">${PRODUCTION[s]}</option>`)}</select></label>
            <label>Note to the customer (needed to cancel)<input name="message" maxlength="1000"></label>
            <button class="btn small light">Update production</button>
            ${o.approval_status === 'approved' && !o.confirmed && html`<p class="terms">Production starts once the upfront payment has been received.</p>`}
          </form>`}
          ${manage && html`<div class="adm-act"><label>Studio deadline<input type="date" data-deadline value="${o.due_date}"></label></div>`}
          ${manage && html`<div class="adm-act"><label>Assigned to<select data-assign><option value="">Unassigned</option>
            ${staff.map((s) => html`<option value="${s.id}" ${s.id === o.assigned_to ? 'selected' : ''}>${who(s)}</option>`)}</select></label></div>`}
          ${may('money.record') && o.payment_status !== 'paid' && o.approval_status === 'approved' && !cancelled && !o.needs_accept && html`
            <div class="adm-act"><button type="button" class="btn small light" data-paid>${`Mark ${aed(pay.due || pay.remaining)} as received`}</button></div>`}
        </section>
      </aside>
    </div>`);

  const send = (button, path, data, done) => busy(button, async () => {
    await api(`/admin/orders/${id}/${path}`, { method: 'POST', body: data });
    if (done) toast(done);
    reload();
  });
  body.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
    const action = b.dataset.move;
    const message = body.querySelector('[data-reason]').value.trim();
    if (!message && ['revision', 'decline'].includes(action)) {
      body.querySelector('[data-reason]').focus();
      return toast(action === 'decline' ? 'Give the reason for declining.' : 'Write what the customer needs to send or change.');
    }
    if (action === 'decline' && !confirm(t('Decline this request? The customer is told at once.'))) return;
    send(b, 'approval', { action, message }, 'Order updated. The customer was notified.');
  }));
  body.querySelector('[data-production]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    if (data.stage === 'cancelled' && !confirm(t('Cancel this order? Any refund is decided separately.'))) return;
    send(event.target.querySelector('button'), 'production', data, 'Production updated.');
  });
  body.querySelector('[data-assign]')?.addEventListener('change', (event) => send(event.target, 'assign', { userId: Number(event.target.value) || null }, 'Orders assigned.'));
  for (const [selector, path, done] of [['[data-note]', 'note', 'Note added.'], ['[data-message]', 'message', 'Message sent.']]) {
    body.querySelector(`form${selector}`)?.addEventListener('submit', (event) => {
      event.preventDefault();
      send(event.target.querySelector('button'), path, Object.fromEntries(new FormData(event.target)), done);
    });
  }
  body.querySelector('[data-refund]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!confirm(t('Record this refund? Only do this after the money has been sent back.'))) return;
    send(event.target.querySelector('button'), 'refund', Object.fromEntries(new FormData(event.target)), 'Refund recorded.');
  });
  const quote = body.querySelector('[data-quote]');
  quote?.addEventListener('click', (event) => {
    if (event.target.closest('[data-add]')) quote.querySelector('[data-adjustments]').insertAdjacentHTML('beforeend', String(adjustmentRow()));
    event.target.closest('[data-remove]')?.parentElement.remove();
  });
  quote?.addEventListener('submit', (event) => {
    event.preventDefault();
    const adjustments = [...quote.querySelectorAll('.adm-adjust')]
      .map((row) => ({ label: row.querySelector('[data-label]').value.trim(), amount: Number(row.querySelector('[data-amount]').value) }))
      .filter((row) => row.label || row.amount);
    send(quote.querySelector('button.btn:not(.light)'), 'quotation', { ...Object.fromEntries(new FormData(quote)), adjustments }, 'Quotation saved.');
  });
  body.querySelector('[data-deadline]')?.addEventListener('change', (event) => send(event.target, 'deadline', { date: event.target.value }, 'Deadline saved.'));
  bindWorkFiles(body, id);
  body.querySelector('[data-paid]')?.addEventListener('click', (event) => {
    if (!confirm(t('Record this money as received? Do this only if it was paid to you outside Ziina.'))) return;
    send(event.target, 'paid');
  });
}
