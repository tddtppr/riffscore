// Translations (i18n.js, names.js, tools/i18n.js): every language has every
// string, with the same {placeholders} and tags as the English.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { t, tn, hash, pickLang, setLanguage, LANGS } from '../js/i18n.js';
import { setNoteStyle, noteLabel, chordLabel, chordsText, keyLabel, defaultNoteStyle } from '../js/names.js';
import { makeKey } from '../js/theory.js';
import { allStrings, htmlStrings, jsStrings, problems, readLocale, useSet } from '../tools/i18n.js';

test('the browser language picks a translation; a saved choice wins', () => {
  assert.equal(pickLang(['de-AT', 'en']), 'de');
  assert.equal(pickLang(['pt-BR']), 'pt');
  assert.equal(pickLang(['zh-CN']), 'zh-Hans');
  assert.equal(pickLang(['zh-TW', 'ja']), 'ja');
  assert.equal(pickLang(['xx', 'fr-CA']), 'fr');
  assert.equal(pickLang(['xx']), 'en');
  assert.equal(pickLang(['de'], 'es'), 'es');
  assert.equal(pickLang(['de'], 'xx'), 'de');
});

test('t() fills placeholders, tn() picks the plural form of the language', () => {
  setLanguage('en');
  assert.equal(t('Bar {bar}', { bar: 3 }), 'Bar 3');
  assert.equal(tn(1, '{n} bar', '{n} bars'), '1 bar');
  assert.equal(tn(2, '{n} bar', '{n} bars'), '2 bars');
  setLanguage('pl', { [hash('{n} bars')]: { one: '{n} takt', few: '{n} takty', many: '{n} taktów', other: '{n} taktu' }, [hash('Bar {bar}')]: 'Takt {bar}' });
  assert.equal(tn(1, '{n} bar', '{n} bars'), '1 takt');
  assert.equal(tn(3, '{n} bar', '{n} bars'), '3 takty');
  assert.equal(tn(5, '{n} bar', '{n} bars'), '5 taktów');
  assert.equal(t('Bar {bar}', { bar: 2 }), 'Takt 2');
  assert.equal(t('Not translated'), 'Not translated');
  setLanguage('en');
});

test('note names: letters, solfège and German', () => {
  const am = { root: 9, quality: 'm7' }, bb = { root: 10, quality: '7' }, b = { root: 11, quality: '' };
  setNoteStyle('letters');
  assert.equal(chordLabel(am, 0), 'Am7');
  setNoteStyle('solfege');
  assert.equal(chordLabel(am, 0), 'Lam7');
  assert.equal(noteLabel('C#'), 'Do#');
  assert.equal(chordLabel({ root: 5, quality: '', bass: 9 }, 0), 'Fa/La');
  assert.equal(chordsText('C | Am F | G7'), 'Do | Lam Fa | Sol7');
  setNoteStyle('german');
  assert.equal(chordLabel(bb, -1), 'B7');
  assert.equal(chordLabel(b, 0), 'H');
  assert.equal(noteLabel('F#'), 'F#');
  assert.equal(keyLabel(makeKey(10, 'major')), 'B major');
  setNoteStyle('letters');
  assert.equal(keyLabel(makeKey(9, 'minor')), 'A minor');
  assert.equal(defaultNoteStyle('it'), 'solfege');
  assert.equal(defaultNoteStyle('de'), 'german');
  assert.equal(defaultNoteStyle('ja'), 'letters');
});

test('strings are found in the page and in the code', () => {
  const html = htmlStrings('<html><head><title>A title</title></head><body><p>Hello <b>you</b> there</p><button aria-label="Close it">✕</button><div translate="no">Skip me</div><svg><text>No</text></svg><label>Name <select><option>First one</option></select></label></body></html>');
  assert.deepEqual(html.map((s) => s.en), ['A title', 'Hello <b>you</b> there', 'Close it', 'Name', 'First one']);
  const js = jsStrings("t('One {n}'); N_(\"Two\"); tn(x.length, '{n} bar', '{n} bars'); set('no'); t(`Three`);", 'x.js');
  assert.deepEqual(js.map((s) => s.en), ['One {n}', 'Two', '{n} bars', 'Three']);
  assert.equal(js[2].one, '{n} bar');
});

test('every language has every string, with the same placeholders and markup', () => {
  const strings = allStrings();
  assert.ok(strings.length > 400, `${strings.length} strings`);
  assert.equal(new Set(strings.map((s) => s.key)).size, strings.length, 'two strings share a hash');
  for (const { code } of LANGS) {
    if (code === 'en') continue;
    const dict = readLocale(code);
    const p = problems(code, strings, dict);
    assert.equal(p.length, 0, `${code}: ${p.length} problems, e.g. ${p.slice(0, 3).map((x) => `#${x.n} ${x.issue} (${x.en.slice(0, 40)})`).join('; ')}`);
  }
});

test('the privacy notice and statistics page are translated in every language', () => {
  useSet('pages');
  try {
    const strings = allStrings();
    assert.ok(strings.length > 50, `${strings.length} strings`);
    assert.equal(new Set(strings.map((s) => s.key)).size, strings.length, 'two strings share a hash');
    for (const { code } of LANGS) {
      if (code === 'en') continue;
      const p = problems(code, strings, readLocale(code));
      assert.equal(p.length, 0, `pages ${code}: ${p.length} problems, e.g. ${p.slice(0, 3).map((x) => `#${x.n} ${x.issue} (${x.en.slice(0, 40)})`).join('; ')}`);
    }
  } finally {
    useSet('app');
  }
});
