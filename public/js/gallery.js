// "Recent Work" on the home page: portfolio pieces in champagne frames, layered around the middle one,
// with a preview window.
import { gsap } from './vendor/gsap.js';
import { html, state, media, reducedMotion, isVideo } from './core.js';
import { lang } from './i18n.js';
import { holdScroll, scrollPosition, restoreScroll } from './smooth.js';

export const SPARKLE = 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z';

const ICONS = {
  previous: 'M14.500 5 8 12l6.500 7',
  next: 'M9.500 5 16 12l-6.500 7',
  play: 'M8 5.500v13l11-6.500z',
  pause: 'M8.500 6v12M15.500 6v12',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Zm9.500 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  close: 'M6 6l12 12M18 6 6 18',
};
const icon = (name) => html`<svg class="ico ico-${name}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name]}"/></svg>`;

/** The line under a title: the description from the admin panel, or what kind of piece it is. */
const about = (work) => work.description || (isVideo(work.media) ? 'Vertical video' : 'Vertical image');

const FRAME = '/assets/frame/champagne-fleur.webp';

/** Videos wait to be asked for: only the cards on screen load theirs. */
function picture({ media: src, title }) {
  if (!isVideo(src)) return html`<img src="${src}" alt="${title}" loading="lazy" decoding="async" draggable="false">`;
  const poster = src.startsWith('/assets/samples/') ? src.replace(/\.mp4$/, '.jpg') : '';
  // Without a cover picture, asking for the first moment makes iPhones show a frame instead of a blank.
  return html`<video src="${poster ? src : `${src}#t=0.001`}" ${poster && html`poster="${poster}"`} aria-label="${title}" muted loop playsinline preload="none"></video>`;
}

const dot = (work, i) => html`<button type="button" class="dot" data-dot="${i}" aria-label="Show ${work.title}"></button>`;

export function gallery() {
  const { works } = state.site;
  // A loop needs a few cards to go round, so a very short portfolio is repeated.
  const count = works.length && Math.max(works.length, Math.ceil(5 / works.length) * works.length);
  return html`
    <section class="section gallery" aria-labelledby="gallery-title">
      <header class="gallery-head">
        <h2 id="gallery-title"><span class="line"><span>Recent Work</span></span></h2>
        <div class="divider" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg></div>
        <p>A glimpse of our latest stories and creations.</p>
        <a class="view-all" href="/work"><span>View all</span> <span class="arrow" aria-hidden="true">→</span></a>
      </header>
      ${!count ? html`<p class="empty">New work is coming soon.</p>` : html`
        <div class="flow" aria-roledescription="carousel" aria-label="Recent work">
          <div class="flow-stage">
            ${Array.from({ length: count }, (_, i) => {
              const work = works[i % works.length];
              const video = isVideo(work.media);
              return html`
                <button type="button" class="work" data-i="${i}" aria-label="Open ${work.title}">
                  <span class="work-face">
                    <span class="work-window">${picture(work)}<span class="work-shade"></span></span>
                    <span class="work-info">
                      <span class="work-title">${work.title}</span>
                      <span class="work-sparkle" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg></span>
                      <span class="work-sub">${about(work)}</span>
                      <span class="orb work-badge">${icon(video ? 'play' : 'eye')}</span>
                    </span>
                    <img class="work-frame" src="${FRAME}" alt="" width="941" height="1672" decoding="async" draggable="false">
                  </span>
                </button>`;
            })}
          </div>
          <button type="button" class="orb flow-arrow previous" data-step="-1" aria-label="Previous">${icon('previous')}</button>
          <button type="button" class="orb flow-arrow next" data-step="1" aria-label="Next">${icon('next')}</button>
          <div class="flow-controls">
            <button type="button" class="orb" data-step="-1" aria-label="Previous">${icon('previous')}</button>
            <button type="button" class="orb" data-flow-play></button>
            <button type="button" class="orb" data-step="1" aria-label="Next">${icon('next')}</button>
          </div>
          ${works.length <= 12
            ? html`<div class="flow-dots">${works.map(dot)}</div>`
            : html`<p class="flow-count" data-count-of></p>`}
        </div>`}
    </section>`;
}

// Where a card sits at 0, 1, 2 and 3 places from the middle. Distances are in card widths.
// Size, fade and blur give the depth; the frames stay upright and face the front.
const SPREAD = {
  // Wide screens: five cards.
  2: { x: [0, 0.8, 1.43, 1.95], size: [1, 0.85, 0.72, 0.62], solid: [1, 0.92, 0.72, 0.5], soft: [0, 1.25, 3, 4] },
  // Tablets and phones: three, overlapping less.
  1: { x: [0, 0.9, 1.6, 2.2], size: [1, 0.85, 0.72, 0.62], solid: [1, 0.9, 0.72, 0.5], soft: [0, 1.25, 3, 4] },
};
const along = (list, at) => {
  const low = Math.min(Math.floor(at), list.length - 1);
  const high = Math.min(low + 1, list.length - 1);
  return list[low] + (list[high] - list[low]) * (at - low);
};
const clamp = gsap.utils.clamp;

export function startGallery(root) {
  const flow = root.querySelector('.flow');
  if (!flow) return () => {};
  const { works } = state.site;
  const stage = flow.querySelector('.flow-stage');
  const cards = [...stage.querySelectorAll('.work')];
  const playButton = flow.querySelector('[data-flow-play]');
  const dots = [...flow.querySelectorAll('[data-dot]')];
  const counter = flow.querySelector('[data-count-of]');
  const n = cards.length;
  const way = lang === 'ar' ? -1 : 1; // in Arabic the next card waits on the left

  const at = { pos: 0 };
  let target = 0;
  let width = 0;
  let side = 2;
  let tween;
  let timer;
  let playing = !reducedMotion();
  let visible = true;
  let hovered = null;
  let dragging = false;
  let preview = null;

  const wrap = (offset) => ((((offset + n / 2) % n) + n) % n) - n / 2;
  const active = () => ((target % n) + n) % n;

  function render() {
    const spread = SPREAD[side] || SPREAD[1];
    cards.forEach((card, i) => {
      const offset = wrap(i - at.pos);
      const far = Math.abs(offset);
      // Cards fade out before the point where they jump to the other end of the loop.
      const shown = clamp(0, 1, side + 1 - far) * clamp(0, 1, (n / 2 - far) * 2);
      const solid = shown * along(spread.solid, Math.min(far, 3));
      gsap.set(card, {
        xPercent: -50,
        x: way * Math.sign(offset) * along(spread.x, Math.min(far, 3)) * width,
        scale: along(spread.size, Math.min(far, 3)),
        opacity: solid,
        zIndex: 100 - Math.round(far * 10),
        visibility: solid > 0.01 ? 'visible' : 'hidden',
        '--soft': `${along(spread.soft, Math.min(far, 3)).toFixed(2)}px`,
      });
    });
  }

  function mark() {
    const now = active();
    // Never more than one video: the card under the pointer, otherwise the middle one.
    const watched = hovered || cards[now];
    cards.forEach((card, i) => {
      card.classList.toggle('is-active', i === now);
      card.tabIndex = i === now ? 0 : -1;
      const video = card.querySelector('video');
      if (!video) return;
      if (visible && video.preload === 'none' && Math.abs(wrap(i - target)) <= side) video.preload = 'metadata';
      if (card === watched && visible && !preview && !dragging && !reducedMotion()) video.play().catch(() => {});
      else video.pause();
    });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', i === now % works.length));
    if (counter) counter.textContent = `${(now % works.length) + 1} / ${works.length}`;
  }

  // Autoplay waits while someone is looking closely, and always respects the pause button.
  const busy = () => hovered || dragging || preview || !visible || document.hidden || stage.querySelector(':focus-visible');
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (playing && !busy()) goTo(target + 1);
      else schedule();
    }, 5000);
  }

  function goTo(next) {
    target = next;
    tween?.kill();
    if (reducedMotion()) { at.pos = target; render(); } else {
      tween = gsap.to(at, { pos: target, duration: 0.95, ease: 'power3.out', onUpdate: render });
    }
    mark();
    schedule();
  }
  const show = (i) => goTo(target + Math.round(wrap(i - target)));

  function drawPlay() {
    playButton.innerHTML = String(icon(playing ? 'pause' : 'play'));
    playButton.setAttribute('aria-label', playing ? 'Pause slideshow' : 'Play slideshow');
  }

  function measure() {
    const room = stage.clientWidth;
    if (!room) return;
    side = innerWidth >= 1280 && n >= 5 ? 2 : 1;
    width = Math.round(side === 2 ? Math.min(320, room / 4.2) : innerWidth >= 768 ? Math.min(300, room / 2.7) : Math.min(280, room * 0.66));
    stage.style.setProperty('--w', `${width}px`);
    render();
  }

  // ---------- Hover ----------
  function focusOn(card) {
    hovered?.classList.remove('is-focus');
    hovered = card;
    card?.classList.add('is-focus');
    stage.classList.toggle('is-focusing', Boolean(card));
    mark();
  }
  cards.forEach((card) => {
    card.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !dragging) focusOn(card); });
    card.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && hovered === card) { focusOn(null); schedule(); } });
    card.addEventListener('focus', () => { if (card.matches(':focus-visible')) focusOn(card); });
    card.addEventListener('blur', () => { if (hovered === card) focusOn(null); });
  });

  // ---------- Drag and swipe ----------
  let start = null;
  let droppedAt = -1000; // when the last drag ended
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, pos: at.pos, lastX: e.clientX, time: e.timeStamp, speed: 0, id: e.pointerId };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    if (!dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
      dragging = true;
      tween?.kill();
      focusOn(null);
      mark();
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('is-dragging');
    }
    start.speed = (e.clientX - start.lastX) / Math.max(1, e.timeStamp - start.time);
    start.lastX = e.clientX;
    start.time = e.timeStamp;
    at.pos = start.pos - (way * dx) / (width * 0.86);
    render();
  });
  const release = () => {
    if (dragging) {
      // A quick flick carries on a little further than a slow drag.
      const flick = clamp(-1.5, 1.5, (way * start.speed * 140) / (width * 0.86));
      dragging = false;
      droppedAt = performance.now();
      stage.classList.remove('is-dragging');
      goTo(Math.round(at.pos - flick));
    }
    start = null;
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  // ---------- Buttons, keys and the preview ----------
  stage.addEventListener('click', (e) => {
    const card = e.target.closest('.work');
    // Smooth scrolling sends its own tap after a touch, so anything right after a drag is not a choice.
    if (!card || preview || performance.now() - droppedAt < 400) return;
    const i = Number(card.dataset.i);
    // A card at the side comes to the middle first. Its play button opens it straight away.
    if (i !== active() && !e.target.closest('.work-badge')) { show(i); return; }
    preview = openPreview(works[i % works.length], card, () => { preview = null; mark(); schedule(); });
    mark();
  });
  flow.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => goTo(target + Number(b.dataset.step))));
  dots.forEach((dot) => dot.addEventListener('click', () => show(Number(dot.dataset.dot))));
  playButton.addEventListener('click', () => { playing = !playing; drawPlay(); schedule(); });
  flow.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const inStage = stage.contains(document.activeElement);
    goTo(target + (e.key === 'ArrowRight' ? way : -way));
    if (inStage) cards[active()].focus({ preventScroll: true });
  });

  const sizes = new ResizeObserver(measure);
  sizes.observe(stage);
  const sight = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; mark(); });
  sight.observe(stage);

  measure();
  drawPlay();
  mark();
  schedule();

  return () => {
    clearTimeout(timer);
    tween?.kill();
    sizes.disconnect();
    sight.disconnect();
    preview?.close();
  };
}

/** The piece on its own, over a blurred page. The page behind stays exactly where it was. */
function openPreview(work, opener, done) {
  const video = isVideo(work.media);
  const dialog = document.createElement('dialog');
  dialog.className = 'preview';
  dialog.setAttribute('aria-labelledby', 'preview-title');
  dialog.innerHTML = String(html`
    <div class="preview-card">
      <figure class="frame">${media(work.media, work.title)}</figure>
      <div class="preview-text">
        <h2 id="preview-title">${work.title}</h2>
        <p>${about(work)}</p>
      </div>
      <form method="dialog"><button class="orb" aria-label="Close">${icon('close')}</button></form>
    </div>`);
  const player = dialog.querySelector('video');
  if (video) {
    player.controls = true;
    player.muted = false;
  }

  const y = scrollPosition();
  const close = () => dialog.close();
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => {
    dialog.remove();
    holdScroll(false);
    document.documentElement.classList.remove('locked');
    removeEventListener('popstate', close);
    removeEventListener('bb:route', close);
    opener.focus({ preventScroll: true });
    restoreScroll(y);
    done();
  });
  addEventListener('popstate', close);
  addEventListener('bb:route', close);

  document.body.append(dialog);
  if (!document.documentElement.classList.contains('smooth')) document.documentElement.classList.add('locked');
  holdScroll(true);
  dialog.showModal();
  player?.play().catch(() => {});
  return { close };
}
