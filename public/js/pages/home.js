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

const lineIcon = (path) => html`<span class="ring"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span>`;

const SERVICES_WE_OFFER = [
  ['M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h16M4 16h4M16 8h4M16 16h4',
    'Personalised Animations', "Beautifully animated stories featuring your loved ones, crafted to celebrate life's most precious moments."],
  ['M5 4a1 1 0 0 1 1-1h13v18H6a1 1 0 0 1-1-1V4Zm0 13h14m-7-4-2.700-2.600a1.800 1.800 0 0 1 2.700-2.400 1.800 1.800 0 0 1 2.700 2.400L12 13Z',
    'Emotional Storytelling', 'Meaningful storylines thoughtfully written around your family, your memories and your unique journey.'],
  ['M12 3a9 9 0 1 0 0 18c1.400 0 2-.8 2-1.700 0-1.300-1-1.500-1-2.500 0-.8.700-1.300 1.500-1.300H17a4 4 0 0 0 4-4C21 6.600 17 3 12 3ZM7.500 12v.01M9.500 7.800v.01M14 7v.01M17.500 10v.01',
    'Bespoke Design', 'Custom-made videos and illustrations, individually designed to reflect your vision and personal style.'],
  ['M4 9h16v12H4zM3 6h18v3H3zM12 6v15M12 6S10.500 2.500 8.500 3s0 3 3.500 3Zm0 0s1.500-3.500 3.500-3 0 3-3.500 3Z',
    'Ready-to-Personalise Collection', 'Beautifully curated video templates, digital invitations and e-cards for every special occasion.'],
];

function story() {
  return html`
    <section class="story">
      <div class="glass card">
        <p class="eyebrow">What We Do</p>
        <h2>Every Moment, a Little Magic</h2>
        <ul class="offers">
          ${SERVICES_WE_OFFER.map(([path, title, text]) => html`
            <li>${lineIcon(path)}<div><h3>${title}</h3><p>${text}</p></div></li>`)}
        </ul>
      </div>
      <div class="glass card about">
        <p class="eyebrow">About</p>
        <h2>About BrightBloom</h2>
        <p class="tagline">Every special moment deserves a beautiful story.</p>
        <p>At BrightBloom, we bring your most precious memories to life through personalised animations, bespoke illustrations and thoughtfully crafted digital invitations. Inspired by real people and genuine emotions, every creation is designed to reflect your unique story.</p>
        <p>From little beginnings to life's biggest milestones, we create more than designs — we create memories to treasure forever.</p>
      </div>
    </section>`;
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
