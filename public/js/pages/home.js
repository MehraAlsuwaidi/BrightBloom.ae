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
        <div class="hero-text">
          <p data-subtitle></p>
          <div class="actions">
            <a class="btn" href="/order">Order now</a>
            <a class="btn light" href="/work">See my work</a>
          </div>
        </div>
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
    section.querySelector('[data-subtitle]').textContent = slides[at].subtitle;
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

const all = (...fns) => () => fns.forEach((fn) => fn && fn());

export function home(root) {
  root.innerHTML = String(html`
    ${hero()}
    ${bento()}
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
    <section class="section"><h1>My work</h1><p class="lead">Vertical 9:16 videos and images. Tap one to see it full size.</p>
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

export function faq(root) {
  root.innerHTML = String(html`
    <section class="section narrow"><h1>Frequently asked questions</h1>${faqList()}</section>
    ${contact()}`);
}

export function contactPage(root) {
  root.innerHTML = String(contact());
}

// Google sign-in asks for this page. Keep it true: update it if the site starts collecting anything else.
export function privacy(root) {
  const { whatsapp, instagram } = state.site;
  root.innerHTML = String(html`
    <section class="section narrow policy">
      <h1>Privacy policy</h1>
      <p>This explains what BrightBloom collects when you use this website, and why. Last updated 30 December 2026.</p>

      <h2 class="h3">What we collect</h2>
      <ul>
        <li>When you sign in with Google: your name and email address. We never see your Google password.</li>
        <li>When you sign in by phone: your mobile number, and your name if you give it.</li>
        <li>When you order: your name, mobile number, the occasion, date, description and any photos you upload.</li>
        <li>About your orders: what you chose, the price, the status and whether it is paid.</li>
      </ul>

      <h2 class="h3">How we use it</h2>
      <p>To sign you in, make and deliver your design, contact you about your order, take payment and keep a record of sales. We do not sell your information or use it for advertising. We do not publish your photos or your design without asking you.</p>

      <h2 class="h3">Companies that handle it for us</h2>
      <ul>
        <li>Vercel hosts the website and stores uploaded files.</li>
        <li>Turso stores accounts and orders.</li>
        <li>Google provides sign-in and the fonts on this site.</li>
        <li>Twilio sends sign-in codes by text message.</li>
        <li>Ziina processes payments. Your card details go to Ziina and are not stored by us.</li>
      </ul>
      <p>Some of these companies keep data outside the United Arab Emirates.</p>

      <h2 class="h3">Cookies</h2>
      <p>One cookie keeps you signed in for up to 30 days. An unfinished order form is remembered in your browser until you close the tab. We use no advertising or tracking cookies.</p>

      <h2 class="h3">Photos of other people</h2>
      <p>Only upload photos you have permission to share. For a child, you need the permission of a parent or guardian.</p>

      <h2 class="h3">Your choices</h2>
      <p>You can ask to see, correct or delete your information and photos. Records we must keep by law, such as payments, may be kept longer. Contact us on <a href="https://wa.me/${whatsapp}" target="_blank" rel="noopener">WhatsApp</a> or <a href="${instagram}" target="_blank" rel="noopener">Instagram</a>.</p>
    </section>`);
}
