// Every price is in whole AED. The admin can change them under Packages & Pricing.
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

// The three packages. The admin can change these under Packages & Pricing; their prices are above.
export const DEFAULT_PACKAGES = {
  package1: { name: 'Essential', description: '', items: ['Personalised video', '2 characters', 'Standard logo'],
    characters: 2, logo: 'normal', card: false, discount: 0, active: true, sort: 1 },
  package2: { name: 'Signature', description: '', items: ['Personalised video', '2 characters', 'Standard logo', 'Standard digital card'],
    characters: 2, logo: 'normal', card: true, discount: 0, active: true, sort: 2 },
  package3: { name: 'Luxury', description: '', items: ['Personalised video', '2 characters', 'Custom logo design', 'Custom digital card'],
    characters: 2, logo: 'custom', card: true, discount: 0, active: true, sort: 3 },
};
const LABELS = {
  package1: 'Essential: video, 2 characters, standard logo',
  package2: 'Signature: video, 2 characters, standard logo, standard digital card',
  package3: 'Luxury: video, 2 characters, custom logo design, custom digital card',
};
/** The line a package puts on an order. An unchanged package keeps the wording it has always had. */
function packageLabel(key, pkg) {
  const usual = DEFAULT_PACKAGES[key];
  return pkg.name === usual.name && pkg.items.join() === usual.items.join() ? LABELS[key] : `${pkg.name}: ${pkg.items.join(', ')}`;
}
/** Packages on sale, in the order they are shown, as [key, package] pairs. */
export const onSale = (packages = DEFAULT_PACKAGES) => Object.entries(packages).filter(([, p]) => p.active).sort((a, b) => a[1].sort - b[1].sort);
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
export function deliveryProblem(date, off) {
  if (off && isDayOff(date, off)) return 'We are not available on that date. Choose another day.';
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date || '') && !Number.isNaN(Date.parse(date))
    && new Date(date).toISOString().startsWith(date);
  if (!real) return 'Choose your delivery date.';
  if (date < dateAhead(DELIVERY.min)) return `The earliest delivery date is ${DELIVERY.min} days from today.`;
  if (date > dateAhead(DELIVERY.max)) return `Choose a date no more than ${DELIVERY.max} days from today.`;
  return '';
}

/** Days the studio has closed, set by the admin: single dates and days of the week (0 is Sunday). */
export const isDayOff = (date, off) => Boolean(off?.dates?.includes(date) || (date && off?.weekdays?.includes(new Date(`${date}T00:00:00Z`).getUTCDay())));
export const isExpress = (date) => !deliveryProblem(date) && date < dateAhead(DELIVERY.standard);

export const PLANS = {
  package1: 'Essential',
  package2: 'Signature',
  package3: 'Luxury',
  custom: 'Custom',
};

/** What Luxury costs less than buying its services one by one. */
export function luxurySaving(p, packages = DEFAULT_PACKAGES) {
  const pkg = packages.package3;
  // The comparison only holds while Luxury is exactly those three services.
  if (pkg.logo !== 'custom' || !pkg.card || pkg.characters !== INCLUDED_CHARACTERS) return 0;
  return Math.max(0, p.customBase + p.image + p.customLogo - (p.package3 - pkg.discount));
}

/** The one place an order total is worked out. The browser and the server both use it. */
export function quote(selection, prices, packages = DEFAULT_PACKAGES) {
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
  const pkg = plan === 'custom' ? null : packages[plan];
  if (pkg && !pkg.active) throw new Error('That package is not available.');
  const included = pkg?.characters ?? INCLUDED_CHARACTERS;

  if (pkg) {
    add(packageLabel(plan, pkg), prices[plan]);
    if (pkg.discount > 0) add('Package discount', -pkg.discount);
  }
  if (plan === 'custom' && video) add('Personalised video, up to 2 characters', prices.customBase);

  const extra = video ? Math.max(0, characters - included) : 0;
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
