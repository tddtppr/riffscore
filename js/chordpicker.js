// Chord picker dialog: pick a root and a chord type, with a live guitar diagram.

import { CHORD_QUALITIES, chordName, pcName } from './theory.js';
import { guitarShape, diagramSvg } from './guitar.js';

const $ = (id) => document.getElementById(id);
const QUALITY_LABEL = { '': 'maj', m: 'm', '7': '7', maj7: 'maj7', m7: 'm7', dim: 'dim', sus4: 'sus4', '5': '5', m7b5: 'm7♭5' };

/**
 * Open the picker. Resolves to {root, quality} to apply, 'reset' to restore the
 * detected chord, or null if cancelled.
 */
export function pickChord({ chord, fifths, edited, bar }) {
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
  $('cp-bar').textContent = `Bar ${bar}`;

  function update() {
    const c = noChord ? { root: -1, quality: '' } : { root, quality };
    $('cp-name').textContent = chordName(c, fifths);
    roots.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && Number(b.dataset.pc) === root));
    quals.querySelectorAll('button').forEach((b) => b.classList.toggle('active', !noChord && b.dataset.q === quality));
    nc.classList.toggle('active', noChord);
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
