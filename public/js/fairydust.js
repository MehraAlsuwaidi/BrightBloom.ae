// Fairy dust over the sisters artwork: a transparent canvas of slow motes that shy away from the pointer
// and gather a little around the key and the door handle. The picture itself is never touched.
import { reducedMotion } from './core.js';

// Places on the artwork, as fractions of its width and height, so they hold at every screen size.
const ART = { width: 1774, height: 887 };
const KEY = { x: 0.733, y: 0.6 };
const HANDLE = { x: 0.888, y: 0.41 };
// Where the dust settles: around the sisters, the key and the door, with very little towards the words.
const CLOUDS = [
  { share: 0.28, x: 0.74, y: 0.6, rx: 0.14, ry: 0.27 }, // the sisters
  { share: 0.2, x: KEY.x, y: KEY.y, rx: 0.06, ry: 0.12 },
  { share: 0.34, x: 0.85, y: 0.34, rx: 0.12, ry: 0.3 }, // the door
  { share: 0.18, x: 0.73, y: 0.45, rx: 0.25, ry: 0.45 }, // the air around them
];
const COLOURS = ['#FFF8EF', '#F6DDB0', '#FFE5E9', '#FFF5D6'];
const GOLD = 1;
const REACH = 125; // how far the pointer is felt, in pixels

const random = (from, to) => from + Math.random() * (to - from);
const clamp01 = (value) => Math.min(1, Math.max(0, value));
/** Eases towards a value at the same pace whatever the frame rate. */
const approach = (value, to, rate, dt) => value + (to - value) * (1 - Math.exp(-rate * dt));
/** A random point inside an ellipse, denser towards its middle. */
function within({ x, y, rx, ry }) {
  const angle = random(0, Math.PI * 2);
  const far = Math.random() ** 0.75;
  return { x: x + Math.cos(angle) * rx * far, y: y + Math.sin(angle) * ry * far };
}

/** One dot drawn ahead of time: crisp for distant dust, soft for dust near the eye. */
function sprite(colour, soft) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ink = c.getContext('2d');
  const fade = ink.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, colour);
  fade.addColorStop(soft ? 0.18 : 0.34, colour);
  fade.addColorStop(soft ? 0.48 : 0.46, `${colour}${soft ? '99' : '80'}`);
  fade.addColorStop(1, `${colour}00`);
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 32, 32);
  return c;
}

/** A mote with its own path and twinkle, so no two move together. */
function mote(home, extra) {
  const near = Math.random() < 0.3; // near ones are larger, softer and move more with the pointer
  return {
    home,
    near,
    // Gold and starlight show best on the pink, so they come up more often.
    colour: [0, GOLD, GOLD, 2, 3, 3][Math.floor(random(0, 6))],
    size: near ? random(2.2, 3) : random(0.9, 2.4),
    alpha: near ? random(0.4, 0.6) : random(0.35, 0.65),
    depth: near ? random(0.7, 1) : random(0.15, 0.55),
    swayX: random(8, 26), swayY: random(8, 22),
    periodX: random(8, 20), periodY: random(8, 20),
    phaseX: random(0, 7), phaseY: random(0, 7),
    blink: random(2, 5), wait: random(0, 9), since: 0,
    pushX: 0, pushY: 0,
    ...extra,
  };
}

export function startFairydust(root) {
  const holder = root.querySelector('.story-art');
  const stage = root.querySelector('.story-intro');
  if (!holder || !stage) return () => {};
  const canvas = document.createElement('canvas');
  canvas.className = 'fairydust';
  canvas.setAttribute('aria-hidden', 'true');
  holder.append(canvas);
  const ink = canvas.getContext('2d');
  const crisp = COLOURS.map((c) => sprite(c, false));
  const soft = COLOURS.map((c) => sprite(c, true));
  const still = reducedMotion();

  let width = 0;
  let height = 0;
  let fit = { scale: 1, x: 0, y: 0 };
  let motes = [];
  let released = []; // the golden motes let go by the key
  let small;
  let frame = 0;
  let last = 0;
  let clock = 0;
  let nextRelease = 2;
  let seen = false;
  const pointer = { x: 0, y: 0, at: -Infinity };
  const lean = { x: 0, y: 0 };
  const glow = { key: 0, handle: 0 };

  // Where a place on the artwork lands on the canvas, matching the picture's "cover, right bottom" fit.
  const place = (p) => ({ x: fit.x + p.x * ART.width * fit.scale, y: fit.y + p.y * ART.height * fit.scale });

  function fill() {
    const total = small ? 20 : 46;
    motes = CLOUDS.flatMap((cloud) => Array.from({ length: Math.round(total * cloud.share) }, () => mote(within(cloud))));
    // Spare motes that only show while the pointer is by the key or the handle.
    for (const [name, spot] of [['key', KEY], ['handle', HANDLE]]) {
      for (let i = 0; i < (small ? 2 : 6); i += 1) motes.push(mote(within({ ...spot, rx: 0.045, ry: 0.09 }), { only: name }));
    }
    released = [];
  }

  function release() {
    const from = place(KEY);
    for (let i = Math.round(random(1, small ? 1 : 3)); i > 0; i -= 1) {
      if (released.length >= (small ? 3 : 8)) return;
      released.push({ x: from.x + random(-6, 6), y: from.y + random(-8, 6), vx: random(-7, 7), vy: random(-13, -5), age: -random(0, 0.8), life: random(4, 6.5), size: random(1, 2.4), phase: random(0, 7) });
    }
  }

  function dot(image, x, y, size, alpha) {
    // Fading near the edges means dust never stops at a hard line.
    const edge = clamp01(Math.min(x, y, width - x, height - y) / 36);
    if (alpha * edge < 0.01) return;
    ink.globalAlpha = Math.min(0.65, alpha) * edge;
    const box = size * 3; // the sprite's bright middle is about a third of it
    ink.drawImage(image, x - box / 2, y - box / 2, box, box);
  }

  function draw(dt) {
    ink.clearRect(0, 0, width, height);
    const awake = clock - pointer.at < 2.5;
    lean.x = approach(lean.x, awake ? (pointer.x / width - 0.5) * 2 : 0, 1.6, dt);
    lean.y = approach(lean.y, awake ? (pointer.y / height - 0.5) * 2 : 0, 1.6, dt);
    const spots = { key: place(KEY), handle: place(HANDLE) };
    for (const name of ['key', 'handle']) {
      const close = awake && Math.hypot(pointer.x - spots[name].x, pointer.y - spots[name].y) < REACH;
      glow[name] = approach(glow[name], close ? 1 : 0, 2.2, dt);
    }

    for (const m of motes) {
      const lit = m.only ? glow[m.only] : 1;
      if (lit < 0.02) continue;
      const home = place(m.home);
      const turnX = (clock / m.periodX) * Math.PI * 2 + m.phaseX;
      const turnY = (clock / m.periodY) * Math.PI * 2 + m.phaseY;
      // Two waves of unrelated length keep the path from visibly repeating.
      let x = home.x + m.swayX * (Math.sin(turnX) * 0.7 + Math.sin(turnX * 1.73 + m.phaseY) * 0.3) - lean.x * m.depth * 14;
      let y = home.y + m.swayY * (Math.cos(turnY) * 0.7 + Math.sin(turnY * 1.37 + m.phaseX) * 0.3) - lean.y * m.depth * 10;

      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const apart = Math.hypot(dx, dy) || 1;
      const shove = awake && apart < REACH ? (1 - apart / REACH) ** 2 * 46 * (0.5 + m.depth) : 0;
      // Out quickly, back slowly.
      const rate = shove ? 3.2 : 1.1;
      m.pushX = approach(m.pushX, (dx / apart) * shove, rate, dt);
      m.pushY = approach(m.pushY, (dy / apart) * shove, rate, dt);
      x += m.pushX;
      y += m.pushY;

      // Now and then a slow twinkle.
      m.since += dt;
      let twinkle = 0;
      if (m.since > m.wait) {
        const through = (m.since - m.wait) / m.blink;
        if (through >= 1) { m.since = 0; m.wait = random(2, 11); } else twinkle = Math.sin(through * Math.PI) ** 2;
      }
      let brighter = 1;
      for (const name of ['key', 'handle']) {
        if (glow[name] > 0.02 && Math.hypot(home.x - spots[name].x, home.y - spots[name].y) < REACH) brighter += glow[name] * 0.6;
      }
      dot((m.near ? soft : crisp)[m.colour], x, y, m.size * (1 + twinkle * 0.25), (m.alpha * (0.85 + twinkle * 0.5) * brighter) * lit);
    }

    released = released.filter((r) => r.age < r.life);
    for (const r of released) {
      r.age += dt;
      if (r.age < 0) continue;
      r.x += (r.vx + Math.sin(r.age * 1.3 + r.phase) * 6) * dt;
      r.y += r.vy * dt;
      dot(soft[GOLD], r.x, r.y, r.size, 0.65 * Math.sin((r.age / r.life) * Math.PI));
    }
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    clock += dt;
    nextRelease -= dt * (1 + glow.key * 1.5);
    if (nextRelease <= 0) { release(); nextRelease = random(2.5, 5.5); }
    draw(dt);
    frame = requestAnimationFrame(tick);
  }
  const run = () => {
    const wanted = seen && !document.hidden && !still;
    if (wanted && !frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
    if (!wanted && frame) { cancelAnimationFrame(frame); frame = 0; }
  };

  function size() {
    width = holder.offsetWidth;
    height = holder.offsetHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    const scale = Math.max(width / ART.width, height / ART.height);
    fit = { scale, x: width - ART.width * scale, y: height - ART.height * scale };
    if (small !== innerWidth < 768) { small = innerWidth < 768; fill(); }
    // With reduced motion the dust simply rests where it is.
    if (still) draw(0);
  }

  const move = (e) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = e.clientX - box.left;
    pointer.y = e.clientY - box.top;
    pointer.at = clock;
  };
  const leave = () => { pointer.at = -Infinity; };
  const events = { pointermove: move, pointerdown: move, pointerleave: leave, pointercancel: leave };
  if (!still) for (const [name, on] of Object.entries(events)) stage.addEventListener(name, on, { passive: true });
  const resized = new ResizeObserver(size);
  resized.observe(holder);
  const watched = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
  watched.observe(holder);
  document.addEventListener('visibilitychange', run);

  return () => {
    cancelAnimationFrame(frame);
    frame = 0;
    seen = false;
    resized.disconnect();
    watched.disconnect();
    document.removeEventListener('visibilitychange', run);
    for (const [name, on] of Object.entries(events)) stage.removeEventListener(name, on);
    canvas.remove();
  };
}
