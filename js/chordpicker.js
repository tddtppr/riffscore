// Chord picker dialog: pick a root and a chord type, with a live guitar diagram.

import { CHORD_QUALITIES, chordName, pcName } from './theory.js';
import { guitarShape, diagramSvg } from './guitar.js';

const $ = (id) => document.getElementById(id);
const QUALITY_LABEL = { '': 'maj', m: 'm', '7': '7', maj7: 'maj7', m7: 'm7', dim: 'dim', sus4: 'sus4', '5': '5', m7b5: 'm7♭5' };

/**
 * Open the picker. Resolves to {root, quality} to apply, 'reset' to restore the
 * detected chord, or null if cancelled.
 * keyChords: optional [{root, quality, numeral}] offered first, for quick picks.
 * where: label such as "Bar 3" or "Bar 3, beat 2". resetLabel: text of the reset button.
 */
export function pickChord({ chord, fifths, edited, bar, where = '', keyChords = null, resetLabel = 'Use detected' }) {
  const dlg = $('chord-dlg');
  let root = chord.root >= 0 ? chord.root : 0;
  let quality = chord.root >= 0 ? chord.quality : '';
  let noChord = chord.root < 0;

  const roots = $('cp-roots'), quals = $('cp-quals');
  roots.innerHTML = '';
  quals.innerHTML = '';
  for (let pc = 0; pc < 12; pc++) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: pcName(pc, fifths), className: 'chip' });
    b.onclick = () => { root = pc; noChord = false; update(); };
    b.dataset.pc = pc;
    roots.append(b);
  }
  for (const q of CHORD_QUALITIES) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: QUALITY_LABEL[q.id], className: 'chip' });
    b.onclick = () => { quality = q.id; noChord = false; update(); };
    b.dataset.q = q.id;
    quals.append(b);
  }
  const nc = $('cp-nc');
  nc.onclick = () => { noChord = true; update(); };
  $('cp-reset').hidden = !edited;
  $('cp-reset').textContent = resetLabel;
  $('cp-bar').textContent = where || `Bar ${bar}`;
  const keyRow = $('cp-key');
  keyRow.innerHTML = '';
  $('cp-key-wrap').hidden = !keyChords;
  for (const kc of keyChords || []) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip kc' });
    b.innerHTML = `${chordName(kc, fifths)}<small>${kc.numeral}</small>`;
    b.dataset.pc = kc.root; b.dataset.q = kc.quality;
    b.onclick = () => { root = kc.root; quality = kc.quality; noChord = false; update(); };
    // Double-tap a key chord to apply it straight away.
    b.ondblclick = () => { root = kc.root; quality = kc.quality; noChord = false; dlg.close('ok'); };
    keyRow.append(b);
  }

  function update() {
    const c = noChord ? { root: -1, quality: '' } : { root, quality };
    $('cp-name').textContent = chordName(c, fifths);
    roots.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && Number(b.dataset.pc) === root));
    quals.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && b.dataset.q === quality));
    nc.classList.toggle('active', noChord);
    keyRow.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && Number(b.dataset.pc) === root && b.dataset.q === quality));
    const shape = noChord ? null : guitarShape(root, quality);
    $('cp-preview').innerHTML = shape
      ? `<svg viewBox="-1 -1 36 48" width="54" height="72" class="score-svg">${diagramSvg(shape, 0, 0)}</svg>` : '';
  }
  update();

  return new Promise((resolve) => {
    dlg.onclose = () => {
      const v = dlg.returnValue;
      if (v === 'ok') resolve(noChord ? { root: -1, quality: '' } : { root, quality });
      else if (v === 'reset') resolve('reset');
      else resolve(null);
    };
    dlg.returnValue = '';
    dlg.showModal();
  });
}
