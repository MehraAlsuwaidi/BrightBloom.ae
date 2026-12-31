// Questions as letters: a paper slides out of a sealed envelope for the chosen topic, with the ways to
// reach us underneath. The answers are the ones kept in the admin panel.
import { gsap } from './vendor/gsap.js';
import { html, state, reducedMotion } from './core.js';
import { lang } from './i18n.js';
import { attachBubble } from './bubble.js';
import { icon, SPARKLE } from './gallery.js';
import { startLetterDust } from './fairydust.js';

// Short tab names for the usual questions. A question of your own uses the tab name set in the admin panel.
const TOPICS = [
  [/how do i order/i, 'Ordering'],
  [/\bpay/i, 'Payment'],
  [/character/i, 'Characters'],
  [/size/i, 'File sizes'],
  [/receive|deliver/i, 'Delivery'],
];
const topic = (faq) => faq.topic || TOPICS.find(([words]) => words.test(faq.question))?.[1] || faq.question;

const sparkle = html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${SPARKLE}"/></svg>`;
const INSTAGRAM = html`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor" stroke="none"/></svg>`;

export function faqLetter() {
  const { faqs, whatsapp, instagram } = state.site;
  return html`
    <section class="section faq-show" id="contact" aria-labelledby="faq-title">
      <header class="how-head">
        <h2 id="faq-title"><span class="line"><span>Frequently Asked Questions</span></span></h2>
        <div class="divider" aria-hidden="true">${sparkle}</div>
      </header>
      ${faqs.length > 0 && html`
        <div class="topics-wrap">
          <div class="topics" role="tablist" aria-label="Question topics">
            ${faqs.map((faq, i) => html`<button type="button" role="tab" class="topic" id="topic-${faq.id}" aria-controls="faq-panel" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${topic(faq)}</button>`)}
          </div>
        </div>
        <div class="letter-scene">
          <div id="faq-panel" role="tabpanel" aria-labelledby="topic-${faqs[0].id}" aria-live="polite">
            <div class="letter-stage">
              <div class="letter-slot">
                <div class="letter-paper">
                  <img src="/assets/faq/paper.webp" alt="" width="1672" height="941" loading="lazy" decoding="async" draggable="false">
                  <div class="letter-text">
                    ${faqs.map((faq, i) => html`
                      <div class="letter-page ${i === 0 ? 'is-current' : ''}">
                        <div>
                          <h3>${faq.question}</h3>
                          <span class="letter-rule" aria-hidden="true">${sparkle}</span>
                          <p>${faq.answer}</p>
                        </div>
                      </div>`)}
                  </div>
                </div>
              </div>
              <img class="letter-env" src="/assets/faq/envelope.webp" alt="" width="1672" height="941" loading="lazy" decoding="async" draggable="false">
            </div>
            <div class="letter-more">
              ${faqs.map((faq, i) => html`<p class="${i === 0 ? 'is-current' : ''}">${faq.answer}</p>`)}
            </div>
          </div>
          <div class="letter-nav">
            <button type="button" class="orb letter-arrow previous" data-step="-1" aria-label="Previous question">${icon('previous')}</button>
            <div class="letter-dots">
              ${faqs.map((faq, i) => html`<button type="button" class="letter-dot" data-dot="${i}" aria-label="${faq.question}" aria-current="${i === 0}"></button>`)}
            </div>
            <button type="button" class="orb letter-arrow next" data-step="1" aria-label="Next question">${icon('next')}</button>
          </div>
        </div>`}
      <div class="ask">
        <h3>Still have a question?</h3>
        <a class="orb ask-chat" href="https://wa.me/${whatsapp}" target="_blank" rel="noopener"><span class="ask-mark" aria-hidden="true"></span>Chat on WhatsApp</a>
        <span class="ask-rule" aria-hidden="true"></span>
        <a class="ask-follow" href="${instagram}" target="_blank" rel="noopener">${INSTAGRAM}<span dir="ltr">@brightbloom.ae</span></a>
      </div>
    </section>`;
}

export function startFaq(root) {
  const section = root.querySelector('.faq-show');
  if (!section) return () => {};
  // The same WhatsApp mark as the floating button.
  const mark = document.querySelector('#whatsapp svg');
  if (mark) section.querySelector('.ask-mark').append(mark.cloneNode(true));

  const scene = section.querySelector('.letter-scene');
  if (!scene) return () => {};
  const row = section.querySelector('.topics');
  const tabs = [...row.querySelectorAll('[role=tab]')];
  const panel = scene.querySelector('#faq-panel');
  const stage = scene.querySelector('.letter-stage');
  const paper = scene.querySelector('.letter-paper');
  const text = scene.querySelector('.letter-text');
  const pages = [...text.children];
  const more = scene.querySelector('.letter-more');
  const dots = [...scene.querySelectorAll('[data-dot]')];
  const count = tabs.length;
  const way = lang === 'ar' ? -1 : 1;
  const still = reducedMotion();
  const dust = startLetterDust(scene, stage);

  let selected = 0;
  let shown = 0;
  let change;
  let entrance;
  const bubble = attachBubble(row, 'faq', '[role=tab]', () => tabs[selected]);

  function show() {
    shown = selected;
    for (const list of [pages, [...more.children]]) list.forEach((el, i) => el.classList.toggle('is-current', i === shown));
  }

  /** Bring a tab to the middle of its scrolling row, without moving the page. */
  function centre(tab, smooth = !still) {
    const inside = row.parentElement;
    const a = tab.getBoundingClientRect();
    const b = inside.getBoundingClientRect();
    inside.scrollBy({ left: a.left + a.width / 2 - b.left - b.width / 2, behavior: smooth ? 'smooth' : 'auto' });
  }

  function go(next) {
    const to = ((next % count) + count) % count;
    if (to === selected) return;
    selected = to;
    tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', i === to); tab.tabIndex = i === to ? 0 : -1; });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', i === to));
    panel.setAttribute('aria-labelledby', tabs[to].id);
    bubble.moveTo(tabs[to]);
    centre(tabs[to]);
    entrance?.progress(1);
    // One change at a time: a quick second choice carries on from wherever the paper is.
    change?.kill();
    if (still) { show(); return; }
    const words = [text, more];
    change = gsap.timeline()
      .to(words, { opacity: 0, duration: 0.16, ease: 'power1.out' })
      .to(paper, { yPercent: 24, duration: 0.26, ease: 'power2.in' }, '<')
      .add(() => { show(); dust.burst(); })
      .to(paper, { yPercent: 0, duration: 0.42, ease: 'power3.out' })
      .to(words, { opacity: 1, duration: 0.3 }, '-=0.22');
  }

  // When a letter is too long for the paper at this width, every answer moves below the envelope,
  // so the layout does not jump from one question to the next.
  function fit() {
    scene.classList.remove('is-long');
    const room = text.clientHeight;
    scene.classList.toggle('is-long', pages.some((page) => page.firstElementChild.offsetHeight > room + 1));
  }
  let waiting = 0;
  const refit = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(fit); };
  const resized = new ResizeObserver(() => { refit(); centre(tabs[selected], false); });
  resized.observe(stage);
  document.fonts?.ready.then(refit);

  tabs.forEach((tab, i) => tab.addEventListener('click', () => go(i)));
  dots.forEach((dot, i) => dot.addEventListener('click', () => go(i)));
  scene.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => go(selected + Number(b.dataset.step))));
  // Arrow keys, following the reading direction.
  section.addEventListener('keydown', (e) => {
    const step = { ArrowRight: way, ArrowLeft: -way }[e.key];
    const inTabs = row.contains(e.target);
    if (!step && !(inTabs && (e.key === 'Home' || e.key === 'End'))) return;
    e.preventDefault();
    go(e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : selected + step);
    if (inTabs) tabs[selected].focus({ preventScroll: true });
  });

  // A sideways swipe on the letter turns to the next question.
  let from = null;
  panel.addEventListener('pointerdown', (e) => { from = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY }; });
  panel.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(e.clientY - from.y)) return;
    from = null;
    go(selected + (dx < 0 ? way : -way));
  });
  for (const name of ['pointerup', 'pointercancel']) panel.addEventListener(name, () => { from = null; });

  // Arrival: heading, divider, topics, then the envelope and its letter.
  let watched;
  if (!still) {
    const find = (select) => section.querySelectorAll(select);
    entrance = gsap.timeline({ defaults: { ease: 'power3.out' }, paused: true })
      .from(find('.how-head .line > span'), { yPercent: 105, duration: 0.7 })
      .from(find('.how-head .divider'), { scaleX: 0, duration: 0.6 }, '-=0.45')
      .from(tabs, { opacity: 0, y: 10, duration: 0.35, stagger: 0.05, clearProps: 'opacity,transform' }, '-=0.35')
      .from(find('.letter-env'), { opacity: 0, duration: 0.5 }, '-=0.3')
      .from(paper, { yPercent: 46, duration: 1, ease: 'power2.out' }, '-=0.15')
      .from(paper, { opacity: 0, duration: 0.3 }, '<')
      .add(() => dust.burst(), '<0.15')
      .from([text, more], { opacity: 0, duration: 0.5 }, '-=0.3');
    watched = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      watched.disconnect();
      entrance.play();
    }, { rootMargin: '0px 0px -18% 0px' });
    watched.observe(stage);
    // Tabbing in shows everything at once.
    section.addEventListener('focusin', () => entrance.progress(1), { once: true });
  }

  return () => {
    cancelAnimationFrame(waiting);
    resized.disconnect();
    watched?.disconnect();
    change?.kill();
    entrance?.kill();
    dust.stop();
  };
}
