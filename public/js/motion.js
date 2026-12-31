// Page animations (GSAP). Everything here is skipped for visitors who ask for reduced motion.
import { gsap, ScrollTrigger } from './vendor/gsap.js';

gsap.registerPlugin(ScrollTrigger);

const CALM = '(prefers-reduced-motion: no-preference)';
const REVEAL = '.section > h2, .tile, .product, .faqs > *, .order-card, .notices > *';
// Hand the element back to the stylesheet afterwards, so hover effects keep working.
const RESET = 'opacity,transform,transition';

/**
 * Call `reveal` with each group of elements as they come into view, including any already there.
 * Scroll positions are not used: what is on screen when a page opens has not been "scrolled to",
 * and a short page cannot be scrolled at all. Returns a function that stops watching.
 */
export function whenSeen(elements, reveal) {
  const observer = new IntersectionObserver((entries) => {
    const seen = entries.filter((e) => e.isIntersecting).map((e) => e.target);
    seen.forEach((el) => observer.unobserve(el));
    if (seen.length) reveal(seen);
  });
  const watch = () => elements.forEach((el) => observer.observe(el));
  // Nothing arrives behind the loading screen, where nobody would see it.
  if (document.documentElement.classList.contains('loading')) addEventListener('bb:ready', watch, { once: true });
  else watch();
  return () => { removeEventListener('bb:ready', watch); observer.disconnect(); };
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

/** A centred heading unfolds: the words rise, the divider opens, the line under it fades in. */
function unfoldHead(header) {
  const find = (select) => header.querySelectorAll(select);
  const head = gsap.timeline({ defaults: { ease: 'power3.out' }, paused: true })
    .from(find('.line > span'), { yPercent: 105, duration: 0.8 })
    .from(find('.divider'), { scaleX: 0, duration: 0.8 }, '-=0.5')
    .from(find('p'), { opacity: 0, y: 16, duration: 0.6 }, '-=0.5');
  return whenSeen([header], () => head.play());
}

/** Recent Work: the heading unfolds, then the cards arrive from the middle outwards. */
function animateGallery(section) {
  const find = (select) => section.querySelectorAll(select);
  const stops = [unfoldHead(section.querySelector('.gallery-head'))];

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

/** How to order: the heading unfolds, then the line is drawn from step to step, ending at the button. */
function animateHow(section) {
  const find = (select) => section.querySelectorAll(select);
  const head = gsap.timeline({ defaults: { ease: 'power3.out' }, paused: true })
    .from(find('.how-head .line > span'), { yPercent: 105, duration: 0.8 })
    .from(find('.how-head .divider'), { scaleX: 0, duration: 0.7 }, '-=0.5')
    .from(find('.how-head p'), { opacity: 0, y: 16, duration: 0.5 }, '-=0.4');

  const along = matchMedia('(max-width: 767px)').matches ? 'scaleY' : 'scaleX';
  const steps = [...find('.how-step')];
  const button = section.querySelector('.how-action');
  const journey = gsap.timeline({ defaults: { ease: 'power2.out' }, paused: true, delay: 0.2 });
  const parts = [...find('.how-mark, .how-text, .how-link i, .how-link svg'), button];
  steps.forEach((step) => {
    journey.from(step.querySelector('.how-mark'), { opacity: 0, scale: 0.85, duration: 0.45 })
      .from(step.querySelector('.how-text'), { opacity: 0, y: 12, duration: 0.4 }, '<0.1');
    const link = step.querySelector('.how-link');
    if (!link) return;
    const [first, second] = link.querySelectorAll('i');
    journey.from(first, { [along]: 0, duration: 0.22, ease: 'none' }, '-=0.2')
      .from(link.querySelector('svg'), { opacity: 0, scale: 0, rotation: -90, duration: 0.3, ease: 'back.out(2)' })
      .from(second, { [along]: 0, duration: 0.22, ease: 'none' }, '-=0.1');
  });
  journey.from(button, { opacity: 0, y: 14, duration: 0.45, clearProps: RESET }, '-=0.1');
  // Once told, the story leaves no inline styles behind, so hovering and resizing work as styled.
  journey.eventCallback('onComplete', () => gsap.set(parts, { clearProps: 'all' }));

  // The middle step is the cue: on a phone it means most of the line is on screen.
  const stops = [
    whenSeen([section.querySelector('.how-head')], () => head.play()),
    whenSeen([steps[1].querySelector('.how-mark')], () => journey.play()),
  ];
  const showAll = () => { head.progress(1); journey.progress(1); };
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
    const how = view.querySelector('.how');
    const endHow = how ? animateHow(how) : undefined;
    const premade = view.querySelector('.premade .how-head');
    const endPremade = premade ? unfoldHead(premade) : undefined;
    const end = () => { endStory?.(); endGallery?.(); endHow?.(); endPremade?.(); };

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
