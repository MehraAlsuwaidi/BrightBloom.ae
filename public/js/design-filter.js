// All / Videos / Images on the Designs page: the glass bubble moves to the choice and the cards rearrange.
import { gsap, Flip, ScrollTrigger } from './vendor/gsap.js';
import { reducedMotion } from './core.js';
import { attachBubble } from './bubble.js';

gsap.registerPlugin(Flip);

/** Wires the filter buttons inside `section`. Returns a function that undoes it. */
export function designFilter(section) {
  const group = section.querySelector('.chips');
  const list = section.querySelector('.products');
  if (!group || !list) return () => {};
  const chips = [...group.querySelectorAll('[data-filter]')];
  const cards = [...list.querySelectorAll('.product')];

  // The same glass bubble as the menu: it follows the pointer and rests on the chosen filter.
  const bubble = attachBubble(group, 'design-filter', '[data-filter]', (row) => row.querySelector('[aria-pressed=true]'));

  // First the cards that are going fade where they stand, then the others glide into place.
  let leave;
  let flip;
  let grow;
  let enter;
  const stop = () => { leave?.kill(); flip?.kill(); grow?.kill(); enter?.kill(); };
  const shown = (card) => !card.classList.contains('is-out');
  function settle() {
    gsap.set(list, { clearProps: 'height' });
    gsap.set(cards, { clearProps: 'opacity,transform,transition' });
    ScrollTrigger.refresh(); // the page is a new height
  }

  function choose(chip) {
    if (chip.getAttribute('aria-pressed') === 'true') return;
    chips.forEach((c) => c.setAttribute('aria-pressed', c === chip));
    bubble.settle();
    const wanted = (card) => chip.dataset.filter === 'all' || card.dataset.kind === chip.dataset.filter;
    const filter = () => cards.forEach((card) => card.classList.toggle('is-out', !wanted(card)));
    if (reducedMotion()) { filter(); ScrollTrigger.refresh(); return; }

    stop();
    gsap.killTweensOf(cards); // including an entrance still waiting or under way
    gsap.set(cards, { transition: 'none' });

    const swap = () => {
      const stayers = cards.filter((card) => shown(card) && wanted(card));
      const newcomers = cards.filter((card) => !shown(card) && wanted(card));
      const state = Flip.getState(stayers);
      const from = list.offsetHeight;
      gsap.set(list, { clearProps: 'height' });
      filter();
      gsap.set(cards.filter((card) => !wanted(card)), { clearProps: 'opacity,transform' });
      gsap.set(newcomers, { opacity: 0, scale: 0.92, x: 0, y: 28 });
      const to = list.offsetHeight;
      // The list changes height along with the cards, so nothing below it jumps.
      grow = gsap.fromTo(list, { height: from }, { height: to, duration: 0.65, ease: 'power3.inOut', onComplete: settle });
      flip = Flip.from(state, { duration: 0.65, ease: 'power3.inOut' });
      enter = gsap.to(newcomers, { opacity: 1, scale: 1, y: 0, duration: 0.6, delay: 0.12, ease: 'power3.out', stagger: 0.08 });
      if (newcomers.length) enter.eventCallback('onComplete', settle);
    };

    const going = cards.filter((card) => shown(card) && !wanted(card));
    // Anything kept from a half finished switch comes back to full strength.
    leave = gsap.timeline({ onComplete: swap })
      .to(cards.filter((card) => shown(card) && wanted(card)), { opacity: 1, scale: 1, y: 0, duration: 0.25 }, 0)
      .to(going, { opacity: 0, scale: 0.92, duration: 0.25, ease: 'power2.in', stagger: 0.03 }, 0);
  }

  const clicks = chips.map((chip) => {
    const click = () => choose(chip);
    chip.addEventListener('click', click);
    return () => chip.removeEventListener('click', click);
  });
  return () => {
    clicks.forEach((off) => off());
    stop();
    gsap.killTweensOf(cards);
  };
}
