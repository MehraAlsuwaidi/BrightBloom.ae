import { html, state, user, api, refreshSite, when, reducedMotion, go } from './core.js';
import { home, work, shop, faq, contactPage } from './pages/home.js';
import { order, buy } from './pages/order.js';
import { login, myOrders, notifications, paymentReturn, demoPay, signOut } from './pages/account.js';
import { admin } from './pages/admin.js';
import { animatePage } from './motion.js';
import { attachBubble } from './bubble.js';
import { startSmoothScroll, jumpToTop, glideTo } from './smooth.js';

const ROUTES = [
  [/^\/$/, home], [/^\/work$/, work], [/^\/shop$/, shop], [/^\/faq$/, faq], [/^\/contact$/, contactPage],
  [/^\/order$/, order], [/^\/buy\/(\d+)$/, buy], [/^\/login$/, login], [/^\/orders$/, myOrders],
  [/^\/notifications$/, notifications], [/^\/payment\/return$/, paymentReturn],
  [/^\/demo-pay\/(\w+)$/, demoPay], [/^\/admin(?:\/(\w+))?$/, admin],
];

const header = document.getElementById('header');
const main = document.getElementById('main');
let cleanup;
let run = 0;

function drawHeader() {
  const me = user();
  const link = (href, label) =>
    html`<a href="${href}" ${location.pathname === href ? html`aria-current="page"` : ''}>${label}</a>`;
  header.innerHTML = String(html`
    <a class="brand" href="/" aria-label="BrightBloom home">
      <img src="/assets/rose-badge.png" alt="" class="rose"><img src="/assets/wordmark-wine.png" alt="BrightBloom" class="word">
    </a>
    <nav class="links" id="menu" aria-label="Main">
      ${link('/', 'Home')}${link('/work', 'My work')}${link('/shop', 'Ready-made')}${link('/faq', 'FAQs')}${link('/contact', 'Contact')}
      ${me && link('/orders', 'My orders')}${me?.role === 'admin' && link('/admin', 'Admin')}
      ${me && html`<button class="signout in-menu" data-signout>Sign out</button>`}
    </nav>
    <div class="nav-side">
      ${me ? html`
        <button class="round bell" data-bell aria-label="Notifications" aria-expanded="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4l2-2Zm4 4h4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span data-count hidden></span>
        </button>
        <button class="signout in-bar" data-signout>Sign out</button>`
    : html`<a class="signin" href="/login">Sign in</a><a class="signin signup" href="/login?new=1">Sign up</a>`}
      <a class="btn small" href="/order">Order now</a>
      <button class="round burger" data-burger aria-label="Menu" aria-controls="menu" aria-expanded="false">☰</button>
    </div>
    <div class="dropdown" data-dropdown hidden></div>`);
  attachBubble(header.querySelector('.links'));
}

async function pollNotifications() {
  if (!user()) return;
  const data = await api('/notifications').catch(() => null);
  const badge = header.querySelector('[data-count]');
  if (!data || !badge) return;
  badge.textContent = data.unread > 9 ? '9+' : data.unread;
  badge.hidden = !data.unread;
  const box = header.querySelector('[data-dropdown]');
  box.innerHTML = String(html`
    ${data.items.slice(0, 5).map((n) => html`
      <a href="${n.link}" class="${n.read ? '' : 'unread'}" data-note="${n.id}"><b>${n.title}</b><span>${n.body}</span><time>${when(n.created_at)}</time></a>`)}
    ${!data.items.length && html`<p>No notifications yet.</p>`}
    <a class="all" href="/notifications">See all notifications</a>`);
}

header.addEventListener('click', (event) => {
  const bell = event.target.closest('[data-bell]');
  const burger = event.target.closest('[data-burger]');
  const note = event.target.closest('[data-note]');
  if (event.target.closest('[data-signout]')) { closeMenus(); signOut(); }
  if (bell) {
    const box = header.querySelector('[data-dropdown]');
    box.hidden = !box.hidden;
    bell.setAttribute('aria-expanded', !box.hidden);
  }
  if (burger) burger.setAttribute('aria-expanded', header.classList.toggle('open'));
  if (note) api('/notifications/read', { method: 'POST', body: { id: Number(note.dataset.note) } }).catch(() => {});
});

const closeMenus = () => {
  header.classList.remove('open');
  const box = header.querySelector('[data-dropdown]');
  if (box) box.hidden = true;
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

startSmoothScroll();

try {
  await refreshSite();
  const { whatsapp, instagram, demo } = state.site;
  const float = document.getElementById('whatsapp');
  float.href = `https://wa.me/${whatsapp}`;
  float.hidden = false;
  document.getElementById('footer').innerHTML = String(html`
    <p>BrightBloom, United Arab Emirates</p>
    <p><a href="${instagram}" target="_blank" rel="noopener">Instagram</a> <a href="/faq">FAQs</a> <a href="/contact">Contact</a> <a href="/privacy">Privacy policy</a></p>
    ${demo && html`<p class="demo">Demo mode: sign-in and payments are simulated.</p>`}`);
  await route();
  setInterval(() => { if (!document.hidden) pollNotifications(); }, 45_000);
} catch (error) {
  main.textContent = error.message;
}
