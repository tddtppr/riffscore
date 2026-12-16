// Translations: find every English string, and keep locales/xx.json in step.
//
//   node tools/i18n.js list [lang]        numbered strings (only those lang lacks)
//   node tools/i18n.js merge lang file     add "N text" lines (plurals: "N.one text")
//   node tools/i18n.js review lang         English and translation side by side
//   node tools/i18n.js check               what each language is missing
//
// Add --pages to work on the privacy notice and statistics page instead
// (privacy.html, stats.html and the t() calls in their scripts), which have
// their own files, locales/pages/xx.json, so the app doesn't load them.
//
// Strings come from index.html (text, the attributes js/i18n.js translates, and
// sentences with inline markup as one unit, exactly as translatePage() sees
// them) and from js/ (literal arguments of t(), tn() and N_()). The numbers in
// `list` are only for writing a batch: a language file is keyed by hash(English).

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { hash, squash, wordy, isUnit, LANGS, I18N_ATTRS, VOID, SKIP } from '../js/i18n.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SETS = {
  app: { html: ['index.html'], js: true, dir: 'locales' },
  pages: { html: ['privacy.html', 'stats.html'], js: false, dir: join('locales', 'pages') },
};
let SET = SETS.app;
/** Work on another group of strings ('app' or 'pages'). */
export function useSet(name) { SET = SETS[name]; }

// ---------- HTML ----------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#'
  ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
  : ENT[e] ?? m));
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A small parser for our own (well-formed) pages: {tag, attrs, kids} with text as strings. */
export function parseHtml(src) {
  const root = { tag: '#root', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { top.kids.push(decode(m[5])); continue; }
    if (m[1]) {
      const tag = m[1].toLowerCase();
      const i = stack.map((n) => n.tag).lastIndexOf(tag);
      if (i > 0) stack.length = i;
      continue;
    }
    if (!m[2]) continue; // comment, doctype
    const tag = m[2].toLowerCase(), attrs = {};
    for (const a of (m[3] || '').matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    }
    const el = { tag, attrs, kids: [] };
    top.kids.push(el);
    if (tag === 'script' || tag === 'style') { // raw text up to the end tag
      const end = src.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      re.lastIndex = end < 0 ? src.length : end;
      continue;
    }
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  return root;
}

const plainMarkup = (el) => el.kids.map((k) => (typeof k === 'string' ? escText(k)
  : VOID.has(k.tag) ? `<${k.tag}>` : `<${k.tag}>${plainMarkup(k)}</${k.tag}>`)).join('');

const find = (el, tag) => {
  if (el.tag === tag) return el;
  for (const k of el.kids) if (typeof k !== 'string') { const f = find(k, tag); if (f) return f; }
  return null;
};

/** The strings translatePage() looks up in a page, in document order. */
export function htmlStrings(src) {
  const doc = parseHtml(src), out = [];
  const add = (s, where) => out.push({ en: s, where });
  const title = find(doc, 'title');
  if (title) add(squash(title.kids.join('')), 'title');
  const attrs = (el) => { for (const a of I18N_ATTRS) if (el.attrs[a] && wordy(el.attrs[a])) add(squash(el.attrs[a]), `@${a}`); };
  const walk = (el) => {
    if (SKIP.has(el.tag) || el.attrs.translate === 'no') return;
    attrs(el);
    const ownText = el.kids.some((k) => typeof k === 'string' && k.trim());
    const childTags = el.kids.filter((k) => typeof k !== 'string').map((k) => k.tag);
    if (isUnit(ownText, childTags, 'data-i18n' in el.attrs)) {
      add(squash(plainMarkup(el)), `<${el.tag}>`);
      const inner = (e) => { for (const k of e.kids) if (typeof k !== 'string') { attrs(k); inner(k); } };
      inner(el);
      return;
    }
    for (const k of el.kids) {
      if (typeof k !== 'string') walk(k);
      else if (wordy(k)) add(squash(k), 'text');
    }
  };
  const body = find(doc, 'body');
  if (body) walk(body);
  return out;
}

// ---------- JS ----------

const LIT = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\x60(?:[^\x60\\$]|\\.)*\x60)`;
const unquote = (lit) => new Function(`return ${lit}`)();

/** Literal strings passed to t(), N_() and tn() in a source file. */
export function jsStrings(src, file) {
  const out = [];
  const one = new RegExp(String.raw`\b(?:t|N_)\(\s*` + LIT, 'g');
  for (const m of src.matchAll(one)) out.push({ en: unquote(m[1]), where: file, at: m.index });
  const plural = new RegExp(String.raw`\btn\(\s*[^,()]+(?:\([^()]*\))?[^,()]*,\s*` + LIT + String.raw`\s*,\s*` + LIT, 'g');
  for (const m of src.matchAll(plural)) out.push({ en: unquote(m[2]), one: unquote(m[1]), where: file, at: m.index });
  return out.sort((a, b) => a.at - b.at);
}

/** Every string to translate, once each, in a stable order: the pages, then js/ by file name. */
export function allStrings() {
  const seen = new Map();
  const put = (s) => {
    const prev = seen.get(s.en);
    if (prev) { if (s.one && !prev.one) prev.one = s.one; return; }
    seen.set(s.en, { en: s.en, one: s.one, where: s.where });
  };
  for (const f of SET.html) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    htmlStrings(src).forEach(put);
    // A page's own inline scripts (the app's code is in js/).
    for (const m of src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) jsStrings(m[1], f).forEach(put);
  }
  if (SET.js) {
    const dir = join(ROOT, 'js');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'i18n.js').sort()) {
      jsStrings(readFileSync(join(dir, f), 'utf8'), `js/${f}`).forEach(put);
    }
  }
  return [...seen.values()].map((s, i) => ({ ...s, n: i + 1, key: hash(s.en) }));
}

// ---------- Language files ----------

export const localePath = (lang) => join(ROOT, SET.dir, `${lang}.json`);
export const readLocale = (lang) => (existsSync(localePath(lang)) ? JSON.parse(readFileSync(localePath(lang), 'utf8')) : {});
export const pluralForms = (lang) => new Intl.PluralRules(lang).resolvedOptions().pluralCategories;

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const tags = (s) => [...s.matchAll(/<\/?([a-z]+)>/g)].map((m) => m[0]).sort().join('');

/** Problems with one language: missing strings, and translations whose {placeholders} or tags differ. */
export function problems(lang, strings = allStrings(), dict = readLocale(lang)) {
  const out = [];
  for (const s of strings) {
    const v = dict[s.key];
    if (v == null) { out.push({ n: s.n, en: s.en, issue: 'missing' }); continue; }
    const forms = s.one ? (typeof v === 'object' ? pluralForms(lang).map((c) => v[c]) : [null]) : [typeof v === 'string' ? v : null];
    if (forms.some((f) => typeof f !== 'string')) { out.push({ n: s.n, en: s.en, issue: s.one ? `needs forms ${pluralForms(lang).join(' ')}` : 'not a string' }); continue; }
    for (const f of forms) {
      if (placeholders(f) !== placeholders(s.en) && !(s.one && placeholders(f) === placeholders(s.en).replace(/(^|,)n(,|$)/, '$1$2').replace(/^,|,$/g, ''))) {
        out.push({ n: s.n, en: s.en, issue: `placeholders: ${f}` });
      }
      if (tags(f) !== tags(s.en)) out.push({ n: s.n, en: s.en, issue: `tags: ${f}` });
    }
  }
  return out;
}

function list(lang) {
  const strings = allStrings(), dict = lang ? readLocale(lang) : {};
  if (lang) console.log(`# ${lang}: plural forms ${pluralForms(lang).join(' ')}`);
  for (const s of strings) {
    if (lang && dict[s.key] != null) continue;
    if (s.one) { console.log(`${s.n}.one\t${s.one}`); console.log(`${s.n}.other\t${s.en}`); } else console.log(`${s.n}\t${s.en}`);
  }
}

function merge(lang, file) {
  const strings = allStrings(), byN = new Map(strings.map((s) => [s.n, s]));
  const dict = readLocale(lang);
  let added = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^(\d+)(?:\.(\w+))?[\t ]+(\S.*)$/.exec(line.replace(/\r$/, ''));
    if (!m) { if (line.trim() && !line.startsWith('#')) console.warn(`? ${line}`); continue; }
    const s = byN.get(Number(m[1]));
    if (!s) { console.warn(`no string ${m[1]}`); continue; }
    if (m[2]) {
      if (!s.one) { console.warn(`${m[1]} is not a plural`); continue; }
      dict[s.key] = typeof dict[s.key] === 'object' && dict[s.key] ? dict[s.key] : {};
      dict[s.key][m[2]] = m[3];
    } else {
      if (s.one) { console.warn(`${m[1]} is a plural: give ${m[1]}.other etc.`); continue; }
      dict[s.key] = m[3];
    }
    added++;
  }
  // Keep only current strings, in source order.
  const out = {};
  for (const s of strings) if (dict[s.key] != null) out[s.key] = dict[s.key];
  mkdirSync(dirname(localePath(lang)), { recursive: true });
  // One string per line, so diffs stay readable.
  const lines = Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
  writeFileSync(localePath(lang), `{\n${lines.join(',\n')}\n}\n`);
  const left = problems(lang, strings, out);
  console.log(`${lang}: ${added} merged, ${Object.keys(out).length}/${strings.length} strings, ${left.length} problems`);
  for (const p of left.slice(0, 30)) console.log(`  ${p.n} ${p.issue}: ${p.en.slice(0, 70)}`);
}

function review(lang) {
  const dict = readLocale(lang);
  for (const s of allStrings()) {
    const v = dict[s.key];
    console.log(`${s.n}\t${s.en}\n\t${v == null ? '— missing —' : typeof v === 'string' ? v : JSON.stringify(v)}\n`);
  }
}

function check() {
  const strings = allStrings();
  console.log(`${strings.length} strings`);
  for (const { code } of LANGS) {
    if (code === 'en') continue;
    const p = problems(code, strings);
    console.log(`${code}: ${p.length ? `${p.length} problems` : 'complete'}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  if (args.includes('--pages')) useSet('pages');
  const [cmd, a, b] = args.filter((x) => x !== '--pages');
  if (cmd === 'list') list(a);
  else if (cmd === 'merge' && a && b) merge(a, b);
  else if (cmd === 'review' && a) review(a);
  else if (cmd === 'check') check();
  else console.log('usage: node tools/i18n.js [--pages] list [lang] | merge lang file | review lang | check');
}
