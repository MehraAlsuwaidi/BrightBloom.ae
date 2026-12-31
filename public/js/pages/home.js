import { html, state, media, aed, lightbox, reducedMotion, isVideo } from '../core.js';

// ---------- Hero: one large word with a fan of 9:16 cards cutting through it ----------
function hero() {
  const slides = state.site.slides;
  if (!slides.length) return html``;
  return html`
    <section class="hero" aria-roledescription="carousel" aria-label="Featured">
      <h1 class="giant" data-word></h1>
      <div class="fan" data-fan>
        ${slides.map((s, i) => html`<figure class="fan-card" data-i="${i}">${media(s.media, s.word)}</figure>`)}
      </div>
      <div class="hero-foot">
        <div class="hero-controls" ${slides.length < 2 ? 'hidden' : ''}>
          ${slides.map((s, i) => html`<button class="dot" data-dot="${i}" aria-label="Show ${s.word}"></button>`)}
          <button class="round" data-hero-play></button>
        </div>
      </div>
    </section>`;
}

/** Timer shared by both carousels: autoplay, pause button, pause while touched or off screen. */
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

function startHero(root) {
  const section = root.querySelector('.hero');
  if (!section) return () => {};
  const slides = state.site.slides;
  const cards = [...section.querySelectorAll('.fan-card')];
  const word = section.querySelector('[data-word]');
  let at = 0;
  const show = (i) => {
    at = (i + slides.length) % slides.length;
    cards.forEach((card, n) => { card.dataset.pos = Math.min((n - at + slides.length) % slides.length, 3); });
    word.textContent = slides[at].word;
    // Longer words are set smaller so they stay on one line.
    word.style.setProperty('--letters', Math.max(slides[at].word.length, 6));
    word.classList.remove('swap');
    void word.offsetWidth;
    word.classList.add('swap');
    section.querySelectorAll('[data-dot]').forEach((d, n) => d.setAttribute('aria-current', n === at));
    playOnly(cards, at);
  };
  show(0);
  const step = (d) => show(at + d);
  section.querySelectorAll('[data-dot]').forEach((d) => d.addEventListener('click', () => show(Number(d.dataset.dot))));
  swipe(section.querySelector('[data-fan]'), step);
  return autoplay(section, section.querySelector('[data-hero-play]'), step, 5000).stop;
}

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

function bento() {
  const { prices, works } = state.site;
  const feature = works[1] || works[0];
  return html`
    <section class="bento">
      <div class="panel glass">
        ${feature && html`<div class="banner">${media(feature.media, feature.title)}</div>`}
        <dl class="price-list">
          <div><dt>Package 1</dt><dd>${aed(prices.package1)}</dd></div>
          <div><dt>Package 2, with image</dt><dd>${aed(prices.package2)}</dd></div>
          <div><dt>Custom, from</dt><dd>${aed(prices.customBase)}</dd></div>
        </dl>
      </div>
      <div class="panel quote">
        <p>Your people, drawn into a story made to be shared.</p>
        <a class="btn" href="/order">Order now</a>
      </div>
      <div class="panel glass">
        <h2 class="h3">How an order works</h2>
        <ol class="steps">
          <li><b>Send your request</b><span>Choose a package and see the price.</span></li>
          <li><b>We approve it</b><span>You get a notification.</span></li>
          <li><b>Pay and download</b><span>Pay with Ziina, then save your files.</span></li>
        </ol>
      </div>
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

// ---------- The storybook section under the hero: About, then what we do ----------
const SPARKLE = 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z';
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
              sizes="(max-width: 900px) 200vw, 1240px" width="1774" height="887" decoding="async"
              alt="Two little sisters in burgundy dresses walking towards an arched burgundy door">
          </div>
          <span class="glints" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        </div>
        <div class="story-copy">
          <img class="story-logo" src="/assets/logo-wine.png" width="720" height="459" alt="BrightBloom">
          <div class="divider" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="${SPARKLE}"/></svg></div>
          <h2 id="story-title">
            <span class="line"><span>Turning Your Special Moments</span></span>
            <span class="line"><span>into <em>Beautiful Stories.</em></span></span>
          </h2>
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
    ${hero()}
    ${story()}
    ${bento()}
    <section class="section narrow">
      <h2>What BrightBloom does</h2>
      <p>We make custom vertical (9:16) videos and images with your characters and logo. On this website you can see our work, price an order in AED, send a request, buy ready-made designs and download your finished files.</p>
      <p>Signing in with Google or your mobile number lets us save your orders, show their status and notify you about them. From Google we receive only your name and email address. <a href="/privacy">Read the privacy policy</a>.</p>
    </section>
    <section class="section">
      <div class="section-head"><h2>Recent work</h2><a href="/work">View all</a></div>
      ${carousel()}
    </section>
    <section class="section">
      <div class="section-head"><h2>Ready-made designs</h2><a href="/shop">View all</a></div>
      ${products()}
    </section>
    <section class="section narrow">
      <div class="section-head"><h2>Questions people ask</h2></div>
      ${faqList()}
    </section>
    ${contact()}`);
  startProducts(root);
  startStory(root);
  return all(startHero(root), startReel(root));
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
