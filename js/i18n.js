// Translations. The English text is the key, as in gettext: code writes
// t('Could not play this recording.') and the page is written in English. A
// language file (locales/xx.json) maps hash(English) → translation, so a
// translation stops applying as soon as its English changes, and the test
// (test/i18n.test.js) finds it missing. tools/i18n.js lists, merges and
// reviews translations. No DOM needed: in Node (tests) everything is English.

/** Languages offered, by their own names. */
export const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'it', name: 'Italiano' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'pl', name: 'Polski' },
  { code: 'pt', name: 'Português' },
  { code: 'sv', name: 'Svenska' },
  { code: 'uk', name: 'Українська' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh-Hans', name: '简体中文' },
];
const CODES = new Set(LANGS.map((l) => l.code));
export const LANG_KEY = 'riffscore.lang';

let lang = 'en';
let dict = {};
let plural = new Intl.PluralRules('en');

export const currentLang = () => lang;

/** 32-bit FNV-1a of a string, base 36: the key a translation is stored under. */
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The language to use: a saved choice, else the first of the browser's that we have. */
export function pickLang(prefs = [], saved = null) {
  if (saved && CODES.has(saved)) return saved;
  for (const p of prefs) {
    const tag = String(p).toLowerCase();
    if (tag.startsWith('zh')) {
      if (/hant|-tw|-hk|-mo/.test(tag)) continue; // Traditional Chinese: not yet
      return 'zh-Hans';
    }
    const base = tag.split('-')[0];
    const hit = LANGS.find((l) => l.code === base);
    if (hit) return hit.code;
  }
  return 'en';
}

/** Use a language with its translations (an object as in locales/xx.json). */
export function setLanguage(code, translations = {}) {
  lang = CODES.has(code) ? code : 'en';
  dict = lang === 'en' ? {} : translations || {};
  plural = new Intl.PluralRules(lang);
}

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

/** Translate an English string; {name} placeholders are filled from vars. */
export function t(s, vars) {
  const v = dict[hash(s)];
  return fill(typeof v === 'string' ? v : s, vars);
}

const others = new Map();
/**
 * An English string in another language, without switching to it: the Language
 * dialog's Apply button speaks the language you picked. English if that
 * language's file can't be had.
 */
export async function tIn(code, s) {
  if (code === lang) return t(s);
  if (!CODES.has(code) || code === 'en') return s;
  if (!others.has(code)) {
    others.set(code, fetch(new URL(`../locales/${code}.json`, import.meta.url))
      .then((res) => { if (!res.ok) throw new Error(res.status); return res.json(); })
      .catch(() => { others.delete(code); return {}; }));
  }
  const v = (await others.get(code))[hash(s)];
  return typeof v === 'string' ? v : s;
}

/** A number in the current language's style. */
export const num = (n) => Number(n).toLocaleString(lang);

/**
 * A count: tn(3, '{n} bar', '{n} bars'). The English plural is the key; a
 * translation holds the forms its language needs ({one, few, many, other}).
 */
export function tn(n, one, other, vars = {}) {
  const v = dict[hash(other)];
  const s = v && typeof v === 'object' ? v[plural.select(n)] ?? v.other : n === 1 ? one : other;
  return fill(s, { n: num(n), ...vars });
}

/** Marks a string for translation where it's defined; translate it with t() where it's shown. */
export const N_ = (s) => s;

/**
 * Load and use a language. Falls back to English if its file can't be had
 * (offline). `set` names a separate group of strings: 'pages' is the privacy
 * notice and statistics page (locales/pages/xx.json), which the app never needs.
 */
export async function loadLanguage(code, set = '') {
  if (!CODES.has(code) || code === 'en') { setLanguage('en'); return 'en'; }
  try {
    const res = await fetch(new URL(`../locales/${set ? `${set}/` : ''}${code}.json`, import.meta.url));
    if (!res.ok) throw new Error(res.status);
    setLanguage(code, await res.json());
    return code;
  } catch {
    setLanguage('en');
    return 'en';
  }
}

// ---------- The page ----------
//
// Text nodes and the attributes below are translated in place. An element with
// text of its own and only inline markup inside (<b>, <a>, <small>…), or one
// marked data-i18n, is translated as a whole: its key is its content as plain
// markup, tags without attributes ("Press <b>▶</b> to hear…"), and the
// translation's tags take the attributes of the originals, in order. Elements
// marked translate="no", and <script>, <style>, <svg>, <textarea>, are skipped.

export const I18N_ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
export const INLINE = new Set(['b', 'strong', 'i', 'em', 'a', 'small', 'br', 'code', 'kbd', 'sup', 'sub']);
export const VOID = new Set(['br', 'input', 'img', 'hr', 'wbr', 'meta', 'link', 'source']);
export const SKIP = new Set(['script', 'style', 'svg', 'textarea', 'template']);

/** Collapse whitespace the way keys are written. */
export const squash = (s) => s.replace(/\s+/g, ' ').trim();
/** Is there anything to translate (two letters in a row, in any script)? */
export const wordy = (s) => /\p{L}{2}/u.test(s);

const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Does this element read as one sentence: text of its own plus only inline elements? */
export function isUnit(hasOwnText, childTags, marked) {
  return marked || (hasOwnText && childTags.length > 0 && childTags.every((tag) => INLINE.has(tag)));
}

function plainMarkup(el) {
  let s = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) s += escText(n.data);
    else if (n.nodeType === 1) {
      const tag = n.localName;
      s += VOID.has(tag) ? `<${tag}>` : `<${tag}>${plainMarkup(n)}</${tag}>`;
    }
  }
  return s;
}

/** Put a translated unit in place, reusing the original elements (ids, links, listeners). */
function applyUnit(el, html) {
  const originals = {};
  for (const o of el.querySelectorAll('*')) (originals[o.localName] ||= []).push(o);
  const used = {};
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const build = (from, into) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { into.append(n.data); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName, i = (used[tag] = (used[tag] || 0) + 1) - 1;
      const orig = originals[tag]?.[i];
      const target = orig || document.createElement(tag);
      if (!VOID.has(tag)) {
        target.replaceChildren();
        build(n, target);
      }
      into.append(target);
    }
  };
  const frag = document.createDocumentFragment();
  build(tpl.content, frag);
  el.replaceChildren(frag);
}

/** Translate a page (or part of one) in place. Does nothing in English. */
export function translatePage(root = document.body) {
  if (lang === 'en') return;
  const walk = (el) => {
    const tag = el.localName;
    if (SKIP.has(tag) || el.getAttribute('translate') === 'no') return;
    for (const a of I18N_ATTRS) {
      const v = el.getAttribute(a);
      if (v && wordy(v)) el.setAttribute(a, t(squash(v)));
    }
    const kids = [...el.childNodes];
    const ownText = kids.some((n) => n.nodeType === 3 && n.data.trim());
    const childTags = kids.filter((n) => n.nodeType === 1).map((n) => n.localName);
    if (isUnit(ownText, childTags, el.hasAttribute('data-i18n'))) {
      const key = squash(plainMarkup(el));
      const v = dict[hash(key)];
      if (typeof v === 'string') applyUnit(el, v);
      for (const c of el.querySelectorAll('*')) for (const a of I18N_ATTRS) {
        const av = c.getAttribute(a);
        if (av && wordy(av)) c.setAttribute(a, t(squash(av)));
      }
      return;
    }
    for (const n of kids) {
      if (n.nodeType === 1) walk(n);
      else if (n.nodeType === 3 && wordy(n.data)) {
        const key = squash(n.data), v = dict[hash(key)];
        if (typeof v === 'string') n.data = n.data.replace(/\S[\s\S]*\S|\S/, () => v);
      }
    }
  };
  walk(root);
}
