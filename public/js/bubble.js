// The glass bubble behind the menu links. It slides to the link under the pointer, stretching on the way.
import { gsap } from './vendor/gsap.js';
import { reducedMotion } from './core.js';

let edges = null; // where the bubble is, kept when the header is redrawn
let bubble = null;
let links = null;
let size = '';

const resting = () => links.querySelector('a[aria-current]');
const box = (a) => ({ l: a.offsetLeft, t: a.offsetTop, r: a.offsetLeft + a.offsetWidth, b: a.offsetTop + a.offsetHeight });

function draw(target) {
  const w = edges.r - edges.l;
  const h = edges.b - edges.t;
  // While stretched along one direction, it thins a little in the other, like liquid.
  const wide = target ? Math.max(0, w / (target.r - target.l) - 1) : 0;
  const tall = target ? Math.max(0, h / (target.b - target.t) - 1) : 0;
  gsap.set(bubble, {
    x: edges.l, y: edges.t, width: w, height: h, autoAlpha: 1,
    scaleY: 1 - Math.min(wide * 0.3, 0.18), scaleX: 1 - Math.min(tall * 0.3, 0.1),
  });
}

function moveTo(a, instant = false) {
  if (!a || !a.offsetWidth) return; // nothing to point at, or the menu is closed
  const to = box(a);
  gsap.killTweensOf(edges || {});
  if (!edges || instant || reducedMotion()) {
    edges = to;
    draw(to);
    return;
  }
  // The leading edge arrives first and the trailing edge follows: that is the morph.
  const lead = { duration: 0.32, ease: 'power3.out', onUpdate: () => draw(to) };
  const trail = { duration: 0.6, ease: 'back.out(1.6)', onUpdate: () => draw(to) };
  const right = to.l > edges.l;
  const down = to.t > edges.t;
  gsap.to(edges, { r: to.r, ...(right ? lead : trail) });
  gsap.to(edges, { l: to.l, ...(right ? trail : lead) });
  gsap.to(edges, { b: to.b, ...(down ? lead : trail) });
  gsap.to(edges, { t: to.t, ...(down ? trail : lead) });
}

// Follows the menu when it opens, the window changes or the fonts arrive.
const watch = new ResizeObserver(() => {
  const now = `${links.offsetWidth}x${links.offsetHeight}`;
  if (now === size) return;
  size = now;
  moveTo(resting(), true);
});

/** Call each time the menu is redrawn. */
export function attachBubble(menu) {
  links = menu;
  bubble = document.createElement('span');
  bubble.className = 'bubble';
  bubble.setAttribute('aria-hidden', 'true');
  links.prepend(bubble);
  size = `${links.offsetWidth}x${links.offsetHeight}`;
  watch.disconnect();
  watch.observe(links);
  if (edges && links.offsetWidth) draw();
  moveTo(resting());

  for (const [enter, leave] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
    menu.addEventListener(enter, (e) => moveTo(e.target.closest('a')));
    menu.addEventListener(leave, (e) => { if (!menu.contains(e.relatedTarget)) moveTo(resting()); });
  }
}
