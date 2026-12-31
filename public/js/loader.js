// "Bloom to Life": the screen shown while the app starts. The markup is in server/index.html so that
// it is there before any script; this brings it to life and takes it away. It plays once per full
// load, never between pages. The flower is the one picture throughout, uncovered through a mask.
import { gsap } from './vendor/gsap.js';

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
  const ink = canvas.getContext('2d');
  const tones = ['#C79C52', '#DDBA74', '#FFF8E8'];
  const star = new Path2D('M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z');
  const random = (a, b) => a + Math.random() * (b - a);
  const motes = Array.from({ length: innerWidth < 768 ? 18 : 36 }, () => ({
    x: random(-1, 1), y: random(-1, 1.1), size: random(1.5, 3.2), star: Math.random() < 0.18,
    rise: random(0.02, 0.09), sway: random(3, 9), period: random(4, 9), phase: random(0, 7),
    tone: tones[Math.floor(random(0, 3))], alpha: random(0.55, 0.95), vx: 0, vy: 0,
  }));
  let frame = 0;
  let last = 0;
  let clock = 0;
  let width = 0;
  let height = 0;
  let scattered = 0;

  function size() {
    width = innerWidth;
    height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    clock += dt;
    if (scattered) scattered += dt;
    ink.clearRect(0, 0, width, height);
    const reach = flower.offsetWidth;
    const count = Math.ceil(motes.length * (0.3 + 0.7 * progress()));
    for (const m of motes.slice(0, count)) {
      m.y -= m.rise * dt;
      if (m.y < -1.1) m.y = 1.1;
      if (scattered) {
        m.vx += m.x * 90 * dt;
        m.vy += (m.y - 0.3) * 70 * dt;
        m.x += (m.vx * dt) / reach;
        m.y += (m.vy * dt) / reach;
      }
      const x = width / 2 + m.x * reach * 0.95 + Math.sin((clock / m.period) * 6.283 + m.phase) * m.sway;
      const y = height / 2 + m.y * reach * 0.8;
      const twinkle = 0.55 + 0.45 * Math.sin(clock * (6.283 / m.period) * 2 + m.phase);
      ink.globalAlpha = Math.max(0, m.alpha * twinkle * Math.min(1, clock * 2) * (1 - scattered * 1.4));
      ink.fillStyle = m.tone;
      if (m.star) {
        const s = m.size * 3.4;
        ink.save();
        ink.translate(x - s / 2, y - s / 2);
        ink.scale(s / 24, s / 24);
        ink.fill(star);
        ink.restore();
      } else {
        ink.beginPath();
        ink.arc(x, y, m.size / 2, 0, 6.283);
        ink.fill();
      }
    }
    frame = requestAnimationFrame(tick);
  }

  size();
  addEventListener('resize', size);
  frame = requestAnimationFrame((now) => { last = now; tick(now); });
  return {
    scatter() { scattered = 0.001; },
    stop() {
      cancelAnimationFrame(frame);
      removeEventListener('resize', size);
    },
  };
}
