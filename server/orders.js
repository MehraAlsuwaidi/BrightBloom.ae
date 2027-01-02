import { normalisePhone } from './auth.js';
import { HttpError } from './http.js';
import { categoryOf } from './notices.js';
import { can } from './permissions.js';
import { paymentState, isConfirmed, summaryStatus, downloadable } from '../public/js/stages.js';
import { quote, deliveryProblem, paymentPlan, termsFor, TERMS_VERSION, PLANS, INCLUDED_CHARACTERS } from '../public/js/pricing.js';

export const STATUSES = {
  pending: 'Pending approval',
  approved: 'Approved',
  on_hold: 'On hold',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const OCCASIONS = [
  'Birth Announcement', 'Birthday', 'Wedding', 'Engagement', 'Graduation', 'Other',
];

const now = () => new Date().toISOString();
export const orderNumber = (id) => `BB-${1000 + id}`;
const text = (value, max) => String(value ?? '').trim().slice(0, max);
const money = (amount) => `AED ${amount}`;
/** Express is what the customer was charged for, not how near the date is today. */
const planOf = (order, details = JSON.parse(order.details)) => {
  const plan = paymentPlan(order, details.lines.some((line) => line.label === 'Express delivery'));
  // A changed quotation has to be accepted before it can be paid.
  return order.needs_accept ? { ...plan, due: 0 } : plan;
};

export function createOrders(db, ziina, uploads) {
  async function notify(userId, title, body, link = '/orders') {
    const category = categoryOf(title);
    const user = await db.get('SELECT muted FROM users WHERE id = ?', userId);
    if (user?.muted.split(',').includes(category)) return;
    // The same notice, still unread, is not sent twice.
    if (await db.get('SELECT id FROM notifications WHERE user_id = ? AND title = ? AND body = ? AND link = ? AND read = 0',
      userId, title, body, link)) return;
    await db.insert('notifications', { user_id: userId, title, body, link, category, created_at: now() });
  }

  async function event(orderId, userId, type, summary, data = {}, internal = true) {
    await db.insert('order_events', { order_id: orderId, user_id: userId, type, summary, data: JSON.stringify(data),
      internal: internal ? 1 : 0, created_at: now() });
  }

  /** Order notices name sums of money, so they go to the staff who may see them. */
  async function notifyAdmins(title, body, orderId) {
    for (const admin of await db.all("SELECT id, role, staff_role FROM users WHERE role = 'admin' AND blocked = 0")) {
      if (can(admin, 'money.view')) await notify(admin.id, title, body, orderId ? `/admin/orders/${orderId}` : '/admin/orders');
    }
  }

  async function view(order) {
    const files = await db.all('SELECT id, kind, name FROM order_files WHERE order_id = ?', order.id);
    const released = downloadable(order);
    const details = JSON.parse(order.details);
    const payment = planOf(order, details);
    return {
      ...order,
      number: orderNumber(order.id),
      details,
      payment,
      paymentState: paymentState(order, payment),
      confirmed: isConfirmed(order, payment),
      references: files.filter((f) => f.kind === 'reference'),
      deliveries: files.filter((f) => f.kind === 'delivery'),
      previews: files.filter((f) => f.kind === 'preview'),
      released,
    };
  }

  async function createCustom(user, body) {
    const { prices, packages, daysOff } = await db.settings();
    const video = body.plan !== 'custom' || !(body.video === false || body.video === 'false');
    // A package comes as it is. Only your own package takes a choice of logo and digital card.
    const own = body.plan === 'custom';
    const selection = {
      plan: body.plan,
      video,
      characters: video ? Number(body.characters) : undefined,
      logo: !own ? packages[body.plan]?.logo
        : body.logo === 'custom' ? 'custom' : body.logo === 'none' || !video ? 'none' : 'normal',
      image: !own ? Boolean(packages[body.plan]?.card) : body.image === true || body.image === 'true',
      neededBy: String(body.neededBy || ''),
    };
    let price;
    try {
      price = quote(selection, prices, packages);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(body.phone);
    if (!OCCASIONS.includes(body.occasion)) throw new HttpError(400, 'Choose the occasion.');
    const brief = text(body.brief, 2000);
    if (!brief) throw new HttpError(400, 'Tell us what your design should say and show.');
    const colours = [...new Set((Array.isArray(body.colours) ? body.colours : []).map((c) => String(c).toUpperCase()))];
    if (colours.length > 12 || colours.some((c) => !/^#[0-9A-F]{6}$/.test(c))) throw new HttpError(400, 'Choose up to 12 colours as HEX codes.');
    const late = deliveryProblem(selection.neededBy, daysOff);
    if (late) throw new HttpError(400, late);

    const references = await uploads.claim(user, body.references, 'reference', 6);

    const id = await db.insert('orders', {
      user_id: user.id, kind: 'custom', name, phone,
      details: JSON.stringify({
        title: packages[selection.plan]?.name ?? PLANS[selection.plan], ...selection,
        includedCharacters: packages[selection.plan]?.characters ?? INCLUDED_CHARACTERS,
        occasion: body.occasion, brief, colours, lines: price.lines, requestedDate: selection.neededBy,
        rates: { extraCharacter: prices.extraCharacter, express: prices.express },
      }),
      total: price.total, status: 'pending', approval_status: 'pending', production_status: 'not_started',
      created_at: now(), updated_at: now(),
    });
    await event(id, user.id, 'submitted', 'Request submitted', { total: price.total }, false);
    for (const file of references) {
      await db.insert('order_files', { order_id: id, kind: 'reference', file: file.key, name: file.name });
    }
    if (!user.name) await db.update('users', user.id, { name });
    await notify(user.id, `Request ${orderNumber(id)} sent`,
      `We received your ${packages[selection.plan]?.name ?? PLANS[selection.plan]} request for AED ${price.total}. It is waiting for approval.`);
    await notifyAdmins(`New request ${orderNumber(id)}`, `${name} (${phone}), AED ${price.total}.`, id);
    return id;
  }

  async function createPurchase(user, body) {
    const product = await db.get('SELECT * FROM products WHERE id = ? AND active = 1', Number(body.productId));
    if (!product) throw new HttpError(404, 'That design is no longer available.');
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(body.phone);
    const price = product.promo_price > 0 && product.promo_price < product.price ? product.promo_price : product.price;
    const id = await db.insert('orders', {
      user_id: user.id, kind: 'product', product_id: product.id, name, phone,
      details: JSON.stringify({
        title: product.title, media: product.media, brief: text(body.brief, 500),
        lines: [{ label: product.title, amount: price }],
      }),
      total: price, status: 'approved', approval_status: 'approved', production_status: 'not_started',
      created_at: now(), updated_at: now(),
    });
    await event(id, user.id, 'submitted', 'Ready-made design ordered', { total: price }, false);
    if (!user.name) await db.update('users', user.id, { name });
    await notify(user.id, `Order ${orderNumber(id)} created`, `Pay AED ${price} to get “${product.title}”.`);
    await notifyAdmins(`Ready-made order ${orderNumber(id)}`, `${name} (${phone}) chose “${product.title}”.`, id);
    return id;
  }

  /** Tells both sides about money that has just been counted, and releases what it pays for. */
  async function received(orderId, amount) {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
    let production = order.production_status;
    // Money received confirms the order, which may then go into production.
    if (production === 'not_started' && isConfirmed(order, planOf(order))) production = 'queued';
    // A ready-made design with a file attached is delivered as soon as it is paid.
    if (order.kind === 'product' && order.payment_status === 'paid' && production === 'queued') {
      const product = await db.get('SELECT * FROM products WHERE id = ?', order.product_id);
      if (product?.delivery_file) {
        await db.insert('order_files', { order_id: order.id, kind: 'delivery', file: product.delivery_file, name: product.delivery_name });
        production = 'completed';
      }
    }
    const status = summaryStatus(order.approval_status, production);
    await db.update('orders', order.id, { status, production_status: production, updated_at: now() });
    await event(order.id, null, 'payment', 'Payment received', { amount }, false);
    const number = orderNumber(order.id);
    const pay = planOf({ ...order, status });
    const full = order.payment_status === 'paid';
    await notify(order.user_id, `Payment received for ${number}`,
      status === 'completed' && full ? 'Your download is ready in My orders.'
        : full ? `We received ${money(amount)}. Thank you.`
          : status === 'completed' ? `We received ${money(amount)}. Pay the remaining ${money(pay.remaining)} to download your design.`
            : `We received ${money(amount)}. Your order is confirmed. The remaining ${money(pay.remaining)} is due when your design is ready.`);
    await notifyAdmins(full ? `${number} is paid` : `${number} is confirmed, part paid`, `${money(amount)} from ${order.name}.`, order.id);
  }

  /** Counts one Ziina payment towards its order. Counting it and marking it counted happen together. */
  async function credit(intentId) {
    const payment = await db.get('SELECT * FROM payments WHERE intent_id = ?', intentId);
    const amount = payment.amount / 100;
    const [, changed] = await db.batch([
      // Money that arrived is recorded even if the order had already been settled another way.
      [`INSERT OR IGNORE INTO transactions (order_id, amount, method, type, reference, created_at)
        SELECT order_id, amount / 100, 'ziina', type, intent_id, ? FROM payments WHERE intent_id = ? AND counted = 0`,
      [now(), intentId]],
      [`UPDATE orders SET paid = MIN(total, paid + ?), payment_status = CASE WHEN paid + ? >= total THEN 'paid' ELSE 'part' END
        WHERE id = ? AND payment_status != 'paid' AND EXISTS (SELECT 1 FROM payments WHERE intent_id = ? AND counted = 0)`,
      [amount, amount, payment.order_id, intentId]],
      ["UPDATE payments SET counted = 1, state = 'completed' WHERE intent_id = ?", [intentId]],
      ['UPDATE orders SET payment_failed = 0 WHERE id = ?', [payment.order_id]],
    ]);
    if (changed) await received(payment.order_id, amount);
    return Boolean(changed);
  }

  const typeOf = (pay) => (pay.full ? 'full' : pay.paid ? 'balance' : 'deposit');

  /** A payment Ziina turned down or the customer abandoned. Nothing is counted. */
  async function failed(intentId, state) {
    const payment = await db.get("SELECT * FROM payments WHERE intent_id = ? AND counted = 0 AND state = ''", intentId);
    if (!payment) return;
    await db.batch([
      ['UPDATE payments SET state = ? WHERE intent_id = ?', [state, intentId]],
      ['UPDATE orders SET payment_failed = ? WHERE id = ?', [state === 'failed' ? 1 : 0, payment.order_id]],
    ]);
    if (state === 'failed') {
      await event(payment.order_id, null, 'payment', 'A payment failed', { amount: payment.amount / 100 }, false);
      const order = await db.get('SELECT id, user_id, name FROM orders WHERE id = ?', payment.order_id);
      await notify(order.user_id, 'Payment did not go through', `Your payment for ${orderNumber(order.id)} was not completed. You can try again.`);
      await notifyAdmins(`${orderNumber(order.id)}: payment failed`, `${order.name} could not complete a payment.`, order.id);
    }
  }

  /** Records money given back. It does not send money: the refund itself is made in Ziina. */
  async function refund(orderId, { amount, reason }, staffId) {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
    const sum = Number(amount);
    const why = text(reason, 500);
    const left = planOf(order).paid - order.refunded;
    if (!Number.isInteger(sum) || sum < 1 || sum > left) throw new HttpError(400, `Enter an amount from 1 to ${left}.`);
    if (!why) throw new HttpError(400, 'Give the reason for the refund.');
    const same = 'id = ? AND refunded = ?';
    const [, won] = await db.batch([
      [`INSERT INTO transactions (order_id, amount, method, type, note, recorded_by, created_at)
        SELECT id, ?, 'refund', 'refund', ?, ?, ? FROM orders WHERE ${same}`, [-sum, why, staffId, now(), order.id, order.refunded]],
      [`UPDATE orders SET refunded = refunded + ?, updated_at = ? WHERE ${same}`, [sum, now(), order.id, order.refunded]],
    ]);
    if (!won) throw new HttpError(409, 'The order changed. Refresh the page.');
    await event(order.id, staffId, 'refund', 'Recorded a refund', { amount: sum, message: why });
    await notifyAdmins(`${orderNumber(order.id)}: refund recorded`, `AED ${sum} for ${order.name}.`, order.id);
    await notify(order.user_id, `Refund for ${orderNumber(order.id)}`, `A refund of ${money(sum)} has been recorded on your order.`);
  }

  /** Money taken outside Ziina: what is due now, or else all that is left. */
  async function markPaid(orderId, recordedBy = null) {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
    const pay = planOf(order);
    const amount = pay.due || pay.remaining;
    if (!amount) return;
    // Only one of two presses can win, as the second no longer finds the same sum paid.
    const same = "id = ? AND paid = ? AND payment_status != 'paid'";
    const [, won] = await db.batch([
      [`INSERT INTO transactions (order_id, amount, method, type, recorded_by, created_at)
        SELECT id, ?, 'manual', ?, ?, ? FROM orders WHERE ${same}`, [amount, typeOf(pay), recordedBy, now(), order.id, order.paid]],
      [`UPDATE orders SET paid = ?, payment_status = ? WHERE ${same}`,
        [pay.paid + amount, amount === pay.remaining ? 'paid' : 'part', order.id, order.paid]],
    ]);
    if (won) await received(order.id, amount);
    return won ? amount : 0;
  }

  /** Ask Ziina about every payment attempt not yet counted, and count the completed ones. */
  async function syncPayment(orderId) {
    let found = false;
    for (const payment of await db.all('SELECT * FROM payments WHERE order_id = ? AND counted = 0', orderId)) {
      const intent = await ziina.get(payment.intent_id);
      if (intent?.status === 'completed' && intent.amount === payment.amount && intent.currency_code === 'AED') {
        found = (await credit(payment.intent_id)) || found;
      } else if (intent?.status === 'failed' || intent?.status === 'canceled') {
        await failed(payment.intent_id, intent.status === 'failed' ? 'failed' : 'cancelled');
      }
    }
    return found;
  }

  async function startPayment(order, origin, userId, { accept, version } = {}) {
    if (order.payment_status === 'paid') throw new HttpError(409, 'This order is already paid.');
    if (await syncPayment(order.id)) throw new HttpError(409, 'We have just received your payment. Refresh the page.');
    if (order.needs_accept) throw new HttpError(409, 'Accept the updated quotation first.');
    const pay = planOf(order);
    if (!pay.due) {
      throw new HttpError(409, pay.paid ? 'The rest is due when your design is ready.' : 'You can pay once the request is approved.');
    }
    if (accept !== true || version !== TERMS_VERSION) throw new HttpError(400, 'Accept the payment terms to continue.');
    const intent = await ziina.create({
      amountAed: pay.due,
      message: `BrightBloom ${orderNumber(order.id)}${pay.due < order.total ? (pay.paid ? ' balance' : ' deposit') : ''}`,
      returnUrl: `${origin}/payment/return?order=${order.id}`,
    });
    await db.insert('payments', {
      intent_id: intent.id, order_id: order.id, amount: intent.amount, type: typeOf(pay),
      redirect_url: intent.redirect_url, created_at: now(),
    });
    await db.insert('payment_acks', { order_id: order.id, user_id: userId, version, terms: termsFor(order.kind, pay),
      quote_version: order.quote_version, amount: pay.due, created_at: now() });
    await db.run('UPDATE orders SET payment_failed = 0 WHERE id = ?', order.id);
    return intent.redirect_url;
  }

  /** Catches payments where the buyer never came back and no webhook arrived. */
  async function syncRecent(userId = null) {
    if (ziina.mode !== 'live') return;
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const open = await db.all(`SELECT DISTINCT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.payment_status != 'paid' AND p.counted = 0 AND p.created_at > ? AND (? IS NULL OR o.user_id = ?)
      ORDER BY p.order_id DESC LIMIT 5`, since, userId, userId);
    await Promise.all(open.map(({ order_id: id }) => syncPayment(id).catch((e) => console.error(e.message))));
  }

  return { syncRecent, view, notify, notifyAdmins, event, createCustom, createPurchase, markPaid, refund, failed, credit, syncPayment, startPayment };
}
