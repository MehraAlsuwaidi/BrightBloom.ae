// The account dropdown in the header. Admins get the admin pages, everyone else their own.
import { html } from './core.js';

const icon = (path) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

export const ICONS = {
  bell: icon('M6 17V11a6 6 0 0 1 12 0v6l2 2H4l2-2Zm4 4h4'),
  person: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0'),
  globe: icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18'),
  dashboard: icon('M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z'),
  orders: icon('M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2'),
  mine: icon('M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6'),
  downloads: icon('M12 4v11m-5-5 5 5 5-5M5 20h14'),
  settings: icon('M4 7h10m4 0h2M4 17h2m4 0h10M16 5v4M8 15v4'),
  works: icon('M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4'),
  products: icon('M12 3l8 4v10l-8 4-8-4V7l8-4Zm0 8 8-4M12 11 4 7m8 4v10'),
  faqs: icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.500-11.500a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1 .900-1 1.700M12 17v.01'),
  users: icon('M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Zm-6 9a6 6 0 0 1 12 0m1-16a3.500 3.500 0 0 1 0 7m2 3a6 6 0 0 1 3 6'),
  signout: icon('M10 4H5v16h5m4-4 4-4-4-4m4 4H9'),
  signin: icon('M14 4h5v16h-5M10 8l4 4-4 4m4-4H4'),
};

const CUSTOMER = [['/orders', 'My orders', 'orders'], ['/downloads', 'My downloads', 'downloads'], ['/account', 'Manage account', 'settings']];
const ADMIN = [
  ['/admin', 'Dashboard', 'dashboard'], ['/admin/orders', 'Orders', 'orders'], 
  ['/admin/works', 'Portfolio', 'works'], ['/admin/products', 'Products', 'products'], ['/admin/faqs', 'FAQs', 'faqs'],
  ['/admin/users', 'Accounts', 'users'], ['/admin/settings', 'Settings', 'settings'], ['/orders', 'My orders', 'mine'], ['/account', 'Manage account', 'person'],
];
const GUEST = [['/login', 'Sign in', 'signin'], ['/login?new=1', 'Create account', 'person']];

export function accountMenu(me) {
  const links = !me ? GUEST : me.role === 'admin' ? ADMIN : CUSTOMER;
  return html`
    <div class="who">
      <span class="avatar" translate="no">${me ? (me.name || me.email || '?').trim().charAt(0).toUpperCase() : ICONS.person}</span>
      <span>
        ${me ? html`<b translate="no">${me.name || me.email || me.phone}</b>` : html`<b>Guest</b>`}
        <small>${!me ? 'Sign in to see your orders' : me.role === 'admin' ? 'Admin account' : 'Personal account'}</small>
      </span>
    </div>
    ${links.map(([href, label, name]) => html`<a class="item" href="${href}">${ICONS[name]}<span>${label}</span></a>`)}
    ${me && html`<button class="item danger" data-signout>${ICONS.signout}<span>Sign out</span></button>`}`;
}
