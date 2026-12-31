import { html, state, user, api, refreshSite, when, reducedMotion, go } from './core.js';
import { home, work, shop, faq, contactPage, services } from './pages/home.js';
import { order, buy } from './pages/order.js';
import { login, myOrders, notifications, paymentReturn, demoPay, signOut, downloads, manageAccount } from './pages/account.js';
import { admin } from './pages/admin.js';
import { animatePage } from './motion.js';
import { attachBubble } from './bubble.js';
import { accountMenu, ICONS } from './menu.js';
import { lang, switchLang, startLanguage } from './i18n.js';
import { startSmoothScroll, jumpToTop, glideTo } from './smooth.js';

const ROUTES = [
  [/^\/$/, home], [/^\/services$/, services], [/^\/downloads$/, downloads], [/^\/account$/, manageAccount],
  [/^\/work$/, work], [/^\/shop$/, shop], [/^\/faq$/, faq], [/^\/contact$/, contactPage],
  [/^\/order$/, order], [/^\/buy\/(\d+)$/, buy], [/^\/login$/, login], [/^\/orders$/, myOrders],
  [/^\/notifications$/, notifications], [/^\/payment\/return$/, paymentReturn],
  [/^\/demo-pay\/(\w+)$/, demoPay], [/^\/admin(?:\/(\w+))?$/, admin],
];

const header = document.getElementById('header');
const main = document.getElementById('main');
let cleanup;
let run = 0;

// The three menu links, and the pages that belong to each.
const MENU = [
  ['/', 'Home', /^\/$/],
  ['/services', 'Services', /^\/(services|order|shop|buy)/],
  ['/work', 'Portfolio', /^\/work/],
];

function drawHeader() {
  const me = user();
  header.innerHTML = String(html`
    <button class="round burger" data-burger aria-label="Menu" aria-controls="menu" aria-expanded="false">☰</button>
    <nav class="links" id="menu" aria-label="Main">
      ${MENU.map(([href, label, pages]) =>
        html`<a href="${href}" ${pages.test(location.pathname) ? html`aria-current="page"` : ''}>${label}</a>`)}
    </nav>
    <div class="nav-side">
      <button class="round lang" data-lang translate="no" lang="${lang === 'ar' ? 'en' : 'ar'}"
        aria-label="${lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}">${lang === 'ar' ? 'EN' : 'ع'}</button>
      <button class="round bell" data-open="notes" aria-label="Notifications" aria-expanded="false">
        ${ICONS.bell}<span data-count hidden></span>
      </button>
      <button class="account" data-open="account" aria-label="Account menu" aria-expanded="false">
        <span class="avatar" translate="no">${me ? (me.name || me.email || '?').trim().charAt(0).toUpperCase() : ICONS.person}</span>
        ${me && html`<span class="account-name" translate="no">${(me.name || me.email || me.phone).split(/[ @]/)[0]}</span>`}
        ${ICONS.chevron}
      </button>
    </div>
    <div class="dropdown" data-menu="notes" hidden>
      ${!me && html`<p>Sign in to see your notifications.</p><a class="all" href="/login">Sign in</a>`}
    </div>
    <div class="dropdown account-menu" data-menu="account" hidden>${accountMenu(me)}</div>`);
  attachBubble(header.querySelector('.links'));
}

async function pollNotifications() {
  if (!user()) return;
  const data = await api('/notifications').catch(() => null);
  const badge = header.querySelector('[data-count]');
  if (!data || !badge) return;
  badge.textContent = data.unread > 9 ? '9+' : data.unread;
  badge.hidden = !data.unread;
  const box = header.querySelector('[data-menu="notes"]');
  box.innerHTML = String(html`
    ${data.items.slice(0, 5).map((n) => html`
      <a href="${n.link}" class="${n.read ? '' : 'unread'}" data-note="${n.id}"><b>${n.title}</b><span>${n.body}</span><time>${when(n.created_at)}</time></a>`)}
    ${!data.items.length && html`<p>No notifications yet.</p>`}
    <a class="all" href="/notifications">See all notifications</a>`);
}

header.addEventListener('click', (event) => {
  const opener = event.target.closest('[data-open]');
  const burger = event.target.closest('[data-burger]');
  const note = event.target.closest('[data-note]');
  if (event.target.closest('[data-signout]')) { closeMenus(); signOut(); }
  if (event.target.closest('[data-lang]')) switchLang();
  if (opener) {
    const box = header.querySelector(`[data-menu="${opener.dataset.open}"]`);
    const show = box.hidden;
    closeMenus();
    box.hidden = !show;
    opener.setAttribute('aria-expanded', String(show));
  }
  if (burger) {
    const open = !header.classList.contains('open');
    closeMenus();
    header.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  }
  if (note) api('/notifications/read', { method: 'POST', body: { id: Number(note.dataset.note) } }).catch(() => {});
});

const closeMenus = () => {
  header.classList.remove('open');
  header.querySelectorAll('.dropdown').forEach((box) => { box.hidden = true; });
  header.querySelectorAll('[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
};
document.addEventListener('click', (e) => { if (!header.contains(e.target)) closeMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

async function route() {
  const mine = ++run;
  const path = location.pathname.replace(/(.)\/$/, '$1');
  const [pattern, page] = ROUTES.find(([re]) => re.test(path)) || [];
  cleanup?.();
  cleanup = null;
  // A fresh element per page, so a slow page cannot draw over a newer one.
  const view = document.createElement('div');
  view.className = 'view';
  const swap = () => { main.replaceChildren(view); drawHeader(); };
  if (document.startViewTransition && !reducedMotion()) {
    const transition = document.startViewTransition(swap);
    // A quick second navigation skips the animation, which is not an error.
    transition.ready.catch(() => {});
    transition.finished.catch(() => {});
    await transition.updateCallbackDone;
  } else swap();
  pollNotifications();
  try {
    if (!page) view.innerHTML = '<section class="section narrow"><h1>Page not found</h1><a class="btn" href="/">Go to home</a></section>';
    else {
      const result = await page(view, path.match(pattern).slice(1));
      if (mine === run) {
        const still = page === admin ? null : animatePage(view);
        cleanup = () => { result?.(); still?.(); };
      } else result?.();
    }
  } catch (error) {
    view.innerHTML = String(html`<section class="section narrow"><h1>This page did not load</h1><p>${error.message}</p><a class="btn" href="/">Go to home</a></section>`);
  }
}

document.addEventListener('click', (event) => {
  const a = event.target.closest('a[href]');
  if (!a || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
  if (a.target || a.hasAttribute('download') || a.origin !== location.origin || a.pathname === '/privacy') return;
  event.preventDefault();
  closeMenus();
  const here = a.pathname === location.pathname && a.search === location.search;
  if (here && a.hash) {
    // A link to a section of this page.
    const target = document.getElementById(a.hash.slice(1));
    glideTo(target);
    target?.focus({ preventScroll: true });
  } else if (here) {
    glideTo(null);
  } else {
    go(a.pathname + a.search);
    jumpToTop();
  }
});
addEventListener('popstate', route);
addEventListener('bb:route', route);

startLanguage();
startSmoothScroll();

try {
  await refreshSite();
  const { whatsapp, instagram, demo } = state.site;
  const float = document.getElementById('whatsapp');
  float.href = `https://wa.me/${whatsapp}`;
  float.hidden = false;
  document.getElementById('footer').innerHTML = String(html`
    <p>BrightBloom, United Arab Emirates</p>
    <p><a href="/services">Services</a> <a href="/work">Portfolio</a> <a href="/shop">Ready-made</a> <a href="${instagram}" target="_blank" rel="noopener">Instagram</a> <a href="/faq">FAQs</a> <a href="/contact">Contact</a> <a href="/privacy">Privacy policy</a></p>
    ${demo && html`<p class="demo">Demo mode: sign-in and payments are simulated.</p>`}`);
  await route();
  setInterval(() => { if (!document.hidden) pollNotifications(); }, 45_000);
} catch (error) {
  main.textContent = error.message;
}
