// Every price is in whole AED. The admin can change them under Settings.
export const DEFAULT_PRICES = {
  package1: 650,       // Essential: video, 2 characters, standard logo
  package2: 750,       // Signature: the same with a digital card
  package3: 950,       // Luxury: video, 2 characters, custom logo design, digital card
  customBase: 650,     // your own package: personalised video with 2 characters
  extraCharacter: 200, // each character after the second
  customLogo: 250,
  image: 150,          // digital card
};

export const INCLUDED_CHARACTERS = 2;
export const MAX_CHARACTERS = 10;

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
  if (plan === 'package3') add('Luxury: video, 2 characters, custom logo design, standard digital card', prices.package3);
  if (plan === 'custom' && video) add('Personalised video, up to 2 characters', prices.customBase);

  const extra = video ? Math.max(0, characters - INCLUDED_CHARACTERS) : 0;
  if (extra) add(`Extra characters × ${extra}`, extra * prices.extraCharacter);

  if (plan === 'custom') {
    if (logo === 'custom') add('Custom logo', prices.customLogo);
    else if (logo === 'normal' && video) add('Standard logo', 0);
    if (image === true) add('Personalised digital card', prices.image);
    if (!lines.length) throw new Error('Choose at least one service.');
  }

  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0) };
}
