import { html, state, media, aed, lightbox, reducedMotion, isVideo } from '../core.js';
import { gallery, startGallery, SPARKLE } from '../gallery.js';
import { startFairydust } from '../fairydust.js';

/** Timer for the carousel: autoplay, pause button, pause while touched or off screen. */
function autoplay(region, button, step, ms) {
  let playing = !reducedMotion();
  let held = false;
  let visible = true;
  const draw = () => {
    button.textContent = playing ? '❚❚' : '▶';
    button.setAttribute('aria-label', playing ? 'Pause slideshow' : 'Play slideshow');
  };
  const timer = setInterval(() => { if (playing && !held && visible && !document.hidden) step(1); }, ms);
  const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
  observer.observe(region);
  button.addEventListener('click', () => { playing = !playing; draw(); });
  region.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') held = true; });
  region.addEventListener('pointerleave', () => { held = false; });
  draw();
  return { stop: () => { clearInterval(timer); observer.disconnect(); }, isPlaying: () => playing };
}

function swipe(el, step) {
  let start = null;
  el.addEventListener('pointerdown', (e) => { start = e.clientX; });
  el.addEventListener('pointerup', (e) => {
    if (start !== null && Math.abs(e.clientX - start) > 40) step(e.clientX < start ? 1 : -1);
    start = null;
  });
}

const playOnly = (cards, active) => cards.forEach((card, i) => {
  const video = card.querySelector('video');
  if (!video) return;
  if (i === active && !reducedMotion()) video.play().catch(() => {});
  else video.pause();
});

// ---------- Work carousel ----------
function carousel() {
  const works = state.site.works;
  if (!works.length) return html`<p class="empty">New work is coming soon.</p>`;
  return html`
    <div class="reel" aria-roledescription="carousel" aria-label="Recent work">
      <div class="reel-stage">
        ${works.map((w, i) => html`<button class="reel-card frame" data-i="${i}" aria-label="Open ${w.title}">${media(w.media, w.title)}</button>`)}
      </div>
      <div class="reel-controls">
        <button class="round" data-step="-1" aria-label="Previous">‹</button>
        <button class="round" data-reel-play></button>
        <button class="round" data-step="1" aria-label="Next">›</button>
      </div>
    </div>`;
}

function startReel(root) {
  const reel = root.querySelector('.reel');
  if (!reel) return () => {};
  const works = state.site.works;
  const cards = [...reel.querySelectorAll('.reel-card')];
  let at = 0;
  const show = (i) => {
    at = (i + cards.length) % cards.length;
    cards.forEach((card, n) => {
      let offset = (n - at + cards.length) % cards.length;
      if (offset > cards.length / 2) offset -= cards.length;
      card.style.setProperty('--o', offset);
      card.style.setProperty('--a', Math.abs(offset));
      card.classList.toggle('far', Math.abs(offset) > 3);
      card.tabIndex = offset === 0 ? 0 : -1;
    });
    playOnly(cards, at);
  };
  const step = (d) => show(at + d);
  show(0);
  cards.forEach((card, n) => card.addEventListener('click', () => {
    if (n === at) lightbox(works[n].media, works[n].title);
    else show(n);
  }));
  reel.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => step(Number(b.dataset.step))));
  swipe(reel.querySelector('.reel-stage'), step);
  return autoplay(reel, reel.querySelector('[data-reel-play]'), step, 3200).stop;
}

// ---------- Sections used on the home page and on their own pages ----------
function workGrid() {
  return html`
    <div class="chips" role="group" aria-label="Filter work">
      ${[['all', 'All'], ['video', 'Videos'], ['image', 'Images']].map(([key, label]) =>
        html`<button class="chip" data-filter="${key}" aria-pressed="${key === 'all'}">${label}</button>`)}
    </div>
    <div class="grid9">
      ${state.site.works.map((w, i) => html`
        <button class="tile frame" data-work="${i}" data-kind="${isVideo(w.media) ? 'video' : 'image'}">
          ${media(w.media, w.title)}
          ${isVideo(w.media) && html`<span class="badge">Video</span>`}
          <span class="caption">${w.title}</span>
        </button>`)}
    </div>`;
}

function startGrid(root) {
  root.querySelectorAll('[data-work]').forEach((tile) => {
    const work = state.site.works[tile.dataset.work];
    tile.addEventListener('click', () => lightbox(work.media, work.title));
    tile.addEventListener('pointerenter', () => tile.querySelector('video')?.play().catch(() => {}));
    tile.addEventListener('pointerleave', () => tile.querySelector('video')?.pause());
  });
  root.querySelectorAll('[data-filter]').forEach((chip) => chip.addEventListener('click', () => {
    root.querySelectorAll('[data-filter]').forEach((c) => c.setAttribute('aria-pressed', c === chip));
    root.querySelectorAll('[data-work]').forEach((t) => {
      t.hidden = chip.dataset.filter !== 'all' && t.dataset.kind !== chip.dataset.filter;
    });
  }));
}

function products() {
  const list = state.site.products;
  if (!list.length) return html`<p class="empty">Ready-made designs are coming soon. You can order a custom one now.</p>`;
  return html`<div class="products">
    ${list.map((p) => html`
      <article class="product glass">
        <button class="frame" data-preview="${p.id}" aria-label="Preview ${p.title}">${media(p.media, p.title)}</button>
        <h3>${p.title}</h3>
        <p>${p.description}</p>
        <div class="buy"><strong>${aed(p.price)}</strong><a class="btn small" href="/buy/${p.id}">Buy design</a></div>
      </article>`)}
  </div>`;
}

function startProducts(root) {
  root.querySelectorAll('[data-preview]').forEach((button) => button.addEventListener('click', () => {
    const p = state.site.products.find((x) => x.id === Number(button.dataset.preview));
    lightbox(p.media, p.title);
  }));
}

const faqList = () => html`<div class="faqs">
  ${state.site.faqs.map((f) => html`<details name="faq" class="glass"><summary>${f.question}</summary><p>${f.answer}</p></details>`)}
</div>`;

// ---------- How to order: three steps and one button ----------
const STEPS = [
  { title: 'Send Your Request', text: 'Choose a service and share your details.', icon: 'document',
    paths: ['M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h4M15 9V4a1 1 0 0 0-1-1M8 8h4M8 12h3', 'M13 21l.8-3.2 5.9-5.9a1.7 1.7 0 0 1 2.4 2.4L16.2 20.2z'] },
  { title: 'Receive Confirmation', text: 'We review your request and notify you once approved.', icon: 'envelope',
    paths: ['M3 10v10h18V10M3 10l9 7 9-7M3 10l3-2.2M21 10l-3-2.2', 'M6 12.2V3h12v9.2M9.2 8l2 2 3.8-3.8'] },
  { title: 'Pay & Download', text: 'Complete your payment and download your creation.', icon: 'download',
    paths: ['M4 16v4h16v-4', 'M12 3v12m-5-5 5 5 5-5'] },
];
const sparkle = html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${SPARKLE}"/></svg>`;

function howToOrder() {
  return html`
    <section class="section how" aria-labelledby="how-title">
      <header class="how-head">
        <h2 id="how-title"><span class="line"><span>How to Order</span></span></h2>
        <div class="divider" aria-hidden="true">${sparkle}</div>
        <p>From your first idea to your treasured keepsake.</p>
      </header>
      <ol class="how-steps" role="list">
        ${STEPS.map((step, i) => html`
          <li class="how-step">
            <div class="how-mark" aria-hidden="true">
              <span class="orb how-bubble"><svg class="how-icon how-${step.icon}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${step.paths[0]}"/><path class="moves" d="${step.paths[1]}"/></svg></span>
              <span class="orb how-num">0${i + 1}</span>
            </div>
            <div class="how-text"><h3>${step.title}</h3><p>${step.text}</p></div>
            ${i < STEPS.length - 1 && html`<span class="how-link" aria-hidden="true"><i></i>${sparkle}<i></i></span>`}
          </li>`)}
      </ol>
      <p class="how-action"><a class="orb how-cta" href="/order">Order Now <span class="arrow" aria-hidden="true">→</span></a></p>
    </section>`;
}

function contact() {
  const { whatsapp, instagram } = state.site;
  return html`
    <section class="contact" id="contact">
      <img src="/assets/logo-blush.png" alt="BrightBloom" width="260">
      <div>
        <h2>Tell us your idea</h2>
        <p>Ask about a date, a design or a price. We reply on WhatsApp.</p>
        <div class="actions">
          <a class="btn blush" href="https://wa.me/${whatsapp}" target="_blank" rel="noopener">Contact us on WhatsApp</a>
          <a class="btn ghost" href="${instagram}" target="_blank" rel="noopener">@brightbloom.ae</a>
        </div>
      </div>
    </section>`;
}

// ---------- The storybook section at the top: About, then what we do ----------
const lineIcon = (path) => html`<svg class="offer-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

const OFFERS = [
  { title: 'Personalised Animations', image: 'animations', icon: 'M3 7h12v10H3zM15 10.500l6-3v9l-6-3',
    text: 'Beautifully animated stories featuring your loved ones.',
    alt: 'A newborn asleep in a wicker bassinet, wrapped in burgundy' },
  { title: 'Digital Invitations', image: 'invitations', icon: 'M3 6h18v12H3zm0 .500 9 7 9-7',
    text: 'Elegant e-cards and invitations for every occasion.',
    alt: 'A cream envelope tied with burgundy ribbon and a rose wax seal' },
  { title: 'Emotional Storytelling', image: 'storytelling', icon: 'M12 6.500C10 5 7 4.500 3 5v13c4-.500 7 0 9 1.500 2-1.500 5-2 9-1.500V5c-4-.500-7 0-9 1.500Zm0 0v13',
    text: 'Meaningful storylines crafted around your family and memories.',
    alt: 'An open storybook showing two sisters walking towards a castle' },
  { title: 'Bespoke Design', image: 'design', icon: SPARKLE, href: '/order',
    text: 'Custom-made videos and illustrations, uniquely yours.',
    alt: 'A paint palette with shades of pink and a burgundy brush' },
];

function offerCard({ title, image, icon, text, alt, href }) {
  const inside = html`
    <span class="shot"><img src="/assets/story/${image}-560.webp" srcset="/assets/story/${image}-560.webp 560w, /assets/story/${image}.webp 1448w"
      sizes="(max-width: 480px) 90vw, (max-width: 999px) 46vw, 290px" width="1448" height="1086" loading="lazy" decoding="async" alt="${alt}"></span>
    ${lineIcon(icon)}
    <h3>${title}</h3>
    <p>${text}</p>`;
  // Only a card with a real page behind it is a link.
  return href ? html`<a class="offer" href="${href}">${inside}</a>` : html`<article class="offer">${inside}</article>`;
}

function story() {
  return html`
    <section class="story" aria-labelledby="story-title">
      <div class="story-intro">
        <div class="story-art">
          <div class="story-art-in">
            <img src="/assets/story/sisters.webp" srcset="/assets/story/sisters-1000.webp 1000w, /assets/story/sisters.webp 1774w"
              sizes="(max-width: 900px) 200vw, 1240px" width="1774" height="887" decoding="async" fetchpriority="high"
              alt="Two little sisters in burgundy dresses walking towards an arched burgundy door">
          </div>
        </div>
        <div class="story-copy">
          <img class="story-logo" src="/assets/logo-wine.png" width="720" height="459" alt="BrightBloom">
          <div class="divider" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg></div>
          <h1 id="story-title">
            <span class="line"><span>Turning Your Special Moments</span></span>
            <span class="line"><span>into <em>Beautiful Stories.</em></span></span>
          </h1>
          <p>At BrightBloom, we bring life’s most precious moments to life through personalised animations, bespoke illustrations and thoughtfully crafted digital invitations.</p>
          <p>Inspired by real people and genuine emotions, every creation is uniquely designed to tell your story in a memorable and meaningful way.</p>
        </div>
      </div>
      <div class="offers">${OFFERS.map(offerCard)}</div>
    </section>`;
}

/** A soft light that follows the mouse across a card. */
function startStory(root) {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  root.querySelectorAll('.offer').forEach((card) => card.addEventListener('pointermove', (e) => {
    const box = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - box.left}px`);
    card.style.setProperty('--my', `${e.clientY - box.top}px`);
  }));
}

const all = (...fns) => () => fns.forEach((fn) => fn && fn());

export function home(root) {
  root.innerHTML = String(html`
    ${story()}
    ${gallery()}
    ${howToOrder()}
    <section class="section narrow">
      <div class="section-head"><h2>Questions people ask</h2></div>
      ${faqList()}
    </section>
    ${contact()}`);
  startStory(root);
  const endGallery = startGallery(root);
  const endDust = startFairydust(root);
  return () => { endGallery(); endDust(); };
}

export function work(root) {
  root.innerHTML = String(html`
    <section class="section"><h1>Portfolio</h1><p class="lead">Vertical 9:16 videos and images. Tap one to see it full size.</p>
      ${carousel()}${workGrid()}</section>`);
  startGrid(root);
  return startReel(root);
}

export function shop(root) {
  root.innerHTML = String(html`
    <section class="section"><h1>Ready-made designs</h1>
      <p class="lead">Buy a finished design and add your names. Need your own characters? <a href="/order">Order a custom one</a>.</p>
      ${products()}</section>`);
  startProducts(root);
}

export function services(root) {
  const { prices } = state.site;
  const plans = [
    ['Package 1', ['Video', '2 characters', 'Normal logo'], aed(prices.package1)],
    ['Package 2', ['Video', '2 characters', 'Normal logo', 'Image'], aed(prices.package2)],
    ['Custom', ['Video', '2 characters', 'Choose your logo and image'], `From ${aed(prices.customBase)}`],
  ];
  root.innerHTML = String(html`
    <section class="section">
      <h1>Services</h1>
      <p class="lead">Choose a package, or build your own. Prices are in AED.</p>
      <div class="plans">
        ${plans.map(([title, items, price]) => html`
          <article class="glass card service">
            <h2 class="h3">${title}</h2><p class="price-big">${price}</p>
            <ul>${items.map((i) => html`<li>${i}</li>`)}</ul>
            <a class="btn" href="/order">Order now</a>
          </article>`)}
      </div>
    </section>
    <section class="section">
      <div class="section-head"><h2>Ready-made designs</h2><a href="/shop">View all</a></div>
      ${products()}
    </section>`);
  startProducts(root);
}

export function faq(root) {
  root.innerHTML = String(html`
    <section class="section narrow"><h1>Frequently asked questions</h1>${faqList()}</section>
    ${contact()}`);
}

export function contactPage(root) {
  root.innerHTML = String(contact());
}
