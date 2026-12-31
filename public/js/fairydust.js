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

/**
 * Dust around the letter and its envelope: it hugs the paper's edges, the roses, the ribbon and the
 * seal, keeps clear of the words, and stirs when the letter moves.
 */
export function startLetterDust(scene, stage) {
  const none = { burst() {}, stop() {} };
  if (reducedMotion()) return none;
  const canvas = document.createElement('canvas');
  canvas.className = 'letter-dust';
  canvas.setAttribute('aria-hidden', 'true');
  scene.append(canvas);
  const ink = canvas.getContext('2d');
  const crisp = COLOURS.map((c) => sprite(c, false));
  const soft = COLOURS.map((c) => sprite(c, true));
  const EDGE = 44; // how far the canvas reaches past the stage
  const REACH_HERE = 100;
  // Places on the stage, as fractions of its width and height.
  const SPOTS = [
    { share: 0.22, x: 0.5, y: 0.01, rx: 0.46, ry: 0.07 }, // the top edge of the paper
    { share: 0.14, x: 0.11, y: 0.16, rx: 0.09, ry: 0.18 }, // the roses
    { share: 0.14, x: 0.89, y: 0.16, rx: 0.09, ry: 0.18 },
    { share: 0.1, x: 0.02, y: 0.5, rx: 0.06, ry: 0.42 },
    { share: 0.1, x: 0.98, y: 0.5, rx: 0.06, ry: 0.42 },
    { share: 0.16, x: 0.45, y: 0.86, rx: 0.4, ry: 0.1 }, // the ribbon
    { share: 0.14, x: 0.76, y: 0.8, rx: 0.1, ry: 0.18 }, // the seal
  ];

  let width = 0;
  let height = 0;
  let motes = [];
  let sparks = [];
  let small;
  let frame = 0;
  let last = 0;
  let clock = 0;
  let seen = false;
  const pointer = { x: 0, y: 0, at: -Infinity };

  const place = (p) => ({ x: stage.offsetLeft + p.x * stage.offsetWidth + EDGE, y: stage.offsetTop + p.y * stage.offsetHeight + EDGE });
  /** 0 over the words, 1 well away from them. */
  function clear(x, y) {
    const u = (x - EDGE - stage.offsetLeft) / stage.offsetWidth;
    const v = (y - EDGE - stage.offsetTop) / stage.offsetHeight;
    return clamp01(Math.max(Math.abs(u - 0.5) - 0.28, Math.abs(v - 0.4) - 0.3) * 18);
  }

  function fill() {
    const total = small ? 14 : 34;
    motes = SPOTS.flatMap((spot) => Array.from({ length: Math.max(1, Math.round(total * spot.share)) }, () => {
      const near = Math.random() < 0.22;
      return {
        home: within(spot), near,
        colour: [0, GOLD, GOLD, GOLD, 2, 3][Math.floor(random(0, 6))],
        size: near ? random(2.2, 3) : random(0.8, 2.3),
        alpha: near ? random(0.3, 0.5) : random(0.25, 0.55),
        swayX: random(5, 18), swayY: random(5, 15),
        periodX: random(8, 18), periodY: random(8, 18),
        phaseX: random(0, 7), phaseY: random(0, 7),
        blink: random(2, 5), offset: random(0, 9), pushX: 0, pushY: 0,
      };
    }));
  }

  function burst() {
    for (let i = small ? 6 : 14; i > 0 && sparks.length < 24; i -= 1) {
      const side = Math.random();
      const from = place(side < 0.7 ? { x: random(0.08, 0.92), y: random(-0.02, 0.05) } : { x: side < 0.85 ? 0.05 : 0.95, y: random(0.05, 0.6) });
      sparks.push({ x: from.x, y: from.y, vx: random(-14, 14), vy: random(-20, -4), age: -random(0, 0.45), life: random(1.4, 2.8), size: random(0.8, 2.3) });
    }
  }

  function dot(image, x, y, size, alpha) {
    const strength = Math.min(0.55, alpha) * clear(x, y) * clamp01(Math.min(x, y, width - x, height - y) / 24);
    if (strength < 0.01) return;
    ink.globalAlpha = strength;
    ink.drawImage(image, x - size * 1.5, y - size * 1.5, size * 3, size * 3);
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    clock += dt;
    ink.clearRect(0, 0, width, height);
    const awake = clock - pointer.at < 2;
    for (const m of motes) {
      const home = place(m.home);
      let x = home.x + m.swayX * Math.sin((clock / m.periodX) * Math.PI * 2 + m.phaseX);
      let y = home.y + m.swayY * Math.cos((clock / m.periodY) * Math.PI * 2 + m.phaseY);
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const apart = Math.hypot(dx, dy) || 1;
      const shove = awake && apart < REACH_HERE ? (1 - apart / REACH_HERE) ** 2 * 40 : 0;
      m.pushX = approach(m.pushX, (dx / apart) * shove, shove ? 3 : 1.1, dt);
      m.pushY = approach(m.pushY, (dy / apart) * shove, shove ? 3 : 1.1, dt);
      x += m.pushX;
      y += m.pushY;
      // A slow twinkle once in a while, each mote in its own time.
      const through = ((clock + m.offset) % (m.blink + 6)) / m.blink;
      const twinkle = through < 1 ? Math.sin(through * Math.PI) ** 2 : 0;
      dot((m.near ? soft : crisp)[m.colour], x, y, m.size * (1 + twinkle * 0.25), m.alpha * (0.85 + twinkle * 0.45));
    }
    sparks = sparks.filter((s) => s.age < s.life);
    for (const s of sparks) {
      s.age += dt;
      if (s.age < 0) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      dot(soft[GOLD], s.x, s.y, s.size, 0.55 * Math.sin(clamp01(s.age / s.life) * Math.PI));
    }
    frame = requestAnimationFrame(tick);
  }
  const run = () => {
    const wanted = seen && !document.hidden;
    if (wanted && !frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
    if (!wanted && frame) { cancelAnimationFrame(frame); frame = 0; }
  };

  function size() {
    width = scene.offsetWidth + EDGE * 2;
    height = scene.offsetHeight + EDGE * 2;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.left = canvas.style.top = `${-EDGE}px`;
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (small !== innerWidth < 768) { small = innerWidth < 768; fill(); }
  }

  const move = (e) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = e.clientX - box.left;
    pointer.y = e.clientY - box.top;
    pointer.at = clock;
  };
  scene.addEventListener('pointermove', move, { passive: true });
  scene.addEventListener('pointerdown', move, { passive: true });
  const resized = new ResizeObserver(size);
  resized.observe(scene);
  const watched = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
  watched.observe(scene);
  document.addEventListener('visibilitychange', run);

  return {
    burst,
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      seen = false;
      resized.disconnect();
      watched.disconnect();
      document.removeEventListener('visibilitychange', run);
      canvas.remove();
    },
  };
}

/**
 * Dust for a whole page, on one canvas laid over the window. It gathers around whatever is marked
 * `data-dust` (emblems, frames, dividers, buttons), and stays off anything marked `data-clear`.
 */
/** `rich` gives more, larger and brighter motes. */
export function startPageDust(page, { rich = 1 } = {}) {
  if (reducedMotion()) return () => {};
  const canvas = document.createElement('canvas');
  canvas.className = 'page-dust';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const ink = canvas.getContext('2d');
  // Deeper than the dust over the artwork, so it still shows on pale pink.
  const tones = ['#D9B36C', '#E7C98F', '#FFF5D6', '#E9A8B4'];
  const crisp = tones.map((c) => sprite(c, false));
  const star = new Path2D('M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z');

  const fine = matchMedia('(pointer: fine)').matches;
  const modest = (navigator.hardwareConcurrency || 4) < 4;
  const small = innerWidth < 768;
  const budget = small ? 0.4 : modest ? 0.6 : 1;
  const anchors = [...page.querySelectorAll('[data-dust]')];
  const keepOff = [...(page.matches('[data-clear]') ? [page] : []), ...page.querySelectorAll('[data-clear]')];
  const COUNT = { emblem: 9, frame: 8, divider: 5, cta: 3 };

  /** A spot on or around an element, as fractions of its box. */
  function spot(kind) {
    if (kind === 'frame') { // along the sides of the frame, and between the cards
      return { x: (Math.random() < 0.5 ? 0 : 1) + random(-0.07, 0.07), y: random(0.08, 0.95) };
    }
    if (kind === 'divider') return { x: random(0, 1), y: random(-0.6, 1.6) };
    if (kind === 'cta') return { x: random(-0.06, 1.06), y: random(-0.3, 1.3) };
    return within({ x: 0.5, y: 0.5, rx: 0.85, ry: 0.62 });
  }

  const mote = (extra) => ({
    colour: Math.floor(random(0, tones.length)),
    star: Math.random() < 0.09,
    size: random(1, 3) * (1 + (rich - 1) / 2),
    alpha: random(0.3, 0.7) * rich,
    swayX: random(5, 16), swayY: random(5, 14),
    periodX: random(9, 20), periodY: random(9, 20),
    phaseX: random(0, 7), phaseY: random(0, 7),
    blink: random(2.5, 5), offset: random(0, 9),
    pushX: 0, pushY: 0, hover: 0,
    ...extra,
  });

  const motes = anchors.flatMap((el, anchor) => {
    const kind = el.dataset.dust;
    const count = Math.round(COUNT[kind] * budget * rich);
    return Array.from({ length: count }, () => mote({ anchor, home: spot(kind) }));
  });
  // A few in the open air, placed in the window itself.
  for (let i = Math.round(16 * budget * rich * rich); i > 0; i -= 1) motes.push(mote({ anchor: -1, home: { x: random(0, 1), y: random(0.1, 1) }, alpha: random(0.2, 0.45) * rich }));
  // And some that only show around an emblem or button while it is pointed at.
  anchors.forEach((el, anchor) => {
    if (!fine || !['emblem', 'cta'].includes(el.dataset.dust)) return;
    for (let i = 0; i < 8; i += 1) motes.push(mote({ anchor, home: spot(el.dataset.dust), only: true }));
  });
  const hosts = anchors.map((el) => (el.dataset.dust === 'emblem' ? el.closest('.tier-card, .pkg') : el.dataset.dust === 'cta' ? el : null));

  let width = 0;
  let height = 0;
  let frame = 0;
  let last = 0;
  let clock = 0;
  let seen = false;
  const pointer = { x: 0, y: 0, at: -Infinity };

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    clock += dt;
    ink.clearRect(0, 0, width, height);
    const boxes = anchors.map((el) => el.getBoundingClientRect());
    const words = keepOff.map((el) => el.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < height);
    const hovered = hosts.map((host) => !!host?.matches(':hover'));
    const awake = clock - pointer.at < 2;

    for (const m of motes) {
      if (m.only) {
        m.hover = approach(m.hover, hovered[m.anchor] ? 1 : 0, 3.5, dt);
        if (m.hover < 0.03) continue;
      }
      const box = m.anchor < 0 ? { left: 0, top: 0, width, height, bottom: height } : boxes[m.anchor];
      // Nothing gathers round what is not on screen, or not shown at all.
      if (!box.width || box.bottom < -30 || box.top > height + 30) continue;
      let x = box.left + m.home.x * box.width + m.swayX * Math.sin((clock / m.periodX) * Math.PI * 2 + m.phaseX);
      let y = box.top + m.home.y * box.height + m.swayY * Math.cos((clock / m.periodY) * Math.PI * 2 + m.phaseY);
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const apart = Math.hypot(dx, dy) || 1;
      const shove = awake && apart < 100 ? (1 - apart / 100) ** 2 * 34 : 0;
      m.pushX = approach(m.pushX, (dx / apart) * shove, shove ? 3 : 1.1, dt);
      m.pushY = approach(m.pushY, (dy / apart) * shove, shove ? 3 : 1.1, dt);
      x += m.pushX;
      y += m.pushY;
      if (words.some((r) => x > r.left - 4 && x < r.right + 4 && y > r.top - 2 && y < r.bottom + 2)) continue;

      // Each fades in and out in its own time.
      const through = ((clock + m.offset) % (m.blink + 6)) / m.blink;
      const twinkle = through < 1 ? Math.sin(through * Math.PI) ** 2 : 0;
      const breathe = 0.7 + 0.3 * Math.sin(clock / m.blink + m.phaseX);
      ink.globalAlpha = Math.min(0.9, m.alpha * breathe + twinkle * 0.25) * (m.only ? m.hover : 1);
      if (m.star) {
        const size = m.size * (2.4 + twinkle);
        ink.save();
        ink.translate(x - size / 2, y - size / 2);
        ink.scale(size / 24, size / 24);
        ink.fillStyle = tones[m.colour === 2 ? 0 : m.colour];
        ink.fill(star);
        ink.restore();
      } else {
        const size = m.size * 3;
        ink.drawImage(crisp[m.colour], x - size / 2, y - size / 2, size, size);
      }
    }
    frame = requestAnimationFrame(tick);
  }
  const run = () => {
    const wanted = seen && !document.hidden;
    if (wanted && !frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
    if (!wanted && frame) { cancelAnimationFrame(frame); frame = 0; ink.clearRect(0, 0, width, height); }
  };
  function size() {
    width = innerWidth;
    height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  const move = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = clock; };

  size();
  if (fine) addEventListener('pointermove', move, { passive: true });
  addEventListener('resize', size);
  const watched = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
  watched.observe(page);
  document.addEventListener('visibilitychange', run);

  return () => {
    cancelAnimationFrame(frame);
    frame = 0;
    seen = false;
    watched.disconnect();
    document.removeEventListener('visibilitychange', run);
    removeEventListener('pointermove', move);
    removeEventListener('resize', size);
    canvas.remove();
  };
}
