// Smooth scrolling (GSAP ScrollSmoother). Not used when the visitor asks for reduced motion.
import { gsap, ScrollTrigger, ScrollSmoother } from './vendor/gsap.js';

gsap.registerPlugin(ScrollTrigger, ScrollSmoother);

let smoother = null;

// CSS "position: sticky" does not work inside the moving content, so these are held in place here.
const STUCK = [
  { select: '#header', top: 10 },
  { select: '.osum', top: 92, media: '(min-width: 1024px)' },
];
const offsets = new WeakMap();

function holdSticky() {
  for (const rule of STUCK) {
    if (rule.media && !matchMedia(rule.media).matches) continue;
    const el = document.querySelector(rule.select);
    if (!el) continue;
    const before = offsets.get(el) || 0;
    const box = el.getBoundingClientRect();
    const parent = el.parentElement.getBoundingClientRect();
    const natural = box.top - before; // where it would be if it did not stick
    let y;
    if (rule.top !== undefined) {
      y = Math.max(0, Math.min(rule.top, parent.bottom - box.height) - natural);
    } else {
      y = Math.min(0, Math.max(innerHeight - rule.bottom - box.height, parent.top) - natural);
    }
    if (Math.abs(y - before) > 0.1) {
      offsets.set(el, y);
      gsap.set(el, { y });
    }
  }
}

/** Call once, before any other ScrollTrigger is created. */
let media = null;
export function startSmoothScroll() {
  if (media) return;
  media = gsap.matchMedia();
  media.add('(prefers-reduced-motion: no-preference)', () => {
    document.documentElement.classList.add('smooth');
    smoother = ScrollSmoother.create({
      wrapper: '#smooth-wrapper',
      content: '#smooth-content',
      smooth: 1.5,
      effects: true,
      smoothTouch: 0.1,
      // Lets menus, tables and text boxes keep scrolling on their own.
      normalizeScroll: { allowNestedScroll: true },
    });
    gsap.ticker.add(holdSticky);
    return () => {
      gsap.ticker.remove(holdSticky);
      STUCK.forEach(({ select }) => {
        const el = document.querySelector(select);
        if (el) { offsets.delete(el); gsap.set(el, { clearProps: 'transform' }); }
      });
      smoother = null;
      document.documentElement.classList.remove('smooth');
    };
  });
}

/** The admin workspace scrolls like any other tool, so the gliding is taken away there. */
export function stopSmoothScroll() {
  media?.revert();
  media = null;
}

/** Jump to the top, for a new page. */
export function jumpToTop() {
  if (smoother) smoother.scrollTop(0);
  else scrollTo({ top: 0 });
}

/** Glide to the top or to an element, leaving room for the header. */
export function glideTo(target) {
  if (!smoother) {
    if (target) target.scrollIntoView();
    else scrollTo({ top: 0 });
    return;
  }
  // Its own tween, so the glide is just as gentle on phones, where touch smoothing is very light.
  const tween = gsap.to(smoother, {
    scrollTop: target ? smoother.offset(target, 'top 80px') : 0,
    duration: 1.1, ease: 'power3.inOut', overwrite: true,
  });
  // The visitor's own scrolling takes over at once.
  for (const type of ['wheel', 'touchstart']) addEventListener(type, () => tween.kill(), { once: true, passive: true });
}

/** How far down the page the visitor is, and a way to put them back there. */
export const scrollPosition = () => (smoother ? smoother.scrollTop() : scrollY);
export function restoreScroll(y) {
  if (Math.abs(scrollPosition() - y) < 1) return;
  if (smoother) smoother.scrollTop(y);
  else scrollTo({ top: y, behavior: 'instant' });
}

/** Stop the page moving while a popup is open. */
export function holdScroll(held) {
  smoother?.paused(held);
}
