// Every move an order can make, and the rules for making it.
import { HttpError } from './http.js';
import { APPROVAL, PRODUCTION, ACTIVE, FINISHED, summaryStatus } from '../public/js/stages.js';
import { DELIVERY, dateAhead, deliveryProblem, isExpress, paymentTerms, showDate, INCLUDED_CHARACTERS, MAX_CHARACTERS } from '../public/js/pricing.js';

const now = () => new Date().toISOString();
const number = (id) => `BB-${1000 + id}`;
const clean = (value, max = 1000) => String(value ?? '').trim().slice(0, max);
const EXPRESS = 'Express delivery';
const EXTRA = /^Extra characters? × (\d+)$/;

export function createWorkflow(db, orders) {
  const get = async (id) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', Number(id) || 0);
    if (!order) throw new HttpError(404, 'Order not found.');
    return order;
  };
  const save = (order, changes) => db.update('orders', order.id, {
    ...changes,
    status: summaryStatus(changes.approval_status ?? order.approval_status, changes.production_status ?? order.production_status),
    updated_at: now(),
  });
  const tell = (order, title, body) => orders.notify(order.user_id, `${number(order.id)}: ${title}`, body);

  /** Confirmation depends on money actually received, never on approval alone. */
  const confirmed = (order) => order.payment.paid >= order.payment.deposit;

  // ---------- Approval ----------
  async function approval(id, actor, { action, message }) {
    const order = await get(id);
    await orders.syncPayment(order.id);
    const view = await orders.view(await get(id));
    const text = clean(message);
    const from = (...states) => {
      if (!states.includes(view.approval_status) || view.production_status === 'cancelled') {
        throw new HttpError(409, `An order that is ${(view.production_status === 'cancelled' ? 'cancelled' : APPROVAL[view.approval_status].toLowerCase())} cannot be changed that way.`);
      }
    };
    const need = (what) => { if (!text) throw new HttpError(400, what); };
    const unpaid = () => { if (view.payment.paid) throw new HttpError(409, 'Money has been received for this order. Cancel it or put production on hold instead.'); };

    if (action === 'approve') {
      from('pending', 'revision', 'on_hold');
      await save(view, { approval_status: 'approved', admin_note: text });
      const after = await orders.view(await get(id));
      await tell(view, APPROVAL.approved, [
        view.needs_accept ? 'Your request is approved with an updated quotation. Accept it in My orders before paying.'
          : `Your request is approved. ${paymentTerms(after.total, after.payment.express)} AED ${after.payment.due} is due now.`, text].filter(Boolean).join(' '));
    } else if (action === 'revision') {
      from('pending', 'on_hold');
      need('Write what the customer needs to send or change.');
      await save(view, { approval_status: 'revision', admin_note: text });
      await tell(view, APPROVAL.revision, text);
    } else if (action === 'hold') {
      from('pending', 'revision', 'approved');
      unpaid();
      await save(view, { approval_status: 'on_hold', admin_note: text });
      await tell(view, APPROVAL.on_hold, ['Your request is on hold.', text].filter(Boolean).join(' '));
    } else if (action === 'decline') {
      from('pending', 'revision', 'on_hold');
      unpaid();
      need('Give the reason for declining.');
      await save(view, { approval_status: 'declined', admin_note: text });
      await tell(view, APPROVAL.declined, text);
    } else if (action === 'reopen') {
      from('declined');
      await save(view, { approval_status: 'pending', admin_note: '' });
      await tell(view, APPROVAL.pending, 'Your request is back in review.');
    } else throw new HttpError(400, 'Unknown action.');

    await orders.event(id, actor, action, { approve: 'Approved the request', revision: 'Asked the customer for changes', hold: 'Put on hold', decline: 'Declined the request', reopen: 'Reopened for review' }[action], {
      message: text, ...(action === 'approve' && { total: view.total, lines: view.details.lines, neededBy: view.details.neededBy }),
    });
  }

  // ---------- Quotation ----------
  /** Change characters, the delivery date or add surcharges and discounts, before any money arrives. */
  async function quotation(id, actor, { characters, neededBy, adjustments }) {
    await orders.syncPayment(Number(id));
    const order = await orders.view(await get(id));
    if (order.kind === 'product') throw new HttpError(409, 'A ready-made design has one price.');
    if (order.payment.paid) throw new HttpError(409, 'The quotation is locked once money has been received.');
    if (['declined'].includes(order.approval_status) || order.production_status === 'cancelled') throw new HttpError(409, 'This order is closed.');
    const details = order.details;
    const { prices } = await db.settings();
    const old = details.lines;
    const extraLine = old.find((l) => EXTRA.test(l.label));
    const expressLine = old.find((l) => l.label === EXPRESS);
    // The rates the customer was quoted stay, even if the price list has since changed.
    const rates = {
      extraCharacter: extraLine ? extraLine.amount / Number(extraLine.label.match(EXTRA)[1]) : details.rates?.extraCharacter ?? prices.extraCharacter,
      express: expressLine?.amount ?? details.rates?.express ?? prices.express,
    };

    let lines = old.filter((l) => !EXTRA.test(l.label) && l.label !== EXPRESS && !l.adjustment);
    let count = details.characters;
    if (count) {
      count = Number(characters ?? count);
      if (!Number.isInteger(count) || count < 1 || count > MAX_CHARACTERS) throw new HttpError(400, `Characters must be from 1 to ${MAX_CHARACTERS}.`);
      const extra = count - (details.includedCharacters ?? INCLUDED_CHARACTERS);
      if (extra > 0) lines.push({ label: `Extra character${extra > 1 ? 's' : ''} × ${extra}`, amount: extra * rates.extraCharacter });
    }

    const date = clean(neededBy, 10) || details.neededBy;
    let express = Boolean(expressLine);
    // The kind of delivery is settled when a date is agreed, and does not drift as the days pass.
    if (date !== details.neededBy) {
      if (deliveryProblem(date)) throw new HttpError(400, `Choose a date from ${showDate(dateAhead(DELIVERY.min))} to ${showDate(dateAhead(DELIVERY.max))}.`);
      express = isExpress(date);
    }
    if (express) lines.push({ label: EXPRESS, amount: rates.express });

    const extras = adjustments === undefined ? old.filter((l) => l.adjustment) : adjustments;
    if (!Array.isArray(extras) || extras.length > 10) throw new HttpError(400, 'Add up to ten adjustments.');
    for (const item of extras) {
      const label = clean(item.label, 60);
      const amount = Number(item.amount);
      if (!label || !Number.isInteger(amount) || !amount || Math.abs(amount) > 100_000) {
        throw new HttpError(400, 'Each adjustment needs a name and a whole number of dirhams.');
      }
      lines.push({ label, amount, adjustment: true });
    }

    const total = lines.reduce((sum, l) => sum + l.amount, 0);
    if (total < 2) throw new HttpError(400, 'The total must be at least AED 2.');
    const same = total === order.total && date === details.neededBy && JSON.stringify(lines) === JSON.stringify(old);
    if (same) return;

    const version = order.quote_version + 1;
    await db.update('orders', order.id, {
      total, quote_version: version, needs_accept: 1, updated_at: now(),
      details: JSON.stringify({ ...details, requestedDate: details.requestedDate ?? details.neededBy, neededBy: date, characters: count, lines, rates }),
    });
    await orders.event(order.id, actor, 'quote', `Updated the quotation to version ${version}`, {
      version, before: { total: order.total, neededBy: details.neededBy, lines: old }, total, neededBy: date, lines,
    });
    await tell(order, 'Quotation updated', `Your quotation is now AED ${total}. Open My orders to check and accept it.`);
  }

  /** The customer agrees to a changed quotation. */
  async function accept(order, actor, version) {
    if (!order.needs_accept) return;
    if (Number(version) !== order.quote_version) throw new HttpError(409, 'The quotation has changed again. Refresh the page.');
    await db.update('orders', order.id, { needs_accept: 0, updated_at: now() });
    await orders.event(order.id, actor, 'accepted', `Accepted quotation version ${order.quote_version}`, { version: order.quote_version, total: order.total }, false);
    await orders.notifyAdmins(`${number(order.id)}: quotation accepted`, `${order.name} accepted AED ${order.total}.`, order.id);
  }

  /** The customer answers a request for changes. */
  async function reply(order, actor, { text }, files) {
    if (order.approval_status !== 'revision') throw new HttpError(409, 'Nothing is waiting for your reply.');
    const message = clean(text, 2000);
    if (!message) throw new HttpError(400, 'Write your reply.');
    for (const file of await files()) {
      await db.insert('order_files', { order_id: order.id, kind: 'reference', file: file.key, name: file.name });
    }
    await save(order, { approval_status: 'pending', admin_note: '' });
    await orders.event(order.id, actor, 'reply', 'Customer replied', { message }, false);
    await orders.notifyAdmins(`${number(order.id)}: customer replied`, message.slice(0, 140), order.id);
  }

  // ---------- Production ----------
  async function production(id, actor, { stage, message }) {
    if (!Object.hasOwn(PRODUCTION, stage) || stage === 'not_started') throw new HttpError(400, 'Choose a production stage.');
    await orders.syncPayment(Number(id));
    const order = await orders.view(await get(id));
    const text = clean(message);
    if (order.production_status === stage) return;
    if (order.production_status === 'cancelled') throw new HttpError(409, 'This order is cancelled.');
    if (stage !== 'cancelled' && order.approval_status !== 'approved') throw new HttpError(409, 'Approve the request first.');
    if (ACTIVE.includes(stage)) {
      if (!confirmed(order)) throw new HttpError(409, 'Production starts once the upfront payment has been received.');
      const done = ['ready', 'delivered', 'completed'].includes(stage);
      if (done && !order.deliveries.length) throw new HttpError(409, 'Upload the finished file first.');
      if (['delivered', 'completed'].includes(stage) && !order.released) throw new HttpError(409, 'The balance must be paid first.');
    }
    if (stage === 'cancelled') {
      if (order.production_status === 'completed') throw new HttpError(409, 'A completed order cannot be cancelled.');
      if (!text) throw new HttpError(400, 'Give the reason for cancelling.');
    }
    await save(order, { production_status: stage, ...(text && { admin_note: text }) });
    await orders.event(order.id, actor, 'production', `Production: ${PRODUCTION[stage]}`, { message: text }, false);
    const balance = FINISHED.includes(stage) && order.payment.remaining > 0;
    const said = {
      in_production: 'Your design is now being made.',
      preview_ready: 'A preview of your design is ready. We will share it with you.',
      design_completed: balance ? `Your design is ready. Pay the remaining AED ${order.payment.remaining} to download it.` : 'Your design is ready.',
      completed: 'Your order is complete. Thank you.',
      on_hold: 'Your order is on hold.',
      cancelled: 'Your order is cancelled.',
    }[stage];
    if (said || text) await tell(order, PRODUCTION[stage], [said, text].filter(Boolean).join(' '));
  }

  // ---------- Notes, messages and who is on it ----------
  async function note(id, actor, text) {
    const order = await get(id);
    const value = clean(text);
    if (!value) throw new HttpError(400, 'Write the note.');
    await orders.event(order.id, actor, 'note', 'Internal note', { message: value });
  }

  async function message(id, actor, text) {
    const order = await get(id);
    const value = clean(text);
    if (!value) throw new HttpError(400, 'Write the message.');
    await db.update('orders', order.id, { admin_note: value, updated_at: now() });
    await tell(order, 'A message about your order', value);
    await orders.event(order.id, actor, 'message', 'Message to the customer', { message: value }, false);
  }

  async function assign(id, actor, userId) {
    const order = await get(id);
    const staff = userId ? await db.get("SELECT id, name, email, phone FROM users WHERE id = ? AND role = 'admin' AND blocked = 0", Number(userId)) : null;
    if (userId && !staff) throw new HttpError(400, 'Choose a member of your team.');
    if ((order.assigned_to || null) === (staff?.id || null)) return;
    await db.update('orders', order.id, { assigned_to: staff?.id ?? null, updated_at: now() });
    await orders.event(order.id, actor, 'assign', staff ? `Assigned to ${staff.name || staff.email || staff.phone}` : 'Unassigned');
  }

  return { get, approval, quotation, accept, reply, production, note, message, assign };
}
