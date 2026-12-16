// Renders a backing track for a generated progression (see progressions.js):
// drums, bass, chords and (for some styles) a soft pad, in a groove that suits
// the style, mixed offline in stereo with a little room reverb into a WAV file.
// Instrument samples come from sampler.js; drums are synthesized.

import { audioContext, encodeWav } from './audio.js';
import { loadSamples, playSample } from './sampler.js';
import { QUALITY_BY_ID, mod12, bassPc } from './theory.js';
import { N_ } from './i18n.js';
import { fullVoicing, upperVoicing, jazzVoicing, pan, sendToReverb } from './sound.js';

const RATE = 32000;

// Grooves. Positions are in beats within a bar; swing moves off-beat 8ths late.
// comp: [position, length] chord hits. drums: lists of positions per instrument.
const E8 = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
const S16 = Array.from({ length: 16 }, (_, i) => i / 4);
const E10 = Array.from({ length: 10 }, (_, i) => i / 2);
export const FEELS = {
  // pad: level of a soft sustained choir under the chords. fill: drum fill at the end of each pass.
  pop: { swing: 0, voice: 'piano', bass: 'pop', comp: [[0, 1.4], [1.5, 1], [2.5, 1.4]], drums: { kick: [0, 2, 2.5], snare: [1, 3], hat: E8 }, pad: 0.11, fill: true, openHat: true },
  rock: { swing: 0, voice: 'guitar', bass: 'eighths', comp: E8.map((p) => [p, 0.42]), drums: { kick: [0, 1.5, 2, 2.5], snare: [1, 3], hat: E8 }, loud: 1.1, pad: 0.06, fill: true, openHat: true },
  ballad: { swing: 0, voice: 'piano', bass: 'half', comp: 'arp', drums: { kick: [0, 2.5], snare: [2], hat: E8 }, soft: true, pad: 0.14, fill: true },
  shuffle: { swing: 1, voice: 'piano', bass: 'boogie', comp: [[0.5, 0.4], [1.5, 0.4], [2.5, 0.4], [3.5, 0.4]], drums: { kick: [0, 2], snare: [1, 3], hat: E8 }, pad: 0.05, fill: true },
  slowblues: { swing: 1, voice: 'piano', bass: 'walk', comp: [[0, 1.4], [1.5, 0.45], [2.5, 1.4], [3.5, 0.45]], drums: { kick: [0, 2], snare: [1, 3], hat: [0, 1, 2, 3].flatMap((b) => [b, b + 1 / 3, b + 2 / 3]) }, triplets: true, soft: true, pad: 0.09, fill: true },
  swing: { swing: 1, jazz: true, voice: 'piano', bass: 'walk', comp: [[0, 0.9], [1.5, 0.6]], drums: { ride: [0, 1, 1.5, 2, 3, 3.5], hat: [], pedal: [1, 3], kick: [] }, soft: true },
  funk: { swing: 0, voice: 'guitar', bass: 'funk', comp: [[0, 0.2], [0.75, 0.2], [1.5, 0.2], [2.25, 0.2], [2.75, 0.2], [3.5, 0.2]], drums: { kick: [0, 0.75, 2.5], snare: [1, 3], ghost: [1.75, 3.25], hat: S16 }, pad: 0.05, fill: true },
  bossa: { swing: 0, jazz: true, voice: 'guitar', bass: 'bossa', comp: [[0, 1.2], [1.5, 0.8], [2.5, 1.2]], drums: { kick: [0, 1.5, 2, 3.5], rim: [0, 1.5, 3], rim2: [1, 2.5], hat: E8 }, soft: true },
  son: { swing: 0, voice: 'piano', bass: 'tumbao', comp: [[0.5, 0.4], [1.5, 0.4], [2, 0.4], [3, 0.4], [3.5, 0.4]], drums: { clave: [0, 1.5, 3], clave2: [1, 2], hat: E8, kick: [1.5, 3.5] } },
  country: { swing: 0, voice: 'guitar', bass: 'rootfifth', comp: [[1, 0.5], [3, 0.5]], drums: { kick: [0, 2], snare: [1, 3], hat: E8 }, pad: 0.05, fill: true },
  // 3/4
  waltz: { swing: 0, voice: 'piano', bass: 'waltz', comp: [[1, 0.8], [2, 0.8]], drums: { kick: [0], rim: [1, 2], hat: [0, 1, 2] }, soft: true, pad: 0.1 },
  jazzwaltz: { swing: 1, jazz: true, voice: 'piano', bass: 'walk', comp: [[0, 0.8], [1.5, 0.5]], drums: { ride: [0, 1, 1.5, 2], pedal: [1, 2], kick: [] }, soft: true },
  // 5/4, felt as 3 + 2
  five: { swing: 0, voice: 'piano', bass: 'five', comp: [[0, 1.4], [1.5, 1], [3, 0.9], [4, 0.9]], drums: { kick: [0, 1.5, 3], snare: [2, 4], hat: E10 }, pad: 0.1, fill: true, openHat: true },
  jazzfive: { swing: 1, jazz: true, voice: 'piano', bass: 'walk', comp: [[0, 0.9], [1.5, 0.5], [3, 0.9]], drums: { ride: [0, 1, 1.5, 2, 3, 4, 4.5], pedal: [1, 3], kick: [] }, soft: true },
};

/** What plays the chords: 'piano', 'guitar' or 'organ' (auto: the groove's own). */
export const VOICE_LABELS = { auto: N_('Style default'), piano: N_('Piano'), guitar: N_('Guitar'), organ: N_('Organ') };
export const compVoice = (score, feel) => (['piano', 'guitar', 'organ'].includes(score.jam?.voice) ? score.jam.voice : feel.voice);

/** Names for the groove menu. */
export const FEEL_LABELS = {
  pop: N_('Pop'), rock: N_('Rock'), ballad: N_('Ballad'), shuffle: N_('Blues shuffle'), slowblues: N_('Slow blues'), swing: N_('Jazz swing'),
  funk: N_('Funk'), bossa: N_('Bossa nova'), son: N_('Son / salsa'), country: N_('Country'), waltz: N_('Waltz'), jazzwaltz: N_('Jazz waltz'),
  five: N_('Straight 5/4'), jazzfive: N_('Jazz 5/4'),
};

/** Small seeded random generator, so a given track always sounds the same. */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

const tones = (chord) => (QUALITY_BY_ID[chord.quality] || QUALITY_BY_ID['']).intervals;

/** Pick the octave of pitch class `pc` closest to `near`, within the bass range. */
function bassNote(pc, near, lo = 31, hi = 50) {
  let best = null;
  for (let m = lo; m <= hi; m++) if (mod12(m) === mod12(pc) && (best === null || Math.abs(m - near) < Math.abs(best - near))) best = m;
  return best;
}

/**
 * Bass line: [{beat, dur, midi}] for the whole score. style 'steady' plays the
 * groove's pattern as it is; 'varied' (the default for new tracks) plays it the
 * way a bassist would, with syncopation: see varyBass.
 */
export function bassLine(score, feel, rand, style = 'steady') {
  const notes = steadyBass(score, feel, rand);
  return style === 'varied' ? varyBass(score, feel, notes, rand) : notes;
}

// Straight grooves whose chord changes on a bar line can be pushed (played an eighth early).
const PUSHED = new Set(['pop', 'eighths', 'rootfifth', 'half', 'five']);

/**
 * Syncopation and variety, as a bassist plays:
 * - walking lines sometimes anticipate the next bar's chord on the "and" of the
 *   last beat, tied over the bar line, and now and then add a triplet "skip"
 *   note into the next beat; in a swing groove the first pass is in two (half
 *   notes) before going into four;
 * - straight grooves sometimes push a chord change, its root an eighth early.
 */
export function varyBass(score, feel, notes, rand) {
  const BEATS = score.beatsPerBar || 4;
  const at = (b) => score.chords.find((c) => b >= c.start && b < c.start + c.dur);
  const changeAt = (B) => { const c = at(B), p = at(B - 1); return c && p && c.start === B && c.root >= 0 && p.root >= 0 && (c.root !== p.root || c.quality !== p.quality); };
  let out = notes.map((n) => ({ ...n }));
  const total = score.measures * BEATS;

  if (feel.bass === 'walk') {
    // Two-feel for the first pass of a 4/4 swing tune that goes round more than once.
    const passBars = score.jam?.patternBars || score.measures;
    const twoBars = feel === FEELS.swing && BEATS === 4 && score.measures >= passBars * 2 ? passBars : 0;
    if (twoBars) {
      out = out.filter((n) => n.beat >= twoBars * BEATS);
      let near = 38;
      const two = [];
      for (let bar = 0; bar < twoBars; bar++) {
        for (const p of [0, 2]) {
          const b = bar * BEATS + p, c = at(b);
          if (!c || c.root < 0) continue;
          const next = at(b + 2);
          let pc = bassPc(c);
          if (c.start !== b) pc = next && next.start === b + 2 && next.root >= 0 ? bassPc(next) + 1 : c.root + 7; // the 5th, or a half step above the change
          const m = bassNote(pc, near);
          if (m == null) continue;
          two.push({ beat: b, dur: 1.9, midi: m });
          near = m;
        }
      }
      out = [...two, ...out];
    }
    out.sort((a, b) => a.beat - b.beat);
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const n = out[i], next = out[i + 1];
      res.push(n);
      if (n.beat < twoBars * BEATS || !next || !Number.isInteger(n.beat) || next.beat !== n.beat + 1) continue;
      const B = n.beat + 1;
      if (B % BEATS === 0 && changeAt(B) && rand() < 0.25) {
        // Anticipate: the next chord's root on the "and", held over the bar line.
        n.dur = 0.45;
        res.push({ beat: n.beat + 0.5, dur: 1.3, midi: next.midi }); // swung, it starts a triplet late
        i++; // the note on the bar line is tied into
      } else if (rand() < 0.14) {
        // A skip note: a triplet pickup a half step from the next note.
        n.dur = 0.4;
        res.push({ beat: n.beat + 0.5, dur: 0.3, midi: next.midi + (next.midi > n.midi ? -1 : 1) });
      }
    }
    return res;
  }

  if (PUSHED.has(feel.bass)) {
    for (const c of score.chords) {
      const B = c.start;
      if (B <= 0 || B % BEATS !== 0 || !changeAt(B) || rand() >= 0.3) continue;
      const on = out.find((n) => n.beat === B);
      if (!on) continue;
      out = out.filter((n) => n !== on && n.beat !== B - 0.5);
      for (const n of out) if (n.beat < B - 0.5 && n.beat + n.dur > B - 0.55) n.dur = Math.max(0.2, B - 0.55 - n.beat);
      out.push({ beat: B - 0.5, dur: on.dur + 0.5, midi: on.midi });
    }
    out.sort((a, b) => a.beat - b.beat);
  }
  return out.filter((n) => n.beat < total);
}

function steadyBass(score, feel, rand) {
  const BEATS = score.beatsPerBar || 4;
  const out = [];
  const at = (b) => score.chords.find((c) => b >= c.start && b < c.start + c.dur) || score.chords[score.chords.length - 1];
  const total = score.measures * BEATS;
  let prev = 40, barStart = 0;
  const push = (beat, dur, pc) => {
    if (beat - barStart >= BEATS - 1e-6) return; // pattern steps past a short (3/4) bar
    if (at(beat).root < 0) return; // no chord: the bass rests
    const m = bassNote(pc, prev);
    if (m == null) return;
    out.push({ beat, dur, midi: m });
    prev = m;
  };
  for (let bar = 0; bar < score.measures; bar++) {
    const b0 = bar * BEATS;
    barStart = b0;
    const rootAt = (p) => bassPc(at(b0 + p)); // the slash note for F/A
    switch (feel.bass) {
      case 'eighths': for (const p of E8) push(b0 + p, 0.45, rootAt(p)); break;
      case 'pop': push(b0, 1.4, rootAt(0)); push(b0 + 1.5, 0.45, rootAt(1.5)); push(b0 + 2, 1.4, rootAt(2)); push(b0 + 3.5, 0.45, rootAt(3.5)); break;
      case 'half': push(b0, 1.9, rootAt(0)); push(b0 + 2, 1.9, rootAt(2)); break;
      case 'rootfifth': for (const p of [0, 2]) { const c = at(b0 + p); const fifth = p === 2 && c.start < b0 + 2; push(b0 + p, 0.9, fifth ? c.root + 7 : bassPc(c)); } break;
      case 'bossa': for (const p of [0, 2]) { const c = at(b0 + p); push(b0 + p, 1.4, bassPc(c)); push(b0 + p + 1.5, 0.45, c.root + 7); } break;
      case 'tumbao': { const c = at(b0 + 1.5), n = at(b0 + 4 < total ? b0 + 4 : b0 + 3); push(b0 + 1.5, 1.4, c.root + 7); push(b0 + 3, 1, bassPc(n)); break; }
      case 'funk': { // root, syncopated root, octave pop, then root, 7th and 5th
        push(b0, 0.4, rootAt(0)); push(b0 + 0.75, 0.2, rootAt(0.75));
        const low = prev; if (at(b0 + 1.5).root >= 0) out.push({ beat: b0 + 1.5, dur: 0.2, midi: low + 12 });
        const c = at(b0 + 3), seventh = tones(c).includes(10) ? 10 : 7;
        push(b0 + 2.5, 0.4, rootAt(2.5)); push(b0 + 3.25, 0.2, c.root + seventh); push(b0 + 3.5, 0.3, at(b0 + 3.5).root + 7);
        break;
      }
      case 'boogie': {
        // Root, 3rd, 5th, 6th going up, then the 7th, 6th, 5th, 3rd coming down.
        const c = at(b0), iv = tones(c), third = iv.includes(3) ? 3 : 4;
        const up = (bar - Math.floor(c.start / BEATS)) % 2 === 0;
        const steps = up ? [0, third, 7, 9] : [10, 9, 7, third];
        steps.forEach((s, i) => push(b0 + i, 0.9, i === 0 && s === 0 ? bassPc(at(b0)) : at(b0 + i).root + s));
        break;
      }
      case 'waltz': { const c = at(b0); push(b0, 0.95, bar % 2 && c.start < b0 ? c.root + 7 : bassPc(c)); break; }
      case 'five': { // 3 + 2: root, pickup, root on the "and", then the 5th
        push(b0, 1.4, rootAt(0)); push(b0 + 1.5, 0.45, rootAt(1.5)); push(b0 + 3, 0.9, rootAt(3));
        const c = at(b0 + 4); push(b0 + 4, 0.9, c.start === b0 + 4 ? bassPc(c) : c.root + 7);
        break;
      }
      case 'walk':
      default: {
        for (let i = 0; i < BEATS; i++) {
          const b = b0 + i, c = at(b), next = b + 1 < total ? at(b + 1) : score.chords[0];
          const changeNext = next !== c || b + 1 >= total;
          if (c.root < 0) continue;
          if (b === c.start) { push(b, 0.95, bassPc(c)); continue; }
          if (changeNext && next.root >= 0) { // approach the next root by a half step from above or below
            const target = bassNote(bassPc(next), prev);
            out.push({ beat: b, dur: 0.95, midi: target + (rand() < 0.5 ? -1 : 1) });
            prev = target;
            continue;
          }
          const iv = tones(c);
          const choices = [iv[1], iv[2], iv[3] ?? 12, 2].filter((x) => x != null);
          push(b, 0.95, c.root + choices[Math.floor(rand() * choices.length)]);
        }
      }
    }
  }
  return out.filter((n) => n.beat < total);
}

/** Chord hits: [{beat, dur, midis}] for the whole score. voice: what plays them. */
export function compPart(score, feel, rand, voice = feel.voice) {
  const BEATS = score.beatsPerBar || 4;
  const out = [];
  const at = (b) => score.chords.find((c) => b >= c.start - 1e-6 && b < c.start + c.dur - 1e-6 && c.root >= 0);
  // Jazz grooves on piano or organ: rootless voicings that move smoothly from chord to chord.
  let prev = null;
  const voicing = (c) => {
    if (voice === 'guitar') return fullVoicing(c, 'guitar');
    if (feel.jazz || voice === 'organ') return (prev = jazzVoicing(c, prev));
    return fullVoicing(c, 'piano');
  };
  const sustained = voice === 'organ' && feel.comp === 'arp'; // an organ holds a ballad's chords
  for (let bar = 0; bar < score.measures; bar++) {
    const b0 = bar * BEATS;
    if (feel.comp === 'arp' && !sustained) {
      for (const p of E8) {
        if (p >= BEATS) break;
        const c = at(b0 + p); if (!c) continue;
        const v = upperVoicing(c), idx = [0, 1, 2, 1, 3, 1, 2, 1][E8.indexOf(p)] % v.length;
        out.push({ beat: b0 + p, dur: 0.9, midis: [v[idx]] });
      }
      const c = at(b0); if (c) out.push({ beat: b0, dur: BEATS - 0.1, midis: fullVoicing(c, 'piano').filter((m) => m < 57), quiet: true });
      continue;
    }
    const pattern = sustained ? [[0, BEATS]] : feel.comp;
    const hits = [];
    for (const [p, len] of pattern) {
      if (p >= BEATS) continue;
      hits.push({ p, len });
    }
    // A chord that starts where the pattern has no hit (quick changes) gets one of its own.
    for (const c of score.chords) {
      if (c.root < 0 || c.start < b0 || c.start >= b0 + BEATS) continue;
      const p = c.start - b0;
      if (!hits.some((h) => h.p >= p - 1e-6 && h.p < p + 0.5)) hits.push({ p, len: sustained ? c.dur : Math.min(0.9, c.dur * 0.9), own: true });
    }
    hits.sort((x, y) => x.p - y.p);
    for (const { p, len, own } of hits) {
      const c = at(b0 + p); if (!c) continue;
      // Let go before the next chord comes in.
      const dur = Math.min(len, c.start + c.dur - (b0 + p) - 0.05);
      if (dur <= 0.05) continue;
      out.push({ beat: b0 + p, dur, midis: voicing(c), accent: p % 1 === 0 || own, skip: voice === 'piano' && !own && rand() < 0.04 });
    }
  }
  return out.filter((h) => !h.skip);
}

/** Sustained pad notes: the chord around middle C, struck each bar. */
export function padPart(score) {
  const BEATS = score.beatsPerBar || 4;
  const out = [];
  for (const c of score.chords) {
    if (c.root < 0) continue;
    const notes = tones(c).slice(0, 3).map((x) => 55 + mod12(c.root + x - 55)).sort((a, b) => a - b);
    for (let b = c.start; b < c.start + c.dur; b += BEATS) out.push({ beat: b, dur: Math.min(BEATS, c.start + c.dur - b), midis: notes });
  }
  return out;
}

// ---------- synthesized drums ----------
function noiseBuffer(ac) {
  const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
  return b;
}

/** A small synthesized kit. Each piece has its own place in the stereo picture. */
function drumKit(ac, bus, rand) {
  const noise = noiseBuffer(ac);
  const where = (p, wet = 0) => { const n = pan(ac, p, bus); if (wet) sendToReverb(ac, n, wet); return n; };
  const out = { kick: where(0), snare: where(0.05, 0.22), hat: where(0.4), ride: where(-0.35, 0.15), perc: where(0.3, 0.12), tom: where(0, 0.15), crash: where(-0.2, 0.2) };
  const env = (g, t, level, decay) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + decay); };
  const noiseHit = (dest, t, level, decay, type, freq, q = 1) => {
    const src = ac.createBufferSource(); src.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); env(g, t, level, decay);
    src.connect(f).connect(g).connect(dest); src.start(t, rand() * 0.8); src.stop(t + decay + 0.05);
  };
  const tone = (dest, t, level, decay, f0, f1, type = 'sine') => {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.6);
    const g = ac.createGain(); env(g, t, level, decay);
    o.connect(g).connect(dest); o.start(t); o.stop(t + decay + 0.05);
  };
  return {
    kick: (t, v = 1) => { tone(out.kick, t, 0.95 * v, 0.4, 150, 45); noiseHit(out.kick, t, 0.12 * v, 0.012, 'highpass', 2500); },
    snare: (t, v = 1) => { noiseHit(out.snare, t, 0.42 * v, 0.2, 'bandpass', 1800, 0.6); noiseHit(out.snare, t, 0.18 * v, 0.12, 'highpass', 5000); tone(out.snare, t, 0.32 * v, 0.11, 230, 170, 'triangle'); },
    ghost: (t, v = 1) => noiseHit(out.snare, t, 0.07 * v, 0.07, 'bandpass', 2200, 0.8),
    hat: (t, v = 1) => noiseHit(out.hat, t, 0.11 * v, 0.045, 'highpass', 8000),
    openHat: (t, v = 1) => noiseHit(out.hat, t, 0.1 * v, 0.28, 'highpass', 7000),
    ride: (t, v = 1) => { noiseHit(out.ride, t, 0.09 * v, 0.5, 'bandpass', 6500, 1.4); tone(out.ride, t, 0.03 * v, 0.45, 3200, 3150, 'triangle'); },
    pedal: (t, v = 1) => noiseHit(out.hat, t, 0.06 * v, 0.06, 'highpass', 6000),
    crash: (t, v = 1) => { noiseHit(out.crash, t, 0.16 * v, 1.6, 'highpass', 4500); noiseHit(out.crash, t, 0.08 * v, 0.9, 'bandpass', 3000, 0.6); },
    tom: (t, v = 1, pitch = 1) => { tone(out.tom, t, 0.55 * v, 0.3, 190 * pitch, 110 * pitch); noiseHit(out.tom, t, 0.05 * v, 0.05, 'bandpass', 1200); },
    rim: (t, v = 1) => tone(out.perc, t, 0.22 * v, 0.04, 1700, 1600, 'square'),
    clave: (t, v = 1) => tone(out.perc, t, 0.32 * v, 0.06, 2500, 2450, 'sine'),
    sticks: (t, v = 1) => tone(out.perc, t, 0.4 * v, 0.03, 2800, 2600, 'square'),
  };
}

// ---------- synthesized organ ----------

// A drawbar organ in the classic jazz setting (16', 5 1/3' and 8' out, a little 4'),
// with the percussive 3rd-harmonic "pop" on each chord and a rotating speaker's
// slow wobble. Harmonics are relative to the 16' pipe, so a note sounds an octave
// below its own pitch in the wave and is played at half frequency.
const ORGAN_LEVEL = 0.075;
function organVoice(ac, dest, rand) {
  const n = 9, real = new Float32Array(n), imag = new Float32Array(n);
  imag[1] = 0.9; imag[2] = 1; imag[3] = 0.75; imag[4] = 0.3; imag[6] = 0.12; imag[8] = 0.08;
  const wave = ac.createPeriodicWave(real, imag);
  // Rotating speaker: a little tremolo and a gentle sweep across the stereo picture.
  const out = ac.createGain(); out.gain.value = 1;
  const panner = pan(ac, 0, dest);
  out.connect(panner);
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.8; // "chorale" speed
  const depth = ac.createGain(); depth.gain.value = 0.12;
  lfo.connect(depth).connect(out.gain);
  if (panner.pan) { const sweep = ac.createGain(); sweep.gain.value = 0.35; lfo.connect(sweep).connect(panner.pan); }
  lfo.start(0);
  return {
    play(midi, t, dur, level) {
      const f = 440 * 2 ** ((midi - 69) / 12);
      const o = ac.createOscillator(), g = ac.createGain();
      o.setPeriodicWave(wave); o.frequency.value = f / 2;
      o.detune.value = (rand() - 0.5) * 4; // tonewheels are never quite in tune
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.006);
      g.gain.setValueAtTime(level, t + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
      o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.08);
      // Percussion: the 3rd harmonic (2 2/3'), dying away quickly.
      const p = ac.createOscillator(), pg = ac.createGain();
      p.frequency.value = f * 3;
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.exponentialRampToValueAtTime(level * 0.35, t + 0.004);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      p.connect(pg).connect(out); p.start(t); p.stop(t + 0.3);
    },
  };
}

// ---------- rendering ----------

/** Fallback when instrument samples can't be loaded (offline before first use). */
function synthNote(ac, out, midi, t, dur, level, type) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(level * 0.4, t + Math.min(0.3, dur));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.15);
}

/**
 * Render the backing track for a score from jamScore(). Resolves to a stereo WAV Blob.
 * @param {{drums?:boolean, bass?:boolean, chords?:boolean, seed?:number}} parts
 */
export async function renderBacking(score, { drums = true, bass = true, chords = true, seed = 1 } = {}) {
  const feel = FEELS[score.jam.feel] || FEELS.pop;
  const BEATS = score.beatsPerBar || 4;
  const rand = rng(seed);
  const spb = 60 / score.tempo, lead = score.jam.lead, total = score.measures * BEATS;
  const passBars = score.jam.patternBars || score.measures;
  const swingAt = (beat) => {
    const frac = beat - Math.floor(beat);
    return feel.swing && Math.abs(frac - 0.5) < 1e-6 ? beat + 1 / 6 : beat;
  };
  const time = (beat) => lead + swingAt(beat) * spb;
  const seconds = lead + total * spb + 2.5;

  const bassNotes = bass ? bassLine(score, feel, rand, score.jam.bassStyle || 'steady') : [];
  const voice = compVoice(score, feel);
  const hits = chords ? compPart(score, feel, rand, voice) : [];
  const pads = chords && feel.pad && voice !== 'organ' ? padPart(score) : []; // an organ is its own pad

  // Instrument samples, decoded once by the page's audio context (buffers work in any context).
  let samples = true;
  try {
    const live = audioContext();
    await Promise.all([
      bassNotes.length ? loadSamples(live, 'bass', bassNotes.map((n) => n.midi)) : null,
      hits.length && voice !== 'organ' ? loadSamples(live, voice, hits.flatMap((h) => h.midis)) : null,
      pads.length ? loadSamples(live, 'voice', pads.flatMap((h) => h.midis)) : null,
    ]);
  } catch { samples = false; }

  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ac = new OAC(2, Math.ceil(seconds * RATE), RATE);
  // Gentle bus compression glues the parts together.
  const glue = typeof ac.createDynamicsCompressor === 'function' ? ac.createDynamicsCompressor() : ac.createGain();
  if (glue.threshold) { glue.threshold.value = -16; glue.ratio.value = 2.5; glue.attack.value = 0.01; glue.release.value = 0.2; glue.knee.value = 8; }
  glue.connect(ac.destination);
  const mix = ac.createGain(); mix.gain.value = 0.9; mix.connect(glue);
  const drumBus = ac.createGain(); drumBus.gain.value = feel.soft ? 0.7 : 0.9; drumBus.connect(mix);
  const bassBus = pan(ac, 0, mix);
  const compBus = pan(ac, voice === 'guitar' ? -0.3 : -0.18, mix);
  sendToReverb(ac, compBus, 0.2);
  const organ = voice === 'organ' ? organVoice(ac, compBus, rand) : null;
  const padBus = pan(ac, 0.4, mix);
  sendToReverb(ac, padBus, 0.35);
  const kit = drumKit(ac, drumBus, rand);
  const human = () => 0.85 + rand() * 0.25;

  if (lead) for (let i = 0; i < BEATS; i++) kit.sticks(i * spb, i === 0 ? 1 : 0.7);

  if (drums) {
    for (let bar = 0; bar < score.measures; bar++) {
      const b0 = bar * BEATS;
      const passStart = bar % passBars === 0, passEnd = bar % passBars === passBars - 1 && passBars > 1;
      // A drum fill on the last beat of each pass (not on a one-bar loop), a crash where the next starts.
      const fill = feel.fill && passEnd && score.measures > 1;
      if (passStart && feel.fill) kit.crash(time(b0), bar === 0 ? 0.8 : 1);
      if (passStart && !feel.fill && feel.drums.ride) kit.crash(time(b0), 0.5);
      for (const [part, list] of Object.entries(feel.drums)) {
        // Two-bar patterns (clave, bossa rim): "rim" plays in odd bars, "rim2" in even ones.
        const base = part.replace(/2$/, ''), second = part !== base;
        if (feel.drums[`${base}2`] && second !== (bar % 2 === 1)) continue;
        const play = kit[base];
        if (!play) continue;
        for (const p of list) {
          if (p >= BEATS) continue;
          if (fill && p >= BEATS - 1 && base !== 'kick') continue; // the fill takes over the last beat
          if (passStart && p === 0 && base === 'hat' && feel.fill) continue; // the crash replaces it
          const accent = base === 'hat' ? (p % 1 === 0 ? 1 : 0.7) : 1;
          play(feel.triplets ? lead + (b0 + p) * spb : time(b0 + p), accent * human());
        }
      }
      if (fill) {
        // Snare and toms down the kit over beat 4.
        const steps = feel.swing ? [[0, 'snare', 1], [1 / 3, 'tom', 1.3], [2 / 3, 'tom', 0.8]] : [[0, 'snare', 1], [0.25, 'snare', 0.8], [0.5, 'tom', 1.25], [0.75, 'tom', 0.8]];
        steps.forEach(([p, piece, pitch], i) => kit[piece](lead + (b0 + BEATS - 1 + p) * spb, (0.8 + i * 0.07) * human(), pitch));
      } else if (feel.openHat && !feel.drums.ride) kit.openHat(time(b0 + BEATS - 0.5), 0.8);
    }
  }

  const voiceLevel = (voice === 'guitar' ? 0.27 : 0.2) * (feel.loud || 1);
  for (const n of bassNotes) {
    const t = time(n.beat), d = n.dur * spb;
    if (samples) playSample(ac, bassBus, 'bass', n.midi, t, d, 0.8 * human());
    else synthNote(ac, bassBus, n.midi, t, d, 0.3, 'triangle');
  }
  for (const h of hits) {
    const t = time(h.beat), d = h.dur * spb;
    // More notes in the voicing: each a little softer, so the chord stays balanced.
    const level = voiceLevel * Math.min(1, 4 / h.midis.length) * (h.quiet ? 0.6 : h.accent ? 1 : 0.85) * human();
    if (organ) { h.midis.forEach((m) => organ.play(m, t, d, level * ORGAN_LEVEL)); continue; }
    h.midis.forEach((m, k) => {
      const strum = voice === 'guitar' ? k * 0.011 : (k ? rand() * 0.006 : 0);
      if (samples) playSample(ac, compBus, voice, m, t + strum, d - strum, level);
      else synthNote(ac, compBus, m, t + strum, d, level * 0.25, 'sine');
    });
  }
  for (const h of pads) {
    if (!samples) break; // the simple synth would sound harsh here
    const t = time(h.beat), d = h.dur * spb;
    for (const m of h.midis) playSample(ac, padBus, 'voice', m, t, d * 0.98, feel.pad);
  }

  const buf = await ac.startRendering();
  const chans = [buf.getChannelData(0), buf.getChannelData(1)];
  finish(chans);
  return encodeWav(chans, RATE);
}

/**
 * Bring the mix to a full, even level: aim for about -15 dB RMS and round off
 * the few drum peaks that would go over with a soft limiter, never clipping.
 */
export function finish(chans, targetDb = -15) {
  let sum = 0, n = 0;
  for (const d of chans) for (let i = 0; i < d.length; i++) { sum += d[i] * d[i]; n++; }
  const rms = Math.sqrt(sum / Math.max(1, n));
  if (!rms) return;
  const gain = Math.min(10 ** (targetDb / 20) / rms, 12);
  const knee = 0.55, room = 0.3; // above 0.55, peaks are squeezed smoothly towards 0.85 (room for resampling)
  for (const d of chans) {
    for (let i = 0; i < d.length; i++) {
      const x = d[i] * gain, a = Math.abs(x);
      d[i] = a <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((a - knee) / room));
    }
  }
}
