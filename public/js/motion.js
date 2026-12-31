// Page animations (GSAP). Everything here is skipped for visitors who ask for reduced motion.
import { gsap, ScrollTrigger } from './vendor/gsap.js';

gsap.registerPlugin(ScrollTrigger);

const CALM = '(prefers-reduced-motion: no-preference)';
const REVEAL = '.section > h2, .bento > *, .tile, .product, .faqs > *, .order-card, .plans > *, .notices > *';
// Hand the element back to the stylesheet afterwards, so hover effects keep working.
const RESET = 'opacity,transform,transition';

/**
 * Call `reveal` with each group of elements as they come into view, including any already there.
 * Scroll positions are not used: what is on screen when a page opens has not been "scrolled to",
 * and a short page cannot be scrolled at all. Returns a function that stops watching.
 */
function whenSeen(elements, reveal) {
  const observer = new IntersectionObserver((entries) => {
    const seen = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    seen.forEach((el) => observer.unobserve(el));
    if (seen.length) reveal(seen);
  });
  elements.forEach((el) => observer.observe(el));
  return () => observer.disconnect();
}

/** The storybook section: the words, the artwork and then the cards arrive as they scroll into view. */
function animateStory(story) {
  const find = (select) => story.querySelectorAll(select);
  const intro = story.querySelector('.story-intro');
  const cards = find('.offer');
  const words = gsap.timeline({ defaults: { ease: 'power3.out' }, paused: true })
    .from(find('.story-logo'), { opacity: 0, duration: 1 })
    .from(find('.divider'), { scaleX: 0, duration: 0.8 }, '-=0.6')
    .from(find('.line > span'), { yPercent: 105, duration: 0.8, stagger: 0.14 }, '-=0.5')
    .from(find('.story-copy p'), { opacity: 0, y: 18, duration: 0.7, stagger: 0.14 }, '-=0.45');
  const picture = gsap.from(find('.story-art-in'), { opacity: 0, scale: 0.97, duration: 1.4, ease: 'power2.out', paused: true });
  // A slight drift. The whole picture and its soft edges move together, so nothing is cut off.
  gsap.fromTo(find('.story-art'), { y: -12 }, { y: 12, ease: 'none', scrollTrigger: { trigger: intro, start: 'top bottom', end: 'bottom top', scrub: true } });

  gsap.set(cards, { transition: 'none' });
  const arrive = gsap.from(cards, { opacity: 0, y: 36, duration: 0.8, ease: 'power3.out', stagger: 0.12, clearProps: RESET, paused: true });
  const stopWords = whenSeen([intro], () => { words.play(); picture.play(); });
  const stopCards = whenSeen([story.querySelector('.offers')], () => arrive.play());

  // Tabbing into the section shows everything at once.
  const showAll = () => { words.progress(1); picture.progress(1); arrive.progress(1); };
  story.addEventListener('focusin', showAll);
  return () => {
    stopWords();
    stopCards();
    story.removeEventListener('focusin', showAll);
  };
}

/** Recent Work: the heading unfolds, then the cards arrive from the middle outwards. */
function animateGallery(section) {
  const find = (select) => section.querySelectorAll(select);
  const head = gsap.timeline({ defaults: { ease: 'power3.out' }, paused: true })
    .from(find('.gallery-head .divider'), { scaleX: 0, duration: 0.8 })
    .from(find('.gallery-head .line > span'), { yPercent: 105, duration: 0.8 }, '-=0.5')
    .from(find('.gallery-head p'), { opacity: 0, y: 16, duration: 0.6 }, '-=0.5');
  const stops = [whenSeen([section.querySelector('.gallery-head')], () => head.play())];

  const stage = section.querySelector('.flow-stage');
  let arrive;
  if (stage) {
    const first = stage.querySelector('.is-active');
    const all = gsap.utils.toArray(stage.children);
    const away = (card) => { const d = Math.abs(all.indexOf(card) - all.indexOf(first)); return Math.min(d, all.length - d); };
    const faces = [...all].sort((a, b) => away(a) - away(b)).map((card) => card.firstElementChild);
    gsap.set(faces, { transition: 'none' });
    arrive = gsap.from(faces, { opacity: 0, y: 48, duration: 0.8, ease: 'power3.out', stagger: 0.08, clearProps: RESET, paused: true });
    stops.push(whenSeen([stage], () => arrive.play()));
  }

  const showAll = () => { head.progress(1); arrive?.progress(1); };
  section.addEventListener('focusin', showAll);
  return () => {
    stops.forEach((stop) => stop());
    section.removeEventListener('focusin', showAll);
  };
}

/** Animate a freshly drawn page. Returns a function that undoes it all. */
export function animatePage(view) {
  const mm = gsap.matchMedia();
  mm.add(CALM, () => {
    const story = view.querySelector('.story');
    const endStory = story ? animateStory(story) : undefined;
    const showcase = view.querySelector('.gallery');
    const endGallery = showcase ? animateGallery(showcase) : undefined;
    const end = () => { endStory?.(); endGallery?.(); };

    const items = gsap.utils.toArray(view.querySelectorAll(REVEAL));
    if (!items.length) return end;
    // Opacity rather than visibility, so keyboard users can still reach what has not appeared yet.
    gsap.set(items, { opacity: 0, y: 32, transition: 'none' });
    const show = (batch) => gsap.to(batch, {
      opacity: 1, y: 0, duration: 0.7, ease: 'power3.out', stagger: 0.08, overwrite: true, clearProps: RESET,
    });
    const stop = whenSeen(items, show);
    const showAll = () => {
      stop();
      gsap.killTweensOf(items);
      gsap.set(items, { clearProps: RESET });
    };
    // Filtering moves cards around and tabbing jumps to them: show everything straight away.
    const onClick = (e) => { if (e.target.closest('[data-filter]')) showAll(); };
    view.addEventListener('click', onClick);
    view.addEventListener('focusin', showAll, { once: true });
    return () => {
      end();
      stop();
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
