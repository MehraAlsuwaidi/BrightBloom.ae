// Ziina payment intents: https://docs.ziina.com/api-reference/payment-intent
import crypto from 'node:crypto';
import { HttpError } from './auth.js';

const BASE = 'https://api-v2.ziina.com/api';

export function createZiina(db, config) {
  async function call(path, options = {}) {
    const response = await fetch(BASE + path, {
      ...options,
      headers: { authorization: `Bearer ${config.ziinaKey}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      console.error('Ziina error', response.status, await response.text().catch(() => ''));
      throw new HttpError(502, 'The payment service did not respond. Try again in a moment.');
    }
    return response.json();
  }

  const mode = config.ziinaKey ? 'live' : config.demo ? 'demo' : 'off';

  return {
    mode,
    async create({ amountAed, message, returnUrl }) {
      const amount = amountAed * 100; // Ziina takes fils.
      if (mode === 'demo') {
        const id = `demo_${crypto.randomBytes(12).toString('hex')}`;
        return { id, amount, redirect_url: `/demo-pay/${id}` };
      }
      if (mode === 'off') throw new HttpError(503, 'Online payment is not set up yet. Contact us on WhatsApp.');
      const intent = await call('/payment_intent', {
        method: 'POST',
        body: JSON.stringify({
          amount,
          currency_code: 'AED',
          message,
          success_url: returnUrl,
          cancel_url: returnUrl,
          failure_url: returnUrl,
          test: config.ziinaTest,
        }),
      });
      return { id: intent.id, amount, redirect_url: intent.redirect_url };
    },
    /** Returns Ziina's own record. Payment is never taken on the browser's word. */
    async get(id) {
      if (mode === 'demo') return null;
      return call(`/payment_intent/${encodeURIComponent(id)}`);
    },
  };
}
