// "Bloom to Life": the screen shown while the app starts. The markup is in server/index.html so that
// it is there before any script; this brings it to life and takes it away. It plays once per full
// load, never between pages. The flower is the one picture throughout, uncovered through a mask.
import { gsap } from './vendor/gsap.js';
import { startSparkles } from './sparkles.js';

const screen = document.getElementById('loader');
const root = document.documentElement;
// How far each part of starting up takes us, out of 100.
const STEPS = { app: 20, data: 40, page: 15, fonts: 10, images: 15 };
const GIVE_UP = 9000;

let reached = 0;
let over = false;
let api = { step() {}, done() {} };

if (screen) api = start();
export const loader = api;

function start() {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const find = (select) => screen.querySelector(select);
  const flower = find('.bl-flower');
  const percent = find('.bl-percent');
  const behind = ['#smooth-wrapper', '.skip', '#whatsapp'].map((s) => document.querySelector(s)).filter(Boolean);
  root.classList.add('loading');
  behind.forEach((el) => { el.inert = true; });

  const bloom = gsap.timeline({ paused: true, defaults: { ease: 'sine.inOut' } });
  if (!calm) {
    bloom
      // The stem rises from the sparkle at its foot.
      .fromTo(find('.bl-stem'), { attr: { y: 424, height: 0 } }, { attr: { y: 260, height: 164 }, duration: 20 }, 0)
      // Each leaf opens from where it joins the stem towards its tip.
      .fromTo(screen.querySelectorAll('.bl-leaf'), { attr: { r: 0 } }, { attr: { r: 190 }, duration: 20, stagger: 2 }, 20)
      // The petals open from the heart of the rose outwards.
      .fromTo(find('.bl-petals'), { attr: { r: 0 } }, { attr: { r: 215 }, duration: 35, ease: 'power2.inOut' }, 40)
      .fromTo(flower, { scale: 0.95 }, { scale: 1, duration: 55, ease: 'power2.inOut' }, 20)
      .fromTo(screen.querySelectorAll('.bl-star'), { opacity: 0, attr: { r: 6 } }, { opacity: 1, attr: { r: (i, el) => Number(el.dataset.r) }, duration: 8, stagger: 3.5, ease: 'back.out(1.4)' }, 75)
      .fromTo(find('.bl-shine'), { backgroundPosition: '130% 0' }, { backgroundPosition: '-30% 0', duration: 22, ease: 'power2.inOut' }, 76)
      .to(find('.bl-spark'), { opacity: 0, scale: 0.4, duration: 14 }, 80);
    bloom.to({}, { duration: 0 }, 100);
  }
  flower.classList.add('is-ready');

  const shown = { n: 0 };
  let filling;
  const draw = () => {
    if (!calm) bloom.progress(shown.n / 100);
    percent.textContent = `${Math.round(shown.n)}%`;
  };
  const fill = (to, duration, onComplete) => {
    filling?.kill();
    filling = gsap.to(shown, { n: to, duration, ease: 'power1.inOut', onUpdate: draw, onComplete });
  };
  const dust = calm ? { stop() {}, scatter() {} } : startDust(find('canvas'), flower, () => shown.n / 100);

  function leave() {
    screen.style.animation = 'none';
    const remove = () => {
      dust.stop();
      bloom.kill();
      gsap.killTweensOf([screen, flower, shown]);
      screen.remove();
    };
    // The page is usable as soon as the screen starts to clear.
    const open = () => {
      root.classList.remove('loading');
      behind.forEach((el) => { el.inert = false; });
      screen.style.pointerEvents = 'none';
      dispatchEvent(new Event('bb:ready'));
    };
    if (calm) { open(); gsap.to(screen, { opacity: 0, duration: 0.35, onComplete: remove }); return; }
    // Everything is uncovered, so the mask comes off and the picture is exactly the original.
    find('.bl-art').removeAttribute('mask');
    gsap.timeline({ onComplete: remove })
      .to(flower, { scale: 1.045, duration: 0.22, ease: 'sine.inOut', yoyo: true, repeat: 1 })
      .add(() => { dust.scatter(); open(); }, 0.3)
      .to(screen, { opacity: 0, duration: 0.55, ease: 'power2.inOut' }, 0.36);
  }

  function done() {
    if (over) return;
    over = true;
    clearTimeout(timer);
    // What is left of the bloom is hurried along: the faster the load, the shorter the wait.
    fill(100, 0.25 + 0.5 * (1 - shown.n / 100), leave);
  }
  // Nobody is left looking at this screen if something never answers.
  const timer = setTimeout(done, GIVE_UP);

  return {
    step(name) {
      if (over) return;
      reached = Math.min(100, reached + (STEPS[name] || 0));
      STEPS[name] = 0;
      fill(Math.min(reached, 96), 0.6);
    },
    done,
  };
}

/** A little champagne dust rising round the flower, thicker as it nears full bloom. */
function startDust(canvas, flower, progress) {
  return startSparkles(canvas, {
    count: innerWidth < 768 ? 18 : 36,
    share: () => 0.3 + 0.7 * progress(),
    area: (width, height) => ({ x: width / 2, y: height / 2, rx: flower.offsetWidth * 0.95, ry: flower.offsetWidth * 0.8 }),
  });
}
