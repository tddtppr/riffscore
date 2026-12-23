// Tunings for the stringed instruments: the open strings (MIDI, in the order the
// strings sit on the instrument, low string first) used by the tuner, tabs and
// chord diagrams. The first tuning of each instrument is its standard one.
//
// `short` marks a banjo's short fifth string: it starts at the fifth fret, so
// chord shapes and tabs only ever play it open.

import { N_ } from './i18n.js';

export const TUNINGS = {
  guitar: [
    { id: 'standard', label: N_('Standard'), strings: [40, 45, 50, 55, 59, 64] },
    { id: 'dropD', label: N_('Drop D'), strings: [38, 45, 50, 55, 59, 64] },
    { id: 'halfDown', label: N_('Half step down'), strings: [39, 44, 49, 54, 58, 63] },
    { id: 'dadgad', label: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
    { id: 'openG', label: N_('Open G'), strings: [38, 43, 50, 55, 59, 62] },
    { id: 'openD', label: N_('Open D'), strings: [38, 45, 50, 54, 57, 62] },
  ],
  bass: [
    { id: 'standard', label: N_('Standard'), strings: [28, 33, 38, 43] },
    { id: 'five', label: N_('5-string'), strings: [23, 28, 33, 38, 43] },
    { id: 'dropD', label: N_('Drop D'), strings: [26, 33, 38, 43] },
  ],
  violin: [
    { id: 'standard', label: N_('Standard'), strings: [55, 62, 69, 76], fretless: true },
  ],
  ukulele: [
    { id: 'standard', label: N_('Standard (high G)'), strings: [67, 60, 64, 69] },
    { id: 'lowG', label: N_('Low G'), strings: [55, 60, 64, 69] },
    { id: 'baritone', label: N_('Baritone'), strings: [50, 55, 59, 64] },
    { id: 'dTuning', label: N_('D tuning'), strings: [69, 62, 66, 71] },
  ],
  mandolin: [
    { id: 'standard', label: N_('Standard'), strings: [55, 62, 69, 76] },
  ],
  banjo: [
    { id: 'openG', label: N_('Open G'), strings: [67, 50, 55, 59, 62], short: 0 },
    { id: 'doubleC', label: N_('Double C'), strings: [67, 48, 55, 60, 62], short: 0 },
    { id: 'openD', label: N_('Open D'), strings: [66, 50, 54, 57, 62], short: 0 },
    { id: 'gModal', label: N_('G modal (sawmill)'), strings: [67, 50, 55, 60, 62], short: 0 },
  ],
};

/** Instruments with frets: they get tabs and chord diagrams. */
export const FRETTED = ['guitar', 'bass', 'ukulele', 'mandolin', 'banjo'];
/** Instruments that strum chords, so chord diagrams make sense for them. */
export const CHORDAL = ['guitar', 'ukulele', 'mandolin', 'banjo'];

/** A tuning by instrument and id; the standard one if the id is unknown; null for instruments without strings. */
export function tuningOf(instrument, id) {
  const list = TUNINGS[instrument];
  if (!list) return null;
  return list.find((x) => x.id === id) || list[0];
}

const LETTERS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** A string's note name without its octave, as theory.js writes it ('Eb', 'F#'). */
export const stringLetter = (midi) => LETTERS[((midi % 12) + 12) % 12];

/**
 * The pitch range to listen in for an instrument ({minF, maxF} from theory.js),
 * widened down to a low tuning's lowest string (Drop D, a five-string bass).
 */
export function pitchRange(inst, tuning, a4 = 440) {
  const minF = inst.minF, maxF = inst.maxF;
  if (!tuning) return { minF, maxF, a4 };
  const low = a4 * 2 ** ((Math.min(...tuning.strings) - 69) / 12);
  return { minF: Math.min(minF, Math.floor(low * 0.93)), maxF, a4 };
}
