import { html, state, user, api, uploadFile, busy, toast, go, aed, when, needSignIn, refreshSite } from '../core.js';
import { kindFilter, preferences, bindPreferences } from '../notice-prefs.js';
import { APPROVAL, PRODUCTION } from '../stages.js';
import { showDate, paymentTerms } from '../pricing.js';
import { payBox, bindPayBoxes } from '../pay-box.js';

export const signOut = () => busy(null, async () => {
  await api('/auth/signout', { method: 'POST' });
  sessionStorage.clear();
  await refreshSite();
  toast('You are signed out.');
  go('/');
});

// ---------- My orders ----------
export async function myOrders(root) {
  if (!user()) return needSignIn('/orders');
  const { orders } = await api('/orders');
  const { statuses, whatsapp } = state.site;
  const me = user();
  root.innerHTML = String(html`
    <section class="section narrow">
      <h1>My orders</h1>
      ${!orders.length && html`<div class="empty glass"><p>You have no orders yet.</p><a class="btn" href="/order">Order now</a></div>`}
      ${orders.map((o) => {
        const pay = o.payment;
        const [chip, tone] = o.payment_status === 'paid' ? ['Paid', 'completed'] : pay.paid ? ['Part paid', 'approved'] : ['Not paid', 'on_hold'];
        return html`
        <article class="glass card order-card">
          <header><h2 class="h3">${o.number}, ${o.details.title}</h2><span class="status ${o.status}">${
            o.approval_status === 'revision' && o.status === 'pending' ? APPROVAL.revision : statuses[o.status]}</span></header>
          <p>${when(o.created_at)}${o.details.occasion && `, ${o.details.occasion}`}</p>
          ${o.confirmed && !['completed', 'cancelled', 'on_hold'].includes(o.status) && html`<p>${PRODUCTION[o.production_status]}</p>`}
          <p class="price-big">${aed(o.total)} <span class="status ${tone}">${chip}</span></p>
          ${o.payment_status !== 'paid' && pay.paid > 0 && html`<p>${`Paid ${aed(pay.paid)}, remaining ${aed(pay.remaining)}`}</p>`}
          ${o.refunded > 0 && html`<p>${`Refunded ${aed(o.refunded)}`}</p>`}
          ${o.payment_failed && pay.due ? html`<p class="terms">Your last payment did not go through. You can try again.</p>` : ''}
          ${o.admin_note && html`<p class="note">${o.admin_note}</p>`}
          ${o.needs_accept && o.status !== 'cancelled' && o.status !== 'declined' ? html`
            <div class="terms">
              <p>Your quotation has changed. Check it and accept it before paying.</p>
              <ul>${o.details.lines.map((l) => html`<li><span>${l.label}</span> <b>${l.amount ? aed(l.amount) : 'Included'}</b></li>`)}</ul>
              ${o.details.neededBy && html`<p>Delivery date: <span dir="ltr">${showDate(o.details.neededBy)}</span></p>`}
              <button type="button" class="btn small" data-accept="${o.id}" data-version="${o.quote_version}">Accept quotation</button>
            </div>` : ''}
          ${o.approval_status === 'revision' && o.status !== 'cancelled' && html`
            <form class="stack" data-reply="${o.id}">
              <label>Your reply<textarea name="text" rows="3" maxlength="2000" required></textarea></label>
              <label>Add photos (up to 6)<input type="file" name="photos" accept="${state.site.uploadRules.types.join(',')}" multiple></label>
              <button class="btn small">Send reply</button>
            </form>`}
          ${o.kind !== 'product' && !pay.paid && o.status === 'pending' && html`<p class="terms">${paymentTerms(o.total, pay.express)}</p>`}
          ${o.confirmed && o.status === 'approved' && pay.remaining > 0 && html`<p class="terms">${`Your order is confirmed. The remaining ${aed(pay.remaining)} is due when your design is ready.`}</p>`}
          ${pay.due > 0 && payBox(o)}
          ${o.previews.length > 0 && !o.released && html`
            <div class="terms">
              <p>${o.preview_answer === 'approved' ? 'You approved the preview.' : o.production_status === 'preview_ready'
                ? 'Your preview is ready. Approve it or ask for changes.' : 'Your preview'}</p>
              <a class="btn small light" href="/api/files/${o.previews.at(-1).id}" target="_blank" rel="noopener">View preview</a>
              ${o.production_status === 'preview_ready' && !o.preview_answer && html`
                <form class="stack" data-preview-reply="${o.id}">
                  <button class="btn small" name="action" value="approve" formnovalidate>Approve preview</button>
                  <label>What would you like changed?<textarea name="text" rows="3" maxlength="2000" required></textarea></label>
                  <button class="btn small light" name="action" value="changes">Ask for changes</button>
                </form>`}
            </div>`}
          ${o.kind !== 'product' && o.payment_status === 'paid' && !o.released && !['cancelled', 'declined'].includes(o.status)
            && html`<p class="terms">Your files will be here once your design is completed and released.</p>`}
          <div class="actions">
            ${o.released && o.deliveries.map((f) => html`<a class="btn small" href="/api/files/${f.id}" download>Download ${f.name}</a>`)}
            <a class="btn small light" target="_blank" rel="noopener" href="https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hi, I have a question about order ${o.number}.`)}">Ask about this order</a>
          </div>
        </article>`;
      })}
    </section>`);

  bindPayBoxes(root);
  root.querySelectorAll('[data-accept]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
    await api(`/orders/${b.dataset.accept}/accept`, { method: 'POST', body: { version: Number(b.dataset.version) } });
    toast('Quotation accepted.');
    dispatchEvent(new Event('bb:route'));
  })));
  root.querySelectorAll('[data-preview-reply]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const action = event.submitter.value;
    busy(event.submitter, async () => {
      await api(`/orders/${form.dataset.previewReply}/preview`, { method: 'POST', body: { action, text: form.text.value } });
      toast(action === 'approve' ? 'Preview approved.' : 'Reply sent.');
      dispatchEvent(new Event('bb:route'));
    });
  }));
  root.querySelectorAll('[data-reply]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(form.querySelector('button'), async () => {
      const references = [];
      for (const file of [...form.photos.files].slice(0, 6)) references.push(await uploadFile(file, 'reference'));
      await api(`/orders/${form.dataset.reply}/reply`, { method: 'POST', body: { text: form.text.value, references } });
      toast('Reply sent.');
      dispatchEvent(new Event('bb:route'));
    });
  }));
}

// ---------- My downloads ----------
export async function downloads(root) {
  if (!user()) return needSignIn('/downloads');
  const { orders } = await api('/orders');
  const ready = orders.filter((o) => o.released && o.deliveries.length);
  root.innerHTML = String(html`
    <section class="section narrow">
      <h1>My downloads</h1>
      <p class="lead">Your finished files appear here once an order is paid in full.</p>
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
      ${me.hasPassword && html`
        <form class="glass card profile stack" data-password>
          <h2 class="h3">Change password</h2>
          <label>Current password<input name="current" type="password" autocomplete="current-password" required></label>
          <label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
          <button class="btn small light">Change password</button>
        </form>`}
    </section>`);
  root.querySelector('[data-password]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    busy(form.querySelector('button'), async () => {
      await api('/me/password', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      toast('Password changed.');
    });
  });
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
      ${kindFilter(items)}
      ${!items.length && html`<p class="empty glass">Nothing here yet. Updates about your orders will appear here.</p>`}
      <ul class="notices">
        ${items.map((n) => html`
          <li class="glass ${n.read ? '' : 'unread'}" data-cat="${n.category}">
            <a href="${n.link}" data-note="${n.id}"><b>${n.title}</b><span>${n.body}</span><time>${when(n.created_at)}</time></a>
          </li>`)}
      </ul>
      ${preferences(['announcements'], 'glass card')}
    </section>`);
  bindPreferences(root);
  root.querySelector('[data-kind]')?.addEventListener('change', (event) => {
    root.querySelectorAll('[data-cat]').forEach((li) => { li.hidden = Boolean(event.target.value) && li.dataset.cat !== event.target.value; });
  });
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
  // Confirmed: paid in full, or the deposit is in and nothing more is due yet.
  const ok = order.payment_status === 'paid' || (order.payment.paid > 0 && !order.payment.due);
  root.innerHTML = String(html`
    <section class="section narrow result glass">
      <h1>${ok ? 'Payment received' : order.payment_failed ? 'Payment did not go through' : 'Payment not confirmed'}</h1>
      <p>${order.payment_status === 'paid' ? `Thank you. ${order.number} is paid.`
        : ok ? `Thank you. ${order.number} is confirmed. The remaining ${aed(order.payment.remaining)} is due when your design is ready.`
          : `We have not received a payment for ${order.number}. If money left your account, check again in a minute before paying again.`}</p>
      <div class="actions">
        <a class="btn" href="/orders">Go to my orders</a>
        ${!ok && html`<button class="btn light" data-again>Check again</button>`}
      </div>
    </section>`);
  root.querySelector('[data-again]')?.addEventListener('click', () => dispatchEvent(new Event('bb:route')));
}

export function demoPay(root, [intent]) {
  root.innerHTML = String(html`
    <section class="section narrow result glass">
      <h1>Demo checkout</h1>
      <p>Ziina is not connected, so no money moves. On your live site this step is Ziina's payment page.</p>
      <div class="actions"><button class="btn" data-ok>Simulate successful payment</button><button class="btn light" data-fail>Simulate failed payment</button><a class="btn light" href="/orders">Cancel</a></div>
    </section>`);
  root.querySelector('[data-ok]').addEventListener('click', (e) => busy(e.target, async () => {
    const { orderId } = await api(`/demo-pay/${intent}`, { method: 'POST' });
    go(`/payment/return?order=${orderId}`);
  }));
  root.querySelector('[data-fail]').addEventListener('click', (e) => busy(e.target, async () => {
    const { orderId } = await api(`/demo-pay/${intent}`, { method: 'POST', body: { fail: true } });
    go(`/payment/return?order=${orderId}`);
  }));
}
