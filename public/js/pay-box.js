// What the customer is about to pay, the terms that apply, and their agreement to them.
import { html, state, api, busy, aed } from './core.js';
import { termsFor, TERMS_VERSION } from './pricing.js';

const EXPRESS = 'Express delivery';

export function payBox(order) {
  const pay = order.payment;
  const { lines } = order.details;
  const product = order.kind === 'product';
  const express = lines.find((l) => l.label === EXPRESS)?.amount || 0;
  // The first line is the package or product itself; everything else is an addition to it.
  const subtotal = lines[0]?.label === EXPRESS ? 0 : lines[0]?.amount || 0;
  const rows = pay.paid ? [
    ['Order total', order.total], ['Already paid', pay.paid], ['Amount payable now', pay.due, true],
  ] : product ? [['Amount payable now', pay.due, true]]
    : pay.express ? [
      ['Package or product', subtotal], ['Additional services and discounts', order.total - subtotal - express],
      ['Express delivery surcharge', express], ['Total order amount', order.total],
      ['Required 100% upfront payment', pay.due, true], ['Remaining balance', 0],
    ] : [
      ['Approved order total', order.total], ['Initial 50% payment', pay.deposit],
      ['Remaining 50% balance', order.total - pay.deposit], ['Amount payable now', pay.due, true],
    ];
  const button = pay.paid ? 'Pay Remaining Balance' : product ? 'Pay in Full' : pay.express ? 'Pay in Full & Confirm Order' : 'Pay 50% & Confirm Order';
  return html`
    <form class="pay-box" data-pay="${order.id}">
      <dl>${rows.map(([label, amount, now]) => html`<div class="${now ? 'is-now' : ''}"><dt>${label}</dt><dd>${aed(amount)}</dd></div>`)}</dl>
      <label class="pay-accept"><input type="checkbox" required> <span>${termsFor(order.kind, pay)}</span></label>
      ${state.site.refundPolicy && html`<p class="pay-policy">${state.site.refundPolicy}</p>`}
      <button class="btn">${button}</button>
    </form>`;
}

export function bindPayBoxes(root) {
  root.querySelectorAll('form[data-pay]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(form.querySelector('button'), async () => {
      const { url } = await api(`/orders/${form.dataset.pay}/pay`, { method: 'POST', body: { accept: true, version: TERMS_VERSION } });
      location.assign(url);
    });
  }));
}
