// Which kind a notice is, and the studio's reminders about deliveries.
import { can } from './permissions.js';
import { dateAhead, showDate } from '../public/js/pricing.js';

export const CATEGORIES = ['orders', 'payments', 'production', 'messages', 'reminders', 'announcements'];
/** What a person may switch off. Customers always hear about their own orders. */
export const mutable = (user) => (user.role === 'admin' ? CATEGORIES.filter((c) => c !== 'announcements') : ['announcements']);

export function categoryOf(title) {
  if (/delivery (due|overdue)/i.test(title)) return 'reminders';
  if (/message|replied/i.test(title)) return 'messages';
  if (/paid|payment|refund|balance|quotation|part paid|confirmed/i.test(title)) return 'payments';
  if (/preview|production|design|assigned|file|completed|delivery|changes requested/i.test(title)) return 'production';
  return 'orders';
}

/** Once a day, on the first visit: tell the team what is due soon and what is late. */
export async function remind(db, orders) {
  const today = dateAhead(0);
  const { reminderDays } = await db.settings();
  if (!reminderDays) return;
  const claimed = await db.run('INSERT OR IGNORE INTO rate (key, window_start, count) VALUES (?, ?, 1)', `remind:${today}`, Date.now());
  if (!claimed) return;
  const open = await db.all(`SELECT id, details, assigned_to FROM orders WHERE status IN ('pending', 'approved', 'completed')
    AND production_status NOT IN ('delivered', 'completed', 'cancelled') AND approval_status != 'declined'`);
  const team = (await db.all("SELECT id, role, staff_role FROM users WHERE role = 'admin' AND blocked = 0"))
    .filter((u) => can(u, 'orders.manage'));
  const soon = dateAhead(reminderDays);
  for (const order of open) {
    const { neededBy } = JSON.parse(order.details);
    if (!neededBy || neededBy > soon) continue;
    const number = `BB-${1000 + order.id}`;
    const title = neededBy < today ? `${number}: delivery overdue` : `${number}: delivery due soon`;
    for (const id of new Set([...team.map((u) => u.id), order.assigned_to].filter(Boolean))) {
      await orders.notify(id, title, `Delivery date ${showDate(neededBy)}.`, `/admin/orders/${order.id}`);
    }
  }
}
