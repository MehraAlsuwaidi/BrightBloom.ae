// An order has three separate states: approval, production and payment. This is shared by the server
// and the screens, so both name and judge them the same way.
export const APPROVAL = {
  pending: 'Pending approval', revision: 'Revision required', on_hold: 'On hold', approved: 'Approved', declined: 'Declined',
};
export const PRODUCTION = {
  not_started: 'Not started', queued: 'Queued', in_production: 'In production', preview_ready: 'Preview ready',
  revising: 'Revision in progress', design_completed: 'Design completed', ready: 'Ready for delivery',
  delivered: 'Delivered', completed: 'Completed', on_hold: 'On hold', cancelled: 'Cancelled',
};
/** Stages in which the studio is working, or has finished. Only a confirmed order may enter them. */
export const ACTIVE = ['queued', 'in_production', 'preview_ready', 'revising', 'design_completed', 'ready', 'delivered', 'completed'];
export const FINISHED = ['design_completed', 'ready', 'delivered', 'completed'];

/** The one-word state the customer and the older screens go by, worked out from the other two. */
export function summaryStatus(approval, production) {
  if (production === 'cancelled') return 'cancelled';
  if (approval === 'declined') return 'declined';
  if (approval === 'on_hold' || production === 'on_hold') return 'on_hold';
  if (approval !== 'approved') return 'pending';
  return FINISHED.includes(production) ? 'completed' : 'approved';
}

export function paymentState(order, payment) {
  if (order.refunded) return order.refunded >= payment.paid ? 'Refunded' : 'Partially refunded';
  if (order.payment_failed && payment.due) return 'Payment failed';
  if (order.payment_status === 'paid') return 'Fully paid';
  if (order.approval_status !== 'approved' || order.production_status === 'cancelled') return payment.paid ? 'Partially paid' : 'Not yet payable';
  if (!payment.paid) return payment.full ? 'Awaiting full payment' : 'Awaiting deposit';
  return order.status === 'completed' ? 'Awaiting final payment' : 'Partially paid';
}

/** Approved, and the money asked for up front has arrived. */
export const isConfirmed = (order, payment) =>
  order.approval_status === 'approved' && order.production_status !== 'cancelled' && payment.paid >= payment.deposit;

export const paidInFull = (order) => order.payment_status === 'paid' && (order.refunded || 0) < order.total;
/** May the customer download? Paid in full, and for made-to-order work also finished and released. */
export const downloadable = (order) => paidInFull(order)
  && (order.kind === 'product' || Boolean(order.released_at && FINISHED.includes(order.production_status)));
