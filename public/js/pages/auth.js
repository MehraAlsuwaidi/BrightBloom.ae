// Sign in and create account: Google, or a mobile number with a password.
import { html, state, user, api, busy, toast, go, refreshSite } from '../core.js';
import { startSparkles } from '../sparkles.js';

const loadGoogle = () => new Promise((resolve, reject) => {
  if (window.google?.accounts) return resolve();
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = resolve;
  script.onerror = reject;
  document.head.append(script);
});

const CODES = ['971', '966', '974', '965', '968', '973'];
const eye = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path class="eye-off" d="M4 20 20 4"/></svg>`;

/** A local number takes the chosen country code. One typed with its own code is left alone. */
function fullPhone(code, typed) {
  const number = typed.replace(/[\s\-().]/g, '');
  if (/^(\+|00)/.test(number) || number.startsWith(code)) return number;
  return `+${code}${number.replace(/^0/, '')}`;
}

/** The loading screen's sparkles, rising over the whole window while this page is open. */
function sparkle(page) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const canvas = document.createElement('canvas');
  canvas.className = 'page-dust';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const dust = startSparkles(canvas, {
    // As close together as they look on the loading screen, whatever the window size.
    count: Math.min(260, Math.round((innerWidth * innerHeight) / 5500)),
    area: (width, height) => ({ x: width / 2, y: height / 2, rx: width / 2, ry: height / 2 }),
    // The loading screen's flower is about 180 wide, and the sparkles rise at the same speed as there.
    pace: 144,
    keepOff: [...page.querySelectorAll('[data-clear]')],
  });
  return () => { dust.stop(); canvas.remove(); };
}

export function login(root) {
  const params = new URLSearchParams(location.search);
  const requested = params.get('next') || '/orders';
  // Only paths on this site, so a shared link cannot send someone elsewhere after sign-in.
  const next = /^\/(?![/\\])/.test(requested) ? requested : '/orders';
  if (user()) return go(next, { replace: true });
  const { googleClientId, demo, whatsapp } = state.site;
  let signUp = params.get('new') === '1';

  root.innerHTML = String(html`
    <section class="auth-stage">
      <div class="auth-card">
        <h1 data-title data-clear></h1>
        <p class="auth-lead" data-lead data-clear></p>
        <form class="auth-form" data-form novalidate>
          <label data-up data-clear>Full name<input name="name" autocomplete="name" maxlength="80" placeholder="Enter your full name"></label>
          <div class="auth-field" data-clear><label for="auth-phone">Mobile number</label>
            <div class="auth-phone" dir="ltr">
              <select name="code" aria-label="Country code">${CODES.map((code) => html`<option value="${code}">+${code}</option>`)}</select>
              <input id="auth-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="50 123 4567">
            </div></div>
          <div class="auth-field" data-clear><label for="auth-password">Password</label>
            <div class="auth-pass"><input id="auth-password" name="password" type="password" maxlength="128">
              <button type="button" data-eye aria-pressed="false" aria-label="Show password">${eye}</button></div>
            <small data-up>At least 8 characters.</small></div>
          <label class="auth-agree" data-up data-clear><input type="checkbox" name="accept"><span>I agree to the <a href="/privacy" target="_blank">Privacy Policy</a></span></label>
          <p class="auth-forgot" data-in><a href="https://wa.me/${whatsapp}" target="_blank" rel="noopener">Forgot password?</a></p>
          <p class="auth-error" role="alert" data-error></p>
          <button class="auth-submit" data-submit></button>
        </form>

        <div class="or">or</div>
        ${googleClientId && html`<div data-google class="google" data-clear></div>`}
        ${!googleClientId && demo && html`
          <form data-demo-google class="auth-form" data-clear>
            <label>Gmail address (demo)<input name="email" type="email" required placeholder="you@gmail.com"></label>
            <button class="auth-alt">Continue with Google (demo)</button>
          </form>`}
        ${!googleClientId && !demo && html`<p class="hint">Google sign-in is not set up yet.</p>`}

        <p class="auth-switch" data-clear><span data-ask></span> <button type="button" class="link" data-switch></button></p>
      </div>
    </section>`);

  const $ = (selector) => root.querySelector(selector);
  const form = $('[data-form]');
  const { name, phone, password, accept, code } = form.elements;
  const error = $('[data-error]');

  function setMode(up) {
    signUp = up;
    $('[data-title]').textContent = up ? 'Create your account' : 'Welcome back';
    $('[data-lead]').textContent = up ? 'Let your beautiful story begin.' : 'Sign in to revisit your special moments.';
    $('[data-submit]').textContent = up ? 'Create account' : 'Sign in';
    $('[data-ask]').textContent = up ? 'Already have an account?' : 'New to BrightBloom?';
    $('[data-switch]').textContent = up ? 'Sign in' : 'Create account';
    root.querySelectorAll('[data-up]').forEach((el) => { el.hidden = !up; });
    root.querySelectorAll('[data-in]').forEach((el) => { el.hidden = up; });
    password.autocomplete = up ? 'new-password' : 'current-password';
    error.textContent = '';
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  }
  setMode(signUp);
  $('[data-switch]').addEventListener('click', () => {
    setMode(!signUp);
    const url = new URL(location.href);
    if (signUp) url.searchParams.set('new', '1'); else url.searchParams.delete('new');
    history.replaceState(history.state, '', url);
    (signUp ? name : phone).focus({ preventScroll: true });
  });

  $('[data-eye]').addEventListener('click', (event) => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-pressed', String(show));
  });

  const done = async () => {
    await refreshSite();
    toast('You are signed in.');
    go(next, { replace: true });
  };

  function complain(field, message) {
    error.textContent = message;
    field.setAttribute('aria-invalid', 'true');
    field.focus();
    return true;
  }
  form.addEventListener('input', (event) => {
    event.target.removeAttribute('aria-invalid');
    error.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (signUp && !name.value.trim() && complain(name, 'Enter your name.')) return;
    if (phone.value.replace(/\D/g, '').length < 7 && complain(phone, 'Enter your mobile number.')) return;
    if (!password.value && complain(password, 'Enter your password.')) return;
    if (signUp && password.value.length < 8 && complain(password, 'Use a password of at least 8 characters.')) return;
    if (signUp && !accept.checked && complain(accept, 'Please agree to the Privacy Policy.')) return;
    const body = { phone: fullPhone(code.value, phone.value), password: password.value };
    if (signUp) Object.assign(body, { name: name.value.trim(), accept: true });
    busy($('[data-submit]'), async () => {
      try {
        await api(signUp ? '/auth/register' : '/auth/login', { method: 'POST', body });
      } catch (problem) {
        error.textContent = problem.message;
        return;
      }
      await done();
    });
  });

  $('[data-demo-google]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const { email } = Object.fromEntries(new FormData(event.target));
    busy(event.target.querySelector('button'), async () => {
      await api('/auth/demo-google', { method: 'POST', body: { email, name: signUp ? name.value.trim() : '' } });
      await done();
    });
  });

  if (googleClientId) {
    loadGoogle().then(() => {
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: ({ credential }) => busy(null, async () => {
          await api('/auth/google', { method: 'POST', body: { credential } });
          await done();
        }),
      });
      const target = $('[data-google]');
      if (target) {
        window.google.accounts.id.renderButton(target, {
          theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with',
          width: Math.round(Math.min(400, Math.max(200, target.clientWidth || 300))),
        });
      }
    }).catch(() => toast('Google sign-in could not load. Use your mobile number instead.', true));
  }

  return sparkle($('.auth-stage'));
}
