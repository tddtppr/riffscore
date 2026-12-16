// "Spice" for jazz backing tracks: re-harmonise a progression the way a jazz
// player would, with richer chords (9ths, 11ths, 13ths, altered dominants) and,
// spicier still, extra changes that walk into the next chord: a ii–V in front of
// it, a dominant a half step above it, or a tritone substitute for its V.
//
// Works on a list of chords [{start, dur, root, quality}] in beats that covers the
// track end to end. The track loops, so the last chord leads into the first.
// Choices come from a seeded random generator: the same seed gives the same chords.

import { mod12 } from './theory.js';
import { N_ } from './i18n.js';

export const SPICE_LABELS = [N_('Plain'), N_('Spicy'), N_('Extra spicy')];

const DOMINANT = new Set(['7', '9', '13', '7b9', '7#9', '7#11', '7b5', '7#5', '13b9', '7alt']);
const MINORISH = new Set(['m', 'm7', 'm9', 'm11', 'm13', 'm6', 'm7b5', 'dim', 'dim7']);
const isDom = (q) => DOMINANT.has(q);
/** Does `a` resolve to `b` down a fifth (G7 → C) or down a half step (D♭7 → C)? */
const fifthDown = (a, b) => mod12(b.root - a.root) === 5;
const halfDown = (a, b) => mod12(b.root - a.root) === 11;

function seeded(seed) {
  let s = ((seed >>> 0) ^ 0x9e3779b9) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

/**
 * @param {{start:number, dur:number, root:number, quality:string}[]} chords
 * @param {{level:number, seed?:number, beatsPerBar?:number}} opts level 0 (plain), 1 (spicy) or 2 (extra spicy)
 * @returns the new chord list (the input is not changed)
 */
export function spiceChords(chords, { level = 0, seed = 1, beatsPerBar = 4 } = {}) {
  const list = chords.filter((c) => c.root >= 0).map((c) => ({ ...c }));
  if (!level || list.length < 2 || list.length !== chords.length) return chords.map((c) => ({ ...c }));
  const rand = seeded(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const n = list.length;
  // Chords per bar, so the extra changes stop at three in a bar.
  const M = beatsPerBar;
  const perBar = new Map();
  for (const c of list) perBar.set(Math.floor(c.start / M), (perBar.get(Math.floor(c.start / M)) || 0) + 1);
  const room = (c, add) => {
    const bar = Math.floor((c.start + c.dur - 1) / M);
    if ((perBar.get(bar) || 0) + add > 3) return false;
    perBar.set(bar, (perBar.get(bar) || 0) + add);
    return true;
  };

  // 1. Extra changes in front of each chord change.
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = list[i], prev = list[(i + n - 1) % n], next = list[(i + 1) % n];
    if (next.root === c.root && next.quality === c.quality) { out.push(c); continue; }
    // Extra spicy: a V going down a fifth becomes its tritone substitute (Dm7 G7 C → Dm7 D♭7 C).
    // Not a dominant that is home base, as in a blues: only a short one, or one after its ii.
    const functional = c.dur <= 2 || (MINORISH.has(prev.quality) && fifthDown(prev, c));
    if (level >= 2 && isDom(c.quality) && fifthDown(c, next) && functional && !c.targeted && rand() < 0.45) { c.root = mod12(c.root + 6); c.sub = true; }
    const leads = isDom(c.quality) && (fifthDown(c, next) || halfDown(c, next));
    const isII = !isDom(c.quality) && isDom(next.quality) && fifthDown(c, next); // already ii → V
    const targetMinor = MINORISH.has(next.quality);
    // A ii–V into the next chord over the last two beats: three chords in the bar.
    if (!leads && !isII && c.dur >= 3 && rand() < (level >= 2 ? 0.7 : 0.35) && room(c, 2)) {
      const v = { root: mod12(next.root + 7), quality: targetMinor ? '7b9' : '7', dur: 1, approach: true };
      if (level >= 2 && rand() < 0.35) { v.root = mod12(v.root + 6); v.sub = true; } // ii – subV
      const ii = { root: mod12(next.root + 2), quality: targetMinor ? 'm7b5' : 'm7', dur: 1 };
      c.dur -= 2;
      next.targeted = true; // walked into: it keeps its root
      out.push(c, { ...ii, start: c.start + c.dur }, { ...v, start: c.start + c.dur + 1 });
      continue;
    }
    // A dominant a half step above the next chord, on the last beat.
    if (c.dur >= 2 && !halfDown(c, next) && rand() < (level >= 2 ? 0.45 : 0.25) && room(c, 1)) {
      c.dur -= 1;
      next.targeted = true;
      out.push(c, { start: c.start + c.dur, dur: 1, root: mod12(next.root + 1), quality: '7', sub: true });
      continue;
    }
    out.push(c);
  }

  // 2. Colour: richer versions of each chord, chosen by where it's going.
  for (let i = 0; i < out.length; i++) {
    const c = out[i], next = out[(i + 1) % out.length];
    const toMinor = MINORISH.has(next.quality);
    const resolving = fifthDown(c, next) || halfDown(c, next);
    const xs = level >= 2;
    switch (c.quality) {
      case '': c.quality = pick(['6/9', 'maj9', ...(xs ? ['maj7#11'] : ['6'])]); break;
      case 'maj7': c.quality = pick(xs ? ['maj9', '6/9', 'maj7#11', 'maj13'] : ['maj9', '6/9', 'maj7']); break;
      case 'm': c.quality = pick(['m9', 'm6', ...(xs ? ['m11'] : [])]); break;
      case 'm7': c.quality = pick(xs ? ['m9', 'm11', 'm13'] : ['m9', 'm7', 'm11']); break;
      case 'dim': c.quality = 'dim7'; break;
      case '7': case '9': case '13':
        if (c.sub && !resolving) c.quality = pick(['7#11', '9']);
        else if (c.sub) c.quality = pick(['7#11', '9', ...(xs ? ['7#11'] : [])]);
        else if (!resolving) c.quality = pick(xs ? ['9', '13', '7#11'] : ['9', '13']); // a dominant that stays (blues)
        else if (toMinor) c.quality = pick(xs ? ['7b9', '7alt', '7#9'] : ['7b9', '7b9', '13b9']);
        else c.quality = pick(xs ? ['13', '13b9', '7alt', '7#9', '9'] : ['13', '9', '13', '7b9']);
        break;
      default: break; // m7♭5, sus and the rest stay as they are
    }
    // A substitute dominant resolves down a half step: spell it with a flat (D♭7, not C♯7).
    if (c.sub) c.flat = true;
    delete c.sub; delete c.approach; delete c.targeted;
  }
  return out;
}
