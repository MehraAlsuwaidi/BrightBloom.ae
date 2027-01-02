import { html, state, user, api, refreshSite, when, reducedMotion, go } from './core.js';
import { home, work, faq, contactPage } from './pages/home.js';
import { services } from './pages/services.js';
import { order, buy } from './pages/order.js';
import { myOrders, notifications, paymentReturn, demoPay, signOut, downloads, manageAccount } from './pages/account.js';
import { login } from './pages/auth.js';
import { admin, leaveAdmin } from './pages/admin.js';
import { animatePage } from './motion.js';
import { attachBubble } from './bubble.js';
import { accountMenu, ICONS } from './menu.js';
import { lang, switchLang, startLanguage } from './i18n.js';
import { startSmoothScroll, jumpToTop, glideTo, holdScroll } from './smooth.js';
import { loader } from './loader.js';

const ROUTES = [
  [/^\/$/, home], [/^\/services$/, services], [/^\/downloads$/, downloads], [/^\/account$/, manageAccount],
  [/^\/(work|shop)$/, work], [/^\/faq$/, faq], [/^\/contact$/, contactPage],
  [/^\/order$/, order], [/^\/buy\/(\d+)$/, buy], [/^\/login$/, login], [/^\/orders$/, myOrders],
  [/^\/notifications$/, notifications], [/^\/payment\/return$/, paymentReturn],
  [/^\/demo-pay\/(\w+)$/, demoPay], [/^\/admin(?:\/(\w+))?(?:\/(\d+))?$/, admin],
];

const header = document.getElementById('header');
const main = document.getElementById('main');
let cleanup;
let run = 0;

// The three menu links, and the pages that belong to each.
const MENU = [
  ['/', 'Home', /^\/$/],
  ['/services', 'Services', /^\/(services|order)/],
  ['/work', 'Designs', /^\/(work|shop|buy)/],
];

let iconBubble;
function drawHeader() {
  const me = user();
  header.innerHTML = String(html`
    <button class="round burger" data-burger aria-label="Menu" aria-controls="menu" aria-expanded="false">☰</button>
    <nav class="links" id="menu" aria-label="Main">
      ${MENU.map(([href, label, pages]) =>
        html`<a href="${href}" ${pages.test(location.pathname) ? html`aria-current="page"` : ''}>${label}</a>`)}
    </nav>
    <div class="nav-side">
      <button class="round" data-lang
        aria-label="${lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}" title="${lang === 'ar' ? 'English' : 'العربية'}">${ICONS.globe}</button>
      <button class="round bell" data-open="notes" aria-label="Notifications" aria-expanded="false">
        ${ICONS.bell}<span data-count hidden></span>
      </button>
      <button class="round" data-open="account" aria-label="Account menu" aria-expanded="false">${ICONS.person}</button>
    </div>
    <div class="dropdown" data-menu="notes" hidden>
      ${!me && html`<p>Sign in to see your notifications.</p><a class="all" href="/login">Sign in</a>`}
    </div>
    <div class="dropdown account-menu" data-menu="account" hidden>${accountMenu(me)}</div>`);
  attachBubble(header.querySelector('.links'), 'links', 'a', (row) => row.querySelector('a[aria-current]'));
  // Rests on the open menu, else on the button for this page, else on the account button.
  iconBubble = attachBubble(header.querySelector('.nav-side'), 'icons', '.round', (row) => row.querySelector('[aria-expanded="true"]')
    || row.querySelector(location.pathname === '/notifications' ? '[data-open="notes"]' : '[data-open="account"]'));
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
    iconBubble.moveTo(opener);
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
  if (!header.querySelector('.nav-side:hover')) iconBubble?.settle();
};
document.addEventListener('click', (e) => { if (!header.contains(e.target)) closeMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

async function route() {
  const mine = ++run;
  const path = location.pathname.replace(/(.)\/$/, '$1');
  const [pattern, page] = ROUTES.find(([re]) => re.test(path)) || [];
  cleanup?.();
  cleanup = null;
  if (page !== admin) leaveAdmin();
  // A fresh element per page, so a slow page cannot draw over a newer one.
  const view = document.createElement('div');
  view.className = 'view';
  const swap = () => { main.replaceChildren(view); drawHeader(); };
  // The first page is drawn under the loading screen, which does its own reveal.
  if (document.startViewTransition && !reducedMotion() && !document.documentElement.classList.contains('loading')) {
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
loader.step('app');
if (document.documentElement.classList.contains('loading')) {
  holdScroll(true);
  addEventListener('bb:ready', () => holdScroll(false), { once: true });
}

/** The fonts and the pictures on the first screen, without ever waiting long for them. */
async function settle() {
  const within = (promise, ms) => Promise.race([promise.catch(() => {}), new Promise((done) => setTimeout(done, ms))]);
  await within(document.fonts.ready, 2500);
  loader.step('fonts');
  const pictures = [...main.querySelectorAll('img')].filter((img) => img.loading !== 'lazy' && img.getBoundingClientRect().top < innerHeight);
  await within(Promise.all(pictures.map((img) => img.decode())), 3000);
  loader.step('images');
}

try {
  await refreshSite();
  loader.step('data');
  const { whatsapp, demo } = state.site;
  const float = document.getElementById('whatsapp');
  float.href = `https://wa.me/${whatsapp}`;
  float.hidden = false;
  document.getElementById('footer').innerHTML = String(html`
    <p dir="ltr">BrightBloom.ae</p>
    <p><a href="/privacy">Privacy policy</a></p>
    ${demo && html`<p class="demo">Demo mode: sign-in and payments are simulated.</p>`}`);
  await route();
  loader.step('page');
  settle().then(loader.done);
  setInterval(() => { if (!document.hidden) pollNotifications(); }, 45_000);
} catch (error) {
  main.textContent = error.message;
  loader.done();
}
