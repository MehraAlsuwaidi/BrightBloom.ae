// What each member of staff may do. Every admin route asks here; the screens only follow suit.
export const STAFF_ROLES = {
  owner: 'Super Admin',
  orders: 'Order Manager',
  finance: 'Finance',
  support: 'Customer Support',
};

const ALL = ['orders.view', 'orders.manage', 'money.view', 'money.record', 'content', 'settings', 'accounts', 'notify'];
const GRANTS = {
  owner: ALL,
  orders: ['orders.view', 'orders.manage', 'money.view'],
  finance: ['orders.view', 'money.view', 'money.record'],
  support: ['orders.view'],
};

/** Admins from before roles existed have none saved, and keep full access. */
export const staffRole = (user) => (user?.role === 'admin' ? user.staff_role || 'owner' : '');
export const permissions = (user) => GRANTS[staffRole(user)] || [];
export const can = (user, permission) => permissions(user).includes(permission);
