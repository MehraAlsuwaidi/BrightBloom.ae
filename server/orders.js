import { HttpError, normalisePhone } from './auth.js';
import { quote, PLANS, INCLUDED_CHARACTERS } from './pricing.js';

export const STATUSES = {
  pending: 'Pending approval',
  approved: 'Approved',
  on_hold: 'On hold',
  completed: 'Completed',
};

export const OCCASIONS = [
  'Wedding', 'Engagement', 'Birthday', 'Graduation', 'New baby',
  'Eid or Ramadan', 'National Day', 'Business', 'Something else',
];

const now = () => new Date().toISOString();
export const orderNumber = (id) => `BB-${1000 + id}`;
const text = (value, max) => String(value ?? '').trim().slice(0, max);

export function createOrders(db, ziina) {
  function notify(userId, title, body, link = '/orders') {
    db.insert('notifications', { user_id: userId, title, body, link, created_at: now() });
  }

  function notifyAdmins(title, body) {
    for (const admin of db.all("SELECT id FROM users WHERE role = 'admin' AND blocked = 0")) {
      notify(admin.id, title, body, '/admin/orders');
    }
  }

  function view(order) {
    const files = db.all('SELECT id, kind, name FROM order_files WHERE order_id = ?', order.id);
    const released = order.payment_status === 'paid';
    return {
      ...order,
      number: orderNumber(order.id),
      details: JSON.parse(order.details),
      references: files.filter((f) => f.kind === 'reference'),
      deliveries: files.filter((f) => f.kind === 'delivery'),
      released,
    };
  }

  function createCustom(user, body) {
    const prices = db.settings().prices;
    const selection = {
      plan: body.plan,
      characters: Number(body.characters),
      logo: body.logo === 'custom' ? 'custom' : body.logo === 'none' ? 'none' : 'normal',
      image: body.image === true || body.image === 'true',
    };
    let price;
    try {
      price = quote(selection, prices);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(body.phone);
    if (!OCCASIONS.includes(body.occasion)) throw new HttpError(400, 'Choose the occasion.');
    const brief = text(body.brief, 2000);
    if (!brief) throw new HttpError(400, 'Tell us what the video should say and show.');
    const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(body.neededBy || '') ? body.neededBy : '';

    const id = db.insert('orders', {
      user_id: user.id, kind: 'custom', name, phone,
      details: JSON.stringify({
        title: PLANS[selection.plan], ...selection, includedCharacters: INCLUDED_CHARACTERS,
        occasion: body.occasion, brief, neededBy, lines: price.lines,
      }),
      total: price.total, status: 'pending', created_at: now(), updated_at: now(),
    });
    if (!user.name) db.update('users', user.id, { name });
    notify(user.id, `Request ${orderNumber(id)} sent`,
      `We received your ${PLANS[selection.plan]} request for AED ${price.total}. It is waiting for approval.`);
    notifyAdmins(`New request ${orderNumber(id)}`, `${name} (${phone}), AED ${price.total}.`);
    return id;
  }

  function createPurchase(user, body) {
    const product = db.get('SELECT * FROM products WHERE id = ? AND active = 1', Number(body.productId));
    if (!product) throw new HttpError(404, 'That design is no longer available.');
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(body.phone);
    const id = db.insert('orders', {
      user_id: user.id, kind: 'product', product_id: product.id, name, phone,
      details: JSON.stringify({
        title: product.title, media: product.media, brief: text(body.brief, 500),
        lines: [{ label: product.title, amount: product.price }],
      }),
      total: product.price, status: 'approved', created_at: now(), updated_at: now(),
    });
    if (!user.name) db.update('users', user.id, { name });
    notify(user.id, `Order ${orderNumber(id)} created`, `Pay AED ${product.price} to get “${product.title}”.`);
    notifyAdmins(`Ready-made order ${orderNumber(id)}`, `${name} (${phone}) chose “${product.title}”.`);
    return id;
  }

  function setStatus(order, status, note) {
    if (!Object.hasOwn(STATUSES, status)) throw new HttpError(400, 'Unknown status.');
    const adminNote = note === undefined ? order.admin_note : text(note, 1000);
    db.update('orders', order.id, { status, admin_note: adminNote, updated_at: now() });
    if (status === order.status && adminNote === order.admin_note) return;
    const number = orderNumber(order.id);
    const messages = {
      pending: 'Your request is back in review.',
      approved: order.payment_status === 'paid' ? 'Your request is approved.' : `Your request is approved. You can now pay AED ${order.total}.`,
      on_hold: 'Your request is on hold.',
      completed: order.payment_status === 'paid' ? 'Your design is ready.' : `Your design is ready. Pay AED ${order.total} to download it.`,
    };
    notify(order.user_id, `${number}: ${STATUSES[status]}`, [messages[status], adminNote].filter(Boolean).join(' '));
  }

  function markPaid(orderId) {
    const order = db.get('SELECT * FROM orders WHERE id = ?', orderId);
    if (!order || order.payment_status === 'paid') return;
    let status = order.status;
    // A ready-made design with a file attached is delivered as soon as it is paid.
    if (order.kind === 'product') {
      const product = db.get('SELECT * FROM products WHERE id = ?', order.product_id);
      if (product?.delivery_file) {
        db.insert('order_files', { order_id: order.id, kind: 'delivery', file: product.delivery_file, name: product.delivery_name });
        status = 'completed';
      }
    }
    db.update('orders', order.id, { payment_status: 'paid', status, updated_at: now() });
    const number = orderNumber(order.id);
    notify(order.user_id, `Payment received for ${number}`,
      status === 'completed' ? 'Your download is ready in My orders.' : `We received AED ${order.total}. Thank you.`);
    notifyAdmins(`${number} is paid`, `AED ${order.total} from ${order.name}.`);
  }

  /** Ask Ziina about every payment attempt on an order and record a completed one. */
  async function syncPayment(orderId) {
    for (const payment of db.all('SELECT * FROM payments WHERE order_id = ?', orderId)) {
      const intent = await ziina.get(payment.intent_id);
      if (intent?.status === 'completed' && intent.amount === payment.amount && intent.currency_code === 'AED') {
        markPaid(orderId);
        return true;
      }
    }
    return false;
  }

  async function startPayment(order, origin) {
    if (order.payment_status === 'paid') throw new HttpError(409, 'This order is already paid.');
    if (!['approved', 'completed'].includes(order.status)) {
      throw new HttpError(409, 'You can pay once the request is approved.');
    }
    if (await syncPayment(order.id)) throw new HttpError(409, 'This order is already paid.');
    const intent = await ziina.create({
      amountAed: order.total,
      message: `BrightBloom ${orderNumber(order.id)}`,
      returnUrl: `${origin}/payment/return?order=${order.id}`,
    });
    db.insert('payments', {
      intent_id: intent.id, order_id: order.id, amount: intent.amount,
      redirect_url: intent.redirect_url, created_at: now(),
    });
    return intent.redirect_url;
  }

  return { view, notify, createCustom, createPurchase, setStatus, markPaid, syncPayment, startPayment };
}
