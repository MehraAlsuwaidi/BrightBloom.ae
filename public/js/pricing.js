// Every price is in whole AED. The admin can change them under Settings.
export const DEFAULT_PRICES = {
  package1: 650,       // Essential: video, 2 characters, standard logo
  package2: 750,       // Signature: the same with a digital card
  package3: 950,       // Luxury: video, 2 characters, custom logo design, digital card
  customBase: 650,     // your own package: personalised video with 2 characters
  extraCharacter: 200, // each character after the second
  customLogo: 250,
  image: 150,          // digital card
  express: 250,        // delivery sooner than the usual 30 days
};

export const INCLUDED_CHARACTERS = 2;
export const MAX_CHARACTERS = 10;

// Days from today: the soonest we take, where the usual delivery starts, and the latest.
export const DELIVERY = { min: 14, standard: 30, max: 60 };

/** The date that many days from today in the UAE, as YYYY-MM-DD. */
export const dateAhead = (days) => new Date(Date.now() + (4 + days * 24) * 3_600_000).toISOString().slice(0, 10);

/** YYYY-MM-DD as customers read it, DD-MM-YYYY. */
export const showDate = (iso) => String(iso || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');

// ---------- Paying for a custom order ----------
// Half on approval to confirm it, the rest before download. Express work is paid in full on approval.

export const depositFor = (total, express) => (express ? total : Math.ceil(total / 2));
// Change the version when any wording changes: each customer's acceptance is recorded against it.
export const TERMS_VERSION = '2027-01-02';
export const TERMS = {
  standard: 'A non-refundable 50% upfront payment is required to confirm your order and begin production. The remaining 50% is payable upon completion of your design, before your final digital files become available for download.',
  express: 'Express orders require 100% upfront payment upon approval, including the express delivery surcharge. Your order will only be confirmed once full payment has been received.',
  balance: 'The remaining balance is payable before your final digital files become available for download.',
  product: 'Full payment is required before your digital files can be downloaded.',
};
export const paymentTerms = (total, express) => (express ? TERMS.express : TERMS.standard);
/** The wording that goes with the payment now being asked for. */
export const termsFor = (kind, pay) => (kind === 'product' ? TERMS.product : pay.paid ? TERMS.balance : pay.express ? TERMS.express : TERMS.standard);

/** Where an order stands with money: what has come in, what is left and what can be paid now. */
export function paymentPlan(order, express) {
  const paid = order.payment_status === 'paid' ? order.total : order.paid || 0;
  const full = express || order.kind === 'product';
  const deposit = full ? order.total : depositFor(order.total, false);
  let due = 0;
  if (order.status === 'completed') due = order.total - paid;
  else if (order.status === 'approved') due = Math.max(0, deposit - paid);
  return { express, full, paid, deposit, remaining: order.total - paid, due };
}

/** Why this delivery date cannot be taken, or '' if it can. */
export function deliveryProblem(date) {
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date || '') && !Number.isNaN(Date.parse(date))
    && new Date(date).toISOString().startsWith(date);
  if (!real) return 'Choose your delivery date.';
  if (date < dateAhead(DELIVERY.min)) return `The earliest delivery date is ${DELIVERY.min} days from today.`;
  if (date > dateAhead(DELIVERY.max)) return `Choose a date no more than ${DELIVERY.max} days from today.`;
  return '';
}

export const isExpress = (date) => !deliveryProblem(date) && date < dateAhead(DELIVERY.standard);

export const PLANS = {
  package1: 'Essential',
  package2: 'Signature',
  package3: 'Luxury',
  custom: 'Custom',
};

/** What Luxury costs less than buying its services one by one. */
export const luxurySaving = (p) => Math.max(0, p.customBase + p.image + p.customLogo - p.package3);

/** The one place an order total is worked out. The browser and the server both use it. */
export function quote(selection, prices) {
  const { plan, logo = 'normal', image = false } = selection;
  if (!Object.hasOwn(PLANS, plan)) throw new Error('Choose a package or Custom.');
  // Every package has a video. In your own package it can be left out.
  const video = plan !== 'custom' || selection.video !== false;
  const characters = Number(selection.characters);
  if (video && (!Number.isInteger(characters) || characters < 1 || characters > MAX_CHARACTERS)) {
    throw new Error(`Characters must be between 1 and ${MAX_CHARACTERS}.`);
  }

  const lines = [];
  const add = (label, amount) => lines.push({ label, amount });

  if (plan === 'package1') add('Essential: video, 2 characters, standard logo', prices.package1);
  if (plan === 'package2') add('Signature: video, 2 characters, standard logo, standard digital card', prices.package2);
  if (plan === 'package3') add('Luxury: video, 2 characters, custom logo design, custom digital card', prices.package3);
  if (plan === 'custom' && video) add('Personalised video, up to 2 characters', prices.customBase);

  const extra = video ? Math.max(0, characters - INCLUDED_CHARACTERS) : 0;
  if (extra) add(`Extra characters × ${extra}`, extra * prices.extraCharacter);

  if (plan === 'custom') {
    if (logo === 'custom') add('Custom logo', prices.customLogo);
    else if (logo === 'normal' && video) add('Standard logo', 0);
    if (image === true) add('Custom digital card', prices.image);
    if (!lines.length) throw new Error('Choose at least one service.');
  }
  if (isExpress(selection.neededBy)) add('Express delivery', prices.express);

  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0) };
}
