import { html, state, user, api, busy, toast, go, aed, when, needSignIn, refreshSite } from '../core.js';

// ---------- Sign in and sign up ----------
const loadGoogle = () => new Promise((resolve, reject) => {
  if (window.google?.accounts) return resolve();
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = resolve;
  script.onerror = reject;
  document.head.append(script);
});

export function login(root) {
  const params = new URLSearchParams(location.search);
  const requested = params.get('next') || '/orders';
  // Only paths on this site, so a shared link cannot send someone elsewhere after sign-in.
  const next = /^\/(?![/\\])/.test(requested) ? requested : '/orders';
  if (user()) return go(next, { replace: true });
  const { googleClientId, phoneLogin, demo } = state.site;
  let signUp = params.get('new') === '1';

  root.innerHTML = String(html`
    <section class="auth">
      <div class="auth-brand"><img src="/assets/logo-blush.png" alt="BrightBloom"></div>
      <div class="auth-panel glass">
        <div class="tabs" role="group" aria-label="Account">
          <button class="chip" data-mode="in">Sign in</button>
          <button class="chip" data-mode="up">Create account</button>
        </div>
        <h1 data-title></h1>
        <label data-name-row>Your name<input name="name" autocomplete="name" maxlength="80"></label>

        ${googleClientId && html`<div data-google class="google"></div>`}
        ${!googleClientId && demo && html`
          <form data-demo-google class="stack">
            <label>Gmail address (demo)<input name="email" type="email" required placeholder="you@gmail.com"></label>
            <button class="btn light wide">Continue with Google (demo)</button>
          </form>`}
        ${!googleClientId && !demo && html`<p class="hint">Google sign-in is not set up yet.</p>`}

        <div class="or">or use your phone</div>
        ${phoneLogin ? html`
          <form data-send class="stack">
            <label>Mobile number<input name="phone" type="tel" autocomplete="tel" required placeholder="050 123 4567"></label>
            <button class="btn wide">Send code</button>
          </form>
          <form data-verify class="stack" hidden>
            <p data-sent></p>
            <label>6-digit code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="\\d{6}" maxlength="6" required></label>
            <button class="btn wide">Verify and continue</button>
            <button type="button" class="link" data-change>Change number or resend</button>
          </form>` : html`<p class="hint">Phone sign-in is not set up yet.</p>`}
      </div>
    </section>`);

  const nameInput = root.querySelector('[name=name]');
  const setMode = (up) => {
    signUp = up;
    root.querySelector('[data-title]').textContent = up ? 'Create your account' : 'Welcome back';
    root.querySelector('[data-name-row]').hidden = !up;
    root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.mode === 'up') === up));
  };
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode === 'up')));
  setMode(signUp);

  const done = async () => {
    await refreshSite();
    toast('You are signed in.');
    go(next, { replace: true });
  };
  const name = () => (signUp ? nameInput.value.trim() : '');

  if (googleClientId) {
    loadGoogle().then(() => {
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: ({ credential }) => busy(null, async () => {
          await api('/auth/google', { method: 'POST', body: { credential } });
          await done();
        }),
      });
      const target = root.querySelector('[data-google]');
      if (target) window.google.accounts.id.renderButton(target, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
    }).catch(() => toast('Google sign-in could not load. Use your phone instead.', true));
  }

  const on = (selector, handler) => root.querySelector(selector)?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    busy(form.querySelector('button'), () => handler(Object.fromEntries(new FormData(form))));
  });

  on('[data-demo-google]', async ({ email }) => {
    await api('/auth/demo-google', { method: 'POST', body: { email, name: name() } });
    await done();
  });

  let phone = '';
  const step = (verifying) => {
    root.querySelector('[data-send]').hidden = verifying;
    root.querySelector('[data-verify]').hidden = !verifying;
  };
  on('[data-send]', async (values) => {
    if (signUp && !name()) { nameInput.focus(); throw new Error('Enter your name first.'); }
    const result = await api('/auth/otp/send', { method: 'POST', body: values });
    phone = result.phone;
    root.querySelector('[data-sent]').textContent = result.demoCode
      ? `Demo mode: your code is ${result.demoCode}`
      : `We sent a code by SMS to ${phone}.`;
    step(true);
    root.querySelector('[name=code]').focus();
  });
  on('[data-verify]', async ({ code }) => {
    await api('/auth/otp/verify', { method: 'POST', body: { phone, code, name: name() } });
    await done();
  });
  root.querySelector('[data-change]')?.addEventListener('click', () => step(false));
}

export const signOut = () => busy(null, async () => {
  await api('/auth/signout', { method: 'POST' });
  sessionStorage.clear();
  await refreshSite();
  toast('You are signed out.');
  go('/');
});

// ---------- My orders ----------
export async function payNow(button, id) {
  await busy(button, async () => {
    const { url } = await api(`/orders/${id}/pay`, { method: 'POST' });
    location.assign(url);
  });
}

export async function myOrders(root) {
  if (!user()) return needSignIn('/orders');
  const { orders } = await api('/orders');
  const { statuses, whatsapp } = state.site;
  const me = user();
  root.innerHTML = String(html`
    <section class="section narrow">
      <h1>My orders</h1>
      ${!orders.length && html`<div class="empty glass"><p>You have no orders yet.</p><a class="btn" href="/order">Order now</a></div>`}
      ${orders.map((o) => html`
        <article class="glass card order-card">
          <header><h2 class="h3">${o.number}, ${o.details.title}</h2><span class="status ${o.status}">${statuses[o.status]}</span></header>
          <p>${when(o.created_at)}${o.details.occasion && `, ${o.details.occasion}`}</p>
          <p class="price-big">${aed(o.total)} <span class="status ${o.released ? 'completed' : 'on_hold'}">${o.released ? 'Paid' : 'Not paid'}</span></p>
          ${o.admin_note && html`<p class="note">${o.admin_note}</p>`}
          <div class="actions">
            ${!o.released && ['approved', 'completed'].includes(o.status) && html`<button class="btn small" data-pay="${o.id}">Pay with Ziina</button>`}
            ${o.released && o.deliveries.map((f) => html`<a class="btn small" href="/api/files/${f.id}" download>Download ${f.name}</a>`)}
            <a class="btn small light" target="_blank" rel="noopener" href="https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hi, I have a question about order ${o.number}.`)}">Ask about this order</a>
          </div>
        </article>`)}
    </section>`);

  root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => payNow(b, b.dataset.pay)));
}

// ---------- My downloads ----------
export async function downloads(root) {
  if (!user()) return needSignIn('/downloads');
  const { orders } = await api('/orders');
  const ready = orders.filter((o) => o.released && o.deliveries.length);
  root.innerHTML = String(html`
    <section class="section narrow">
      <h1>My downloads</h1>
      <p class="lead">Your finished files appear here once an order is paid.</p>
      ${!ready.length && html`<div class="empty glass"><p>No downloads yet.</p><a class="btn" href="/orders">Go to my orders</a></div>`}
      ${ready.map((o) => html`
        <article class="glass card order-card">
          <header><h2 class="h3">${o.number}, ${o.details.title}</h2></header>
          <div class="actions">${o.deliveries.map((f) => html`<a class="btn small" href="/api/files/${f.id}" download>Download ${f.name}</a>`)}</div>
        </article>`)}
    </section>`);
}

// ---------- Manage account ----------
export function manageAccount(root) {
  if (!user()) return needSignIn('/account');
  const me = user();
  root.innerHTML = String(html`
    <section class="section narrow">
      <h1>Manage account</h1>
      <div class="glass card profile">
        <form class="inline"><label>Your name<input name="name" value="${me.name}" maxlength="80" required></label><button class="btn small light">Save name</button></form>
        <p>Signed in with ${me.email || me.phone}</p>
      </div>
    </section>`);
  root.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    busy(event.target.querySelector('button'), async () => {
      await api('/me', { method: 'PATCH', body: Object.fromEntries(new FormData(event.target)) });
      await refreshSite();
      toast('Name saved.');
      dispatchEvent(new Event('bb:route'));
    });
  });
}

// ---------- Notifications page ----------
export async function notifications(root) {
  if (!user()) return needSignIn('/notifications');
  const { items, unread } = await api('/notifications');
  root.innerHTML = String(html`
    <section class="section narrow">
      <div class="section-head"><h1>Notifications</h1>
        ${unread > 0 && html`<button class="btn small light" data-all>Mark all as read</button>`}</div>
      ${!items.length && html`<p class="empty glass">Nothing here yet. Updates about your orders will appear here.</p>`}
      <ul class="notices">
        ${items.map((n) => html`
          <li class="glass ${n.read ? '' : 'unread'}">
            <a href="${n.link}" data-note="${n.id}"><b>${n.title}</b><span>${n.body}</span><time>${when(n.created_at)}</time></a>
          </li>`)}
      </ul>
    </section>`);
  root.querySelectorAll('[data-note]').forEach((a) => a.addEventListener('click', () => {
    api('/notifications/read', { method: 'POST', body: { id: Number(a.dataset.note) } }).catch(() => {});
  }));
  root.querySelector('[data-all]')?.addEventListener('click', () => busy(null, async () => {
    await api('/notifications/read', { method: 'POST', body: {} });
    dispatchEvent(new Event('bb:route'));
  }));
}

// ---------- Payments ----------
export async function paymentReturn(root) {
  if (!user()) return needSignIn(location.pathname + location.search);
  const id = Number(new URLSearchParams(location.search).get('order'));
  const { order } = await api(`/orders/${id}/verify`, { method: 'POST' });
  root.innerHTML = String(html`
    <section class="section narrow result glass">
      <h1>${order.released ? 'Payment received' : 'Payment not confirmed'}</h1>
      <p>${order.released
        ? `Thank you. ${order.number} is paid.`
        : `We have not received a payment for ${order.number}. If money left your account, check again in a minute before paying again.`}</p>
      <div class="actions">
        <a class="btn" href="/orders">Go to my orders</a>
        ${!order.released && html`<button class="btn light" data-again>Check again</button>`}
      </div>
    </section>`);
  root.querySelector('[data-again]')?.addEventListener('click', () => dispatchEvent(new Event('bb:route')));
}

export function demoPay(root, [intent]) {
  root.innerHTML = String(html`
    <section class="section narrow result glass">
      <h1>Demo checkout</h1>
      <p>Ziina is not connected, so no money moves. On your live site this step is Ziina's payment page.</p>
      <div class="actions"><button class="btn" data-ok>Simulate successful payment</button><a class="btn light" href="/orders">Cancel</a></div>
    </section>`);
  root.querySelector('[data-ok]').addEventListener('click', (e) => busy(e.target, async () => {
    const { orderId } = await api(`/demo-pay/${intent}`, { method: 'POST' });
    go(`/payment/return?order=${orderId}`);
  }));
}
