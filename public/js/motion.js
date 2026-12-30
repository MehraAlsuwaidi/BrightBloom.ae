// Page animations (GSAP). Everything here is skipped for visitors who ask for reduced motion.
import { gsap, ScrollTrigger } from './vendor/gsap.js';

gsap.registerPlugin(ScrollTrigger);

const CALM = '(prefers-reduced-motion: no-preference)';
const REVEAL = '.section > h2, .bento > *, .tile, .product, .faqs > *, .order-card, .plans > *, .notices > *';
// Hand the element back to the stylesheet afterwards, so hover effects keep working.
const RESET = 'opacity,transform,transition';

/** Animate a freshly drawn page. Returns a function that undoes it all. */
export function animatePage(view) {
  const mm = gsap.matchMedia();
  mm.add(CALM, () => {
    const hero = view.querySelectorAll('.hero .giant, .hero-text p, .hero-text .btn, .hero-controls > *');
    if (hero.length) {
      gsap.set(hero, { transition: 'none' });
      gsap.from(hero, { y: 28, opacity: 0, duration: 0.8, ease: 'power3.out', stagger: 0.07, clearProps: RESET });
    }

    const items = gsap.utils.toArray(view.querySelectorAll(REVEAL));
    if (!items.length) return undefined;
    // Opacity rather than visibility, so keyboard users can still reach what has not appeared yet.
    gsap.set(items, { opacity: 0, y: 32, transition: 'none' });
    const show = (batch) => gsap.to(batch, {
      opacity: 1, y: 0, duration: 0.7, ease: 'power3.out', stagger: 0.08, overwrite: true, clearProps: RESET,
    });
    const triggers = ScrollTrigger.batch(items, { start: 'clamp(top 94%)', once: true, onEnter: show });
    const showAll = () => {
      triggers.forEach((t) => t.kill());
      gsap.killTweensOf(items);
      gsap.set(items, { clearProps: RESET });
    };
    // Filtering moves cards around and tabbing jumps to them: show everything straight away.
    const onClick = (e) => { if (e.target.closest('[data-filter]')) showAll(); };
    view.addEventListener('click', onClick);
    view.addEventListener('focusin', showAll, { once: true });
    return () => {
      view.removeEventListener('click', onClick);
      view.removeEventListener('focusin', showAll);
    };
  });
  return () => mm.revert();
}

/** Count a price from the amount on screen to the new one. */
export function countTo(el, value, format) {
  const from = Number(el.dataset.value ?? value);
  el.dataset.value = value;
  el.gsapCount?.kill();
  if (from === value || !matchMedia(CALM).matches) {
    el.textContent = format(value);
    return;
  }
  const amount = { n: from };
  el.gsapCount = gsap.to(amount, {
    n: value, duration: 0.45, ease: 'power2.out',
    onUpdate: () => { el.textContent = format(Math.round(amount.n)); },
  });
}
