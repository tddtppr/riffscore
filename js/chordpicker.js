// Chord picker dialog: pick a root and a chord type, with a live guitar diagram.

import { CHORD_QUALITIES } from './theory.js';
import { t } from './i18n.js';
import { chordLabel, pcLabel } from './names.js';
import { guitarShape, diagramSvg } from './guitar.js';

const $ = (id) => document.getElementById(id);
const QUALITY_LABEL = {
  '': 'maj', m: 'm', '7': '7', maj7: 'maj7', m7: 'm7', dim: 'dim', sus4: 'sus4', '5': '5', m7b5: 'm7♭5',
  '9': '9', maj9: 'maj9', m9: 'm9', '13': '13', maj13: 'maj13', m13: 'm13',
};
const label = (q) => QUALITY_LABEL[q.id] ?? q.name ?? q.id;

/**
 * Open the picker. Resolves to {root, quality} to apply, 'reset' to restore the
 * detected chord, 'remove' to take the chord change off this beat (only offered
 * with `removable`), or null if cancelled.
 * keyChords: optional [{root, quality, numeral}] offered first, for quick picks.
 * where: label such as "Bar 3" or "Bar 3, beat 2". resetLabel: text of the reset button.
 */
export function pickChord({ chord, fifths, edited, bar, where = '', keyChords = null, resetLabel = t('Use detected'), removable = false }) {
  const dlg = $('chord-dlg');
  let root = chord.root >= 0 ? chord.root : 0;
  let quality = chord.root >= 0 ? chord.quality : '';
  let noChord = chord.root < 0;
  let bass = chord.root >= 0 && chord.bass != null && chord.bass !== chord.root ? chord.bass : null; // null = the root

  const roots = $('cp-roots'), quals = $('cp-quals'), jazz = $('cp-quals-jazz');
  roots.innerHTML = '';
  quals.innerHTML = '';
  jazz.innerHTML = '';
  for (let pc = 0; pc < 12; pc++) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: pcLabel(pc, fifths), className: 'chip' });
    b.onclick = () => { root = pc; noChord = false; update(); };
    b.dataset.pc = pc;
    roots.append(b);
  }
  for (const q of CHORD_QUALITIES) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label(q), className: 'chip' });
    b.onclick = () => { quality = q.id; noChord = false; update(); };
    b.dataset.q = q.id;
    (q.jazz ? jazz : quals).append(b);
  }
  const bassRow = $('cp-bass');
  bassRow.innerHTML = '';
  for (const pc of [null, ...Array.from({ length: 12 }, (_, i) => i)]) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: pc == null ? t('Root') : pcLabel(pc, fifths) });
    b.dataset.pc = pc == null ? '' : pc;
    b.onclick = () => { bass = pc; noChord = false; update(); };
    bassRow.append(b);
  }
  const nc = $('cp-nc');
  nc.onclick = () => { noChord = true; update(); };
  $('cp-reset').hidden = !edited;
  $('cp-reset').textContent = resetLabel;
  $('cp-remove').hidden = !removable;
  $('cp-bar').textContent = where || t('Bar {bar}', { bar });
  const keyRow = $('cp-key');
  keyRow.innerHTML = '';
  $('cp-key-wrap').hidden = !keyChords;
  for (const kc of keyChords || []) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip kc' });
    b.innerHTML = `${chordLabel(kc, fifths)}<small>${kc.numeral}</small>`;
    b.dataset.pc = kc.root; b.dataset.q = kc.quality;
    b.onclick = () => { root = kc.root; quality = kc.quality; bass = null; noChord = false; update(); };
    // Double-tap a key chord to apply it straight away.
    b.ondblclick = () => { root = kc.root; quality = kc.quality; bass = null; noChord = false; dlg.close('ok'); };
    keyRow.append(b);
  }

  function update() {
    const c = noChord ? { root: -1, quality: '' } : current();
    $('cp-name').textContent = chordLabel(c, fifths);
    roots.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && Number(b.dataset.pc) === root));
    [...quals.children, ...jazz.children].forEach((b) => b.classList.toggle('active', !noChord && b.dataset.q === quality));
    nc.classList.toggle('active', noChord);
    keyRow.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && bass == null && Number(b.dataset.pc) === root && b.dataset.q === quality));
    const effBass = bass == null || bass === root ? '' : String(bass);
    bassRow.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && b.dataset.pc === effBass));
    const shape = noChord ? null : guitarShape(root, quality);
    $('cp-preview').innerHTML = shape
      ? `<svg viewBox="-1 -1 36 48" width="54" height="72" class="score-svg">${diagramSvg(shape, 0, 0)}</svg>` : '';
  }
  function current() {
    return bass == null || bass === root ? { root, quality } : { root, quality, bass };
  }
  update();

  return new Promise((resolve) => {
    dlg.onclose = () => {
      const v = dlg.returnValue;
      if (v === 'ok') resolve(noChord ? { root: -1, quality: '' } : current());
      else if (v === 'reset') resolve('reset');
      else if (v === 'remove') resolve('remove');
      else resolve(null);
    };
    dlg.returnValue = '';
    dlg.showModal();
  });
}
