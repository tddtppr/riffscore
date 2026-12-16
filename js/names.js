// How note and chord names are shown: C D E (letters), Do Re Mi (solfège) or
// German (H for B, B for B♭). Display only: the score data, chord edits, share
// links and exports always use letters (theory.js chordName / pcName).

import { chordName, pcName, mod12 } from './theory.js';
import { t, N_, currentLang } from './i18n.js';

export const NOTE_STYLES = { letters: N_('C D E (letters)'), solfege: N_('Do Re Mi (solfège)'), german: N_('C D E … H (German)') };
export const NOTES_KEY = 'riffscore.notes';

let style = 'letters';

/** The usual style for a language. */
export function defaultNoteStyle(lang) {
  if (['fr', 'it', 'es'].includes(lang)) return 'solfege';
  if (['de', 'pl'].includes(lang)) return 'german';
  return 'letters';
}

export function setNoteStyle(s) { style = Object.hasOwn(NOTE_STYLES, s) ? s : 'letters'; }
export const noteStyle = () => style;

const SOLFEGE = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };

/** A note name as written by theory.js ('C#', 'Bb', 'F') in the chosen style. */
export function noteLabel(name) {
  const m = /^([A-G])([#b♯♭]?)$/.exec(name);
  if (!m || style === 'letters') return name;
  const [, letter, acc] = m;
  if (style === 'german') {
    if (letter === 'B' && (acc === 'b' || acc === '♭')) return 'B';
    if (letter === 'B') return `H${acc}`;
    return name;
  }
  const syl = letter === 'D' && currentLang() === 'fr' ? 'Ré' : SOLFEGE[letter];
  return syl + acc;
}

/** A pitch class's name in the chosen style. */
export const pcLabel = (pc, fifths = 0) => noteLabel(pcName(mod12(pc), fifths));

/** Rename the note names at the start of a chord name and after its slash. */
export function chordText(name) {
  if (style === 'letters') return name;
  const m = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(name);
  if (!m) return name;
  return noteLabel(m[1]) + m[2] + (m[3] ? `/${noteLabel(m[3])}` : '');
}

/** A chord's name as shown. */
export const chordLabel = (chord, fifths = 0) => chordText(chordName(chord, fifths));

/** Every chord in a string like "C | Am F | G7" renamed. */
export const chordsText = (s) => (style === 'letters' ? s : s.replace(/[A-G][#b]?[^\s|/]*(?:\/[A-G][#b]?)?/g, (c) => chordText(c)));

/** A key's name as shown: "A minor", "La mineur". */
export function keyLabel(key) {
  const tonic = noteLabel(key.name.replace(/ (major|minor)$/, ''));
  return key.mode === 'minor' ? t('{note} minor', { note: tonic }) : t('{note} major', { note: tonic });
}
