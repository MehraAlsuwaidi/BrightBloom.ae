// The glass bubble behind a row of buttons. It slides to the one under the pointer, stretching on the way.
import { gsap } from './vendor/gsap.js';
import { reducedMotion } from './core.js';

const places = new Map(); // where each row's bubble is, kept when the header is redrawn

/**
 * Give a row a bubble. `items` selects what it can sit on, and `resting(row)` picks the one it
 * returns to when the pointer leaves. Call again each time the row is redrawn.
 */
export function attachBubble(row, name, items, resting) {
  const bubble = document.createElement('span');
  bubble.className = 'bubble';
  bubble.setAttribute('aria-hidden', 'true');
  row.prepend(bubble);
  let edges = places.get(name);
  let size = `${row.offsetWidth}x${row.offsetHeight}`;

  const box = (el) => ({ l: el.offsetLeft, t: el.offsetTop, r: el.offsetLeft + el.offsetWidth, b: el.offsetTop + el.offsetHeight });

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

  function moveTo(el, instant = false) {
    if (!el || !el.offsetWidth) return; // nothing to point at, or the menu is closed
    const to = box(el);
    if (edges) gsap.killTweensOf(edges);
    if (!edges || instant || reducedMotion()) {
      edges = to;
      places.set(name, edges);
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

  const settle = () => moveTo(resting(row));

  // Follows the row when a menu opens, the window changes or the fonts arrive.
  new ResizeObserver(() => {
    const now = `${row.offsetWidth}x${row.offsetHeight}`;
    if (now === size) return;
    size = now;
    moveTo(resting(row), true);
  }).observe(row);

  if (edges && row.offsetWidth) draw();
  settle();

  for (const [enter, leave] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
    row.addEventListener(enter, (e) => moveTo(e.target.closest(items)));
    row.addEventListener(leave, (e) => { if (!row.contains(e.relatedTarget)) settle(); });
  }
  return { moveTo, settle };
}
