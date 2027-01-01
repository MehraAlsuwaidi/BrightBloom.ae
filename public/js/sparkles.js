// The champagne sparkles of the loading screen: fine dots and four-point stars that rise slowly,
// sway and twinkle. The sign-in page uses the same ones.
const TONES = ['#C79C52', '#DDBA74', '#FFF8E8'];
const STAR = 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z';
const random = (a, b) => a + Math.random() * (b - a);

/**
 * `area(width, height)` is where they drift: its middle and half sizes in pixels. `pace` is the height
 * their rising speed is measured against, so a tall area rises no faster than a short one.
 * `share` says how many of them show, from 0 to 1, and `keepOff` lists elements they pass behind.
 */
export function startSparkles(canvas, { count, area, pace, share = () => 1, keepOff = [] }) {
  const ink = canvas.getContext('2d');
  const star = new Path2D(STAR);
  const motes = Array.from({ length: count }, () => ({
    x: random(-1, 1), y: random(-1, 1.1), size: random(1.5, 3.2), star: Math.random() < 0.18,
    rise: random(0.02, 0.09), sway: random(3, 9), period: random(4, 9), phase: random(0, 7),
    tone: TONES[Math.floor(random(0, 3))], alpha: random(0.55, 0.95), vx: 0, vy: 0,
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
    const field = area(width, height);
    const speed = pace ? pace / field.ry : 1;
    const words = keepOff.map((el) => el.getBoundingClientRect()).filter((r) => r.height);
    for (const m of motes.slice(0, Math.ceil(motes.length * share()))) {
      m.y -= m.rise * speed * dt;
      if (m.y < -1.1) m.y = 1.1;
      if (scattered) {
        m.vx += m.x * 90 * dt;
        m.vy += (m.y - 0.3) * 70 * dt;
        m.x += (m.vx * dt) / field.rx;
        m.y += (m.vy * dt) / field.ry;
      }
      const x = field.x + m.x * field.rx + Math.sin((clock / m.period) * 6.283 + m.phase) * m.sway;
      const y = field.y + m.y * field.ry;
      if (words.some((r) => x > r.left - 4 && x < r.right + 4 && y > r.top - 2 && y < r.bottom + 2)) continue;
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
