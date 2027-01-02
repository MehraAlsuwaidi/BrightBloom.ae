// The admin workspace: its own full screen with a sidebar and top bar, outside the public site.
import { html, state, user, api, when, go } from '../core.js';
import { ICONS } from '../menu.js';
import { lang, switchLang } from '../i18n.js';
import { startSmoothScroll, stopSmoothScroll } from '../smooth.js';
import { signOut } from '../pages/account.js';

const svg = (path) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const EXTRA = {
  approvals: svg('M9 12l2 2 4-4M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6l8-3Z'),
  transactions: svg('M4 7h16v11H4V7Zm0 4h16M7 15h3'),
  analytics: svg('M4 20h16M6 16l4-5 4 3 5-7'),
  customers: svg('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0z'),
  production: svg('M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v11h-4z'),
  calendar: svg('M5 5h14v15H5zM5 10h14M8 3v4m8-4v4'),
  pricing: svg('M4 11V4h7l9 9-7 7-9-9Zm4-3h.01'),
  search: svg('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4'),
  menu: svg('M4 7h16M4 12h16M4 17h16'),
};
const icon = (name) => EXTRA[name] || ICONS[name];

/** key, label, icon, the permission that shows it (any one of a list). */
export const SECTIONS = [
  ['Workspace', [
    ['overview', 'Overview', 'dashboard', 'orders.view'],
    ['analytics', 'Analytics', 'analytics', 'money.view'],
    ['orders', 'Orders', 'orders', 'orders.view'],
    ['approvals', 'Approvals', 'approvals', 'orders.manage'],
    ['production', 'Production', 'production', 'orders.produce'],
    ['calendar', 'Delivery Calendar', 'calendar', ['orders.view', 'orders.produce']],
    ['transactions', 'Transactions', 'transactions', 'money.view'],
  ]],
  ['Catalogue', [
    ['recent', 'Recent Work', 'works', 'content'],
    ['custom', 'Customized Designs', 'works', 'content'],
    ['products', 'Pre-made Designs', 'products', 'content'],
    ['pricing', 'Packages & Pricing', 'pricing', 'settings'],
    ['faqs', 'FAQs', 'faqs', 'content'],
  ]],
  ['Management', [
    ['customers', 'Customers', 'customers', 'customers.view'],
    ['users', 'Accounts & Permissions', 'users', 'accounts'],
    ['notifications', 'Notifications', 'bell', ['orders.view', 'orders.produce']],
    ['settings', 'Settings', 'settings', 'settings'],
  ]],
];
export const may = (permission) => [permission].flat().some((p) => user()?.permissions?.includes(p));
export const find = (key) => SECTIONS.flatMap(([, items]) => items).find(([k]) => k === key);
export const hrefOf = (key) => (key === 'overview' ? '/admin' : `/admin/${key}`);

const KEY = 'bb_adm_rail';
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let box = null;
let timer;
let stopKeys;

export function leaveAdmin() {
  if (!box) return;
  clearInterval(timer);
  stopKeys.abort();
  box.remove();
  box = null;
  document.documentElement.classList.remove('is-admin');
  startSmoothScroll();
}

const close = () => {
  box.classList.remove('is-drawer');
  box.querySelectorAll('[data-pop]').forEach((el) => { el.hidden = true; });
  box.querySelectorAll('[data-open]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
};

async function notices() {
  const data = await api('/notifications').catch(() => null);
  if (!box || !data) return;
  box.querySelectorAll('[data-count]').forEach((el) => {
    el.textContent = data.unread > 99 ? '99+' : data.unread;
    el.hidden = !data.unread;
  });
  box.querySelector('[data-pop="notes"]').innerHTML = String(html`
    ${data.items.slice(0, 6).map((n) => html`
      <a href="${n.link}" class="${n.read ? '' : 'unread'}" data-note="${n.id}"><b>${n.title}</b><span>${n.body}</span><time>${when(n.created_at)}</time></a>`)}
    ${!data.items.length && html`<p>No notifications yet.</p>`}
    <a class="all" href="/admin/notifications">See all notifications</a>`);
}

function build() {
  stopSmoothScroll();
  document.documentElement.classList.add('is-admin');
  box = document.createElement('div');
  box.id = 'adm';
  box.classList.toggle('is-rail', saved() === '1' || (saved() === null && innerWidth < 1100));
  const me = user();
  box.innerHTML = String(html`
    <aside class="adm-side" id="adm-side">
      <a class="adm-brand" href="/admin"><img src="/assets/icon.png" alt=""><span><b translate="no">BrightBloom</b><small>Studio admin</small></span></a>
      <nav aria-label="Admin sections">
        ${SECTIONS.map(([title, items]) => {
          const shown = items.filter(([, , , need]) => may(need));
          return shown.length > 0 && html`<p>${title}</p>${shown.map(([key, label, name]) => html`
            <a href="${hrefOf(key)}" data-key="${key}" title="${label}">${icon(name)}<span>${label}</span>${
              key === 'approvals' && html`<i data-pending hidden></i>`}</a>`)}`;
        })}
      </nav>
    </aside>
    <div class="adm-shade" data-shade></div>
    <div class="adm-main">
      <header class="adm-top">
        <button type="button" class="adm-icon" data-side aria-label="Show or hide the sidebar" aria-controls="adm-side">${EXTRA.menu}</button>
        <div class="adm-search" role="search" ${!may('orders.view') && 'hidden'}>
          ${EXTRA.search}
          <input type="search" placeholder="Search orders, accounts, products" aria-label="Search the admin" autocomplete="off">
          <div class="adm-pop" data-pop="search" hidden></div>
        </div>
        <button type="button" class="adm-icon adm-bell" data-open="notes" aria-label="Notifications" aria-expanded="false">${ICONS.bell}<span data-count hidden></span></button>
        <button type="button" class="adm-me" data-open="me" aria-label="Account menu" aria-expanded="false">
          <i translate="no">${(me.name || me.email || '?').trim().charAt(0).toUpperCase()}</i>
        </button>
        <div class="adm-pop" data-pop="notes" hidden></div>
        <div class="adm-pop" data-pop="me" hidden>
          <p><b translate="no">${me.name || me.email || me.phone}</b><br><small>${state.roleName}</small></p>
          <a href="/">View website</a>
          <a href="/orders">My orders</a>
          <a href="/account">Manage account</a>
          <button type="button" data-lang>${lang === 'ar' ? 'English' : 'العربية'}</button>
          <button type="button" data-out>Sign out</button>
        </div>
      </header>
      <div class="adm-page">
        <nav class="adm-crumbs" aria-label="Breadcrumb" data-crumbs></nav>
        <div class="adm-head"><h1 data-title></h1><div data-actions></div></div>
        <div data-content></div>
      </div>
    </div>`);
  document.body.append(box);

  box.addEventListener('click', (event) => {
    const at = (selector) => event.target.closest(selector);
    const opener = at('[data-open]');
    if (opener) {
      const pop = box.querySelector(`[data-pop="${opener.dataset.open}"]`);
      const show = pop.hidden;
      close();
      pop.hidden = !show;
      opener.setAttribute('aria-expanded', String(show));
    } else if (at('[data-side]')) {
      if (matchMedia('(max-width: 767px)').matches) box.classList.toggle('is-drawer');
      else {
        const rail = box.classList.toggle('is-rail');
        try { localStorage.setItem(KEY, rail ? '1' : '0'); } catch { /* nothing to remember */ }
      }
    } else if (at('[data-shade]')) close();
    else if (at('[data-lang]')) switchLang();
    else if (at('[data-out]')) { signOut(); }
    else if (at('a[href]')) {
      const note = at('[data-note]');
      if (note) api('/notifications/read', { method: 'POST', body: { id: Number(note.dataset.note) } }).then(notices).catch(() => {});
      close();
    }
  });

  stopKeys = new AbortController();
  const { signal } = stopKeys;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, { signal });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.adm-top')) box.querySelectorAll('[data-pop]').forEach((el) => { el.hidden = true; });
  }, { signal });

  const input = box.querySelector('.adm-search input');
  const results = box.querySelector('[data-pop="search"]');
  let wait;
  let asked = 0;
  input.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(async () => {
      const mine = ++asked;
      const q = input.value.trim();
      if (q.length < 2) { results.hidden = true; return; }
      const data = await api(`/admin/search?q=${encodeURIComponent(q)}`).catch(() => null);
      if (!data || mine !== asked) return;
      results.innerHTML = String(html`
        ${data.results.map((r) => html`<a href="${r.href}"><b translate="no">${r.title}</b><span>${r.kind}</span></a>`)}
        ${!data.results.length && html`<p>Nothing matches that.</p>`}`);
      results.hidden = false;
    }, 220);
  });
  input.addEventListener('keydown', (e) => {
    const first = results.querySelector('a');
    if (e.key === 'Enter' && first && !results.hidden) { results.hidden = true; go(first.getAttribute('href')); }
  });

  timer = setInterval(() => { if (!document.hidden) notices(); }, 45_000);
}

/** Show the shell for one section and hand back the empty places that section fills. */
export function shell(key, leaf) {
  if (!box) build();
  close();
  const [, label] = find(key);
  box.querySelectorAll('[data-key]').forEach((a) => {
    if (a.dataset.key === key) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  box.querySelector('[data-crumbs]').innerHTML = String(html`<a href="/admin">Admin</a><span aria-hidden="true">/</span>${
    leaf ? html`<a href="${hrefOf(key)}">${label}</a><span aria-hidden="true">/</span><span>${leaf}</span>` : html`<span>${label}</span>`}`);
  box.querySelector('[data-title]').textContent = leaf || label;
  box.querySelector('[data-actions]').innerHTML = '';
  // A fresh element each time, so a slow section cannot draw over the next one.
  const old = box.querySelector('[data-content]');
  const content = document.createElement('div');
  content.dataset.content = '';
  content.innerHTML = '<div class="adm-skeleton" role="status" aria-label="Loading"><i></i><i></i><i></i></div>';
  old.replaceWith(content);
  document.title = `${leaf || label} — BrightBloom admin`;
  notices();
  return { content, actions: box.querySelector('[data-actions]') };
}

export const pendingBadge = (n) => {
  const el = box?.querySelector('[data-pending]');
  if (el) { el.textContent = n; el.hidden = !n; }
};
