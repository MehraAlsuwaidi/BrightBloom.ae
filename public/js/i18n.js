// Arabic version of the site. The pages are written in English; when Arabic is chosen, every
// piece of text that appears is swapped using the lists in ar.js.
import { PHRASES, PATTERNS } from './ar.js';

const KEY = 'bb_lang';
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const lang = stored() === 'ar' ? 'ar' : 'en';

export function switchLang() {
  try { localStorage.setItem(KEY, lang === 'ar' ? 'en' : 'ar'); } catch { /* private browsing: nothing to remember */ }
  location.reload();
}

/** The Arabic for a piece of English, or the text unchanged if there is none (for example, a name). */
export function t(text) {
  if (lang !== 'ar') return text;
  if (text === ', ') return '، ';
  const key = String(text).replace(/\s+/g, ' ').trim();
  if (!key) return text;
  if (Object.hasOwn(PHRASES, key)) return PHRASES[key];
  for (const [pattern, build] of PATTERNS) {
    const found = key.match(pattern);
    if (found) return build(found, t);
  }
  return text;
}

const ATTRIBUTES = ['placeholder', 'aria-label', 'alt', 'title'];
const skipped = (el) => !el || el.closest('[translate="no"], script, style, textarea');

function textNode(node) {
  if (skipped(node.parentElement)) return;
  const english = node.nodeValue;
  const arabic = t(english);
  if (arabic === english) return;
  node.nodeValue = `${english.match(/^\s*/)[0]}${arabic}${english.match(/\s*$/)[0]}`;
}

function element(el) {
  if (skipped(el) && el.tagName !== 'TEXTAREA') return;
  for (const name of ATTRIBUTES) {
    const english = el.getAttribute(name);
    if (!english) continue;
    const arabic = t(english);
    if (arabic !== english) el.setAttribute(name, arabic);
  }
}

function translate(root) {
  if (root.nodeType === Node.TEXT_NODE) return textNode(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return undefined;
  element(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) textNode(node);
    else element(node);
  }
  return undefined;
}

export function startLanguage() {
  if (lang !== 'ar') return;
  document.documentElement.lang = 'ar';
  document.documentElement.dir = 'rtl';
  document.title = t(document.title);
  translate(document.body);
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach(translate);
      else if (change.type === 'characterData') textNode(change.target);
      else element(change.target);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributeFilter: ATTRIBUTES });
}
