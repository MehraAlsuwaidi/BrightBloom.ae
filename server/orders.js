import { normalisePhone } from './auth.js';
import { HttpError } from './http.js';
import { quote, deliveryProblem, PLANS, INCLUDED_CHARACTERS } from '../public/js/pricing.js';

export const STATUSES = {
  pending: 'Pending approval',
  approved: 'Approved',
  on_hold: 'On hold',
  completed: 'Completed',
};

export const OCCASIONS = [
  'Birth Announcement', 'Birthday', 'Wedding', 'Engagement', 'Graduation', 'Other',
];

const now = () => new Date().toISOString();
export const orderNumber = (id) => `BB-${1000 + id}`;
const text = (value, max) => String(value ?? '').trim().slice(0, max);

export function createOrders(db, ziina, uploads) {
  async function notify(userId, title, body, link = '/orders') {
    await db.insert('notifications', { user_id: userId, title, body, link, created_at: now() });
  }

  async function notifyAdmins(title, body) {
    for (const admin of await db.all("SELECT id FROM users WHERE role = 'admin' AND blocked = 0")) {
      await notify(admin.id, title, body, '/admin/orders');
    }
  }

  async function view(order) {
    const files = await db.all('SELECT id, kind, name FROM order_files WHERE order_id = ?', order.id);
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

  async function createCustom(user, body) {
    const { prices } = await db.settings();
    const video = body.plan !== 'custom' || !(body.video === false || body.video === 'false');
    // A package comes as it is. Only your own package takes a choice of logo and digital card.
    const own = body.plan === 'custom';
    const selection = {
      plan: body.plan,
      video,
      characters: video ? Number(body.characters) : undefined,
      logo: !own ? (body.plan === 'package3' ? 'custom' : 'normal')
        : body.logo === 'custom' ? 'custom' : body.logo === 'none' || !video ? 'none' : 'normal',
      image: !own ? body.plan !== 'package1' : body.image === true || body.image === 'true',
      neededBy: String(body.neededBy || ''),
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
    if (!brief) throw new HttpError(400, 'Tell us what your design should say and show.');
    const colours = [...new Set((Array.isArray(body.colours) ? body.colours : []).map((c) => String(c).toUpperCase()))];
    if (colours.length > 12 || colours.some((c) => !/^#[0-9A-F]{6}$/.test(c))) throw new HttpError(400, 'Choose up to 12 colours as HEX codes.');
    const late = deliveryProblem(selection.neededBy);
    if (late) throw new HttpError(400, late);

    const references = await uploads.claim(user, body.references, 'reference', 6);

    const id = await db.insert('orders', {
      user_id: user.id, kind: 'custom', name, phone,
      details: JSON.stringify({
        title: PLANS[selection.plan], ...selection, includedCharacters: INCLUDED_CHARACTERS,
        occasion: body.occasion, brief, colours, lines: price.lines,
      }),
      total: price.total, status: 'pending', created_at: now(), updated_at: now(),
    });
    for (const file of references) {
      await db.insert('order_files', { order_id: id, kind: 'reference', file: file.key, name: file.name });
    }
    if (!user.name) await db.update('users', user.id, { name });
    await notify(user.id, `Request ${orderNumber(id)} sent`,
      `We received your ${PLANS[selection.plan]} request for AED ${price.total}. It is waiting for approval.`);
    await notifyAdmins(`New request ${orderNumber(id)}`, `${name} (${phone}), AED ${price.total}.`);
    return id;
  }

  async function createPurchase(user, body) {
    const product = await db.get('SELECT * FROM products WHERE id = ? AND active = 1', Number(body.productId));
    if (!product) throw new HttpError(404, 'That design is no longer available.');
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Enter your name.');
    const phone = normalisePhone(body.phone);
    const id = await db.insert('orders', {
      user_id: user.id, kind: 'product', product_id: product.id, name, phone,
      details: JSON.stringify({
        title: product.title, media: product.media, brief: text(body.brief, 500),
        lines: [{ label: product.title, amount: product.price }],
      }),
      total: product.price, status: 'approved', created_at: now(), updated_at: now(),
    });
    if (!user.name) await db.update('users', user.id, { name });
    await notify(user.id, `Order ${orderNumber(id)} created`, `Pay AED ${product.price} to get “${product.title}”.`);
    await notifyAdmins(`Ready-made order ${orderNumber(id)}`, `${name} (${phone}) chose “${product.title}”.`);
    return id;
  }

  async function setStatus(order, status, note) {
    if (!Object.hasOwn(STATUSES, status)) throw new HttpError(400, 'Unknown status.');
    const adminNote = note === undefined ? order.admin_note : text(note, 1000);
    await db.update('orders', order.id, { status, admin_note: adminNote, updated_at: now() });
    if (status === order.status && adminNote === order.admin_note) return;
    const number = orderNumber(order.id);
    const messages = {
      pending: 'Your request is back in review.',
      approved: order.payment_status === 'paid' ? 'Your request is approved.' : `Your request is approved. You can now pay AED ${order.total}.`,
      on_hold: 'Your request is on hold.',
      completed: order.payment_status === 'paid' ? 'Your design is ready.' : `Your design is ready. Pay AED ${order.total} to download it.`,
    };
    await notify(order.user_id, `${number}: ${STATUSES[status]}`, [messages[status], adminNote].filter(Boolean).join(' '));
  }

  async function markPaid(orderId) {
    // Only one caller can win this, even if the webhook and the buyer's return arrive together.
    const won = await db.run("UPDATE orders SET payment_status = 'paid' WHERE id = ? AND payment_status != 'paid'", orderId);
    if (!won) return;
    const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
    let status = order.status;
    // A ready-made design with a file attached is delivered as soon as it is paid.
    if (order.kind === 'product') {
      const product = await db.get('SELECT * FROM products WHERE id = ?', order.product_id);
      if (product?.delivery_file) {
        await db.insert('order_files', { order_id: order.id, kind: 'delivery', file: product.delivery_file, name: product.delivery_name });
        status = 'completed';
      }
    }
    await db.update('orders', order.id, { status, updated_at: now() });
    const number = orderNumber(order.id);
    await notify(order.user_id, `Payment received for ${number}`,
      status === 'completed' ? 'Your download is ready in My orders.' : `We received AED ${order.total}. Thank you.`);
    await notifyAdmins(`${number} is paid`, `AED ${order.total} from ${order.name}.`);
  }

  /** Ask Ziina about every payment attempt on an order and record a completed one. */
  async function syncPayment(orderId) {
    for (const payment of await db.all('SELECT * FROM payments WHERE order_id = ?', orderId)) {
      const intent = await ziina.get(payment.intent_id);
      if (intent?.status === 'completed' && intent.amount === payment.amount && intent.currency_code === 'AED') {
        await markPaid(orderId);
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
    await db.insert('payments', {
      intent_id: intent.id, order_id: order.id, amount: intent.amount,
      redirect_url: intent.redirect_url, created_at: now(),
    });
    return intent.redirect_url;
  }

  /** Catches payments where the buyer never came back and no webhook arrived. */
  async function syncRecent(userId = null) {
    if (ziina.mode !== 'live') return;
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const open = await db.all(`SELECT DISTINCT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.payment_status != 'paid' AND p.created_at > ? AND (? IS NULL OR o.user_id = ?)
      ORDER BY p.order_id DESC LIMIT 5`, since, userId, userId);
    await Promise.all(open.map(({ order_id: id }) => syncPayment(id).catch((e) => console.error(e.message))));
  }

  return { syncRecent, view, notify, createCustom, createPurchase, setStatus, markPaid, syncPayment, startPayment };
}
