// Every price is in whole AED. The admin can change them under Settings.
export const DEFAULT_PRICES = {
  package1: 650,       // video + 2 characters + normal logo
  package2: 750,       // video + 2 characters + normal logo + image
  customBase: 650,     // video + 2 characters
  extraCharacter: 150, // each character after the second
  customLogo: 200,
  image: 150,
};

export const INCLUDED_CHARACTERS = 2;
export const MAX_CHARACTERS = 10;

export const PLANS = {
  package1: 'Package 1',
  package2: 'Package 2',
  custom: 'Custom',
};

/** The one place an order total is worked out. The browser and the server both use it. */
export function quote(selection, prices) {
  const { plan, logo = 'normal', image = false } = selection;
  if (!Object.hasOwn(PLANS, plan)) throw new Error('Choose a package or Custom.');
  const characters = Number(selection.characters);
  if (!Number.isInteger(characters) || characters < 1 || characters > MAX_CHARACTERS) {
    throw new Error(`Characters must be between 1 and ${MAX_CHARACTERS}.`);
  }

  const lines = [];
  const add = (label, amount) => lines.push({ label, amount });

  if (plan === 'package1') add('Package 1: video, 2 characters, normal logo', prices.package1);
  if (plan === 'package2') add('Package 2: video, 2 characters, normal logo, image', prices.package2);
  if (plan === 'custom') add('Video with up to 2 characters', prices.customBase);

  const extra = Math.max(0, characters - INCLUDED_CHARACTERS);
  if (extra) add(`Extra characters × ${extra}`, extra * prices.extraCharacter);

  if (plan === 'custom') {
    if (logo === 'custom') add('Custom logo', prices.customLogo);
    else if (logo === 'normal') add('Normal logo', 0);
    if (image === true) add('Image', prices.image);
  }

  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0) };
}
