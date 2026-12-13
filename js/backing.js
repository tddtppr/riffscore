// Renders a backing track for a generated progression (see progressions.js):
// drums, bass and chords in a groove that suits the style, mixed offline into
// a WAV file. Instrument samples come from sampler.js; drums are synthesized.

import { audioContext, encodeWav } from './audio.js';
import { loadSamples, playSample } from './sampler.js';
import { QUALITY_BY_ID, mod12 } from './theory.js';

const RATE = 22050;
const BEATS = 4;

// Grooves. Positions are in beats within a bar; swing moves off-beat 8ths late.
// comp: [position, length] chord hits. drums: lists of positions per instrument.
const E8 = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
const S16 = Array.from({ length: 16 }, (_, i) => i / 4);
export const FEELS = {
  pop: { swing: 0, voice: 'piano', bass: 'pop', comp: [[0, 1.4], [1.5, 1], [2.5, 1.4]], drums: { kick: [0, 2, 2.5], snare: [1, 3], hat: E8 } },
  rock: { swing: 0, voice: 'guitar', bass: 'eighths', comp: E8.map((p) => [p, 0.42]), drums: { kick: [0, 1.5, 2, 2.5], snare: [1, 3], hat: E8 }, loud: 1.15 },
  ballad: { swing: 0, voice: 'piano', bass: 'half', comp: 'arp', drums: { kick: [0, 2.5], snare: [2], hat: E8 }, soft: true },
  shuffle: { swing: 1, voice: 'piano', bass: 'boogie', comp: [[0.5, 0.4], [1.5, 0.4], [2.5, 0.4], [3.5, 0.4]], drums: { kick: [0, 2], snare: [1, 3], hat: E8 } },
  slowblues: { swing: 1, voice: 'piano', bass: 'walk', comp: [[0, 1.4], [1.5, 0.45], [2.5, 1.4], [3.5, 0.45]], drums: { kick: [0, 2], snare: [1, 3], hat: [0, 1, 2, 3].flatMap((b) => [b, b + 1 / 3, b + 2 / 3]) }, triplets: true, soft: true },
  swing: { swing: 1, voice: 'piano', bass: 'walk', comp: [[0, 0.9], [1.5, 0.6]], drums: { ride: [0, 1, 1.5, 2, 3, 3.5], hat: [], pedal: [1, 3], kick: [] }, soft: true },
  funk: { swing: 0, voice: 'guitar', bass: 'funk', comp: [[0, 0.2], [0.75, 0.2], [1.5, 0.2], [2.25, 0.2], [2.75, 0.2], [3.5, 0.2]], drums: { kick: [0, 0.75, 2.5], snare: [1, 3], ghost: [1.75, 3.25], hat: S16 } },
  bossa: { swing: 0, voice: 'guitar', bass: 'bossa', comp: [[0, 1.2], [1.5, 0.8], [2.5, 1.2]], drums: { kick: [0, 1.5, 2, 3.5], rim: [0, 1.5, 3], rim2: [1, 2.5], hat: E8 }, soft: true },
  son: { swing: 0, voice: 'piano', bass: 'tumbao', comp: [[0.5, 0.4], [1.5, 0.4], [2, 0.4], [3, 0.4], [3.5, 0.4]], drums: { clave: [0, 1.5, 3], clave2: [1, 2], hat: E8, kick: [1.5, 3.5] } },
  country: { swing: 0, voice: 'guitar', bass: 'rootfifth', comp: [[1, 0.5], [3, 0.5]], drums: { kick: [0, 2], snare: [1, 3], hat: E8 } },
};

/** Small seeded random generator, so a given track always sounds the same. */
function rng(seed) {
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

/** Bass line: [{beat, dur, midi}] for the whole score. */
export function bassLine(score, feel, rand) {
  const out = [];
  const at = (b) => score.chords.find((c) => b >= c.start && b < c.start + c.dur) || score.chords[score.chords.length - 1];
  const total = score.measures * BEATS;
  let prev = 40;
  const push = (beat, dur, pc) => {
    const m = bassNote(pc, prev);
    if (m == null) return;
    out.push({ beat, dur, midi: m });
    prev = m;
  };
  for (let bar = 0; bar < score.measures; bar++) {
    const b0 = bar * BEATS;
    const rootAt = (p) => at(b0 + p).root;
    switch (feel.bass) {
      case 'eighths': for (const p of E8) push(b0 + p, 0.45, rootAt(p)); break;
      case 'pop': push(b0, 1.4, rootAt(0)); push(b0 + 1.5, 0.45, rootAt(1.5)); push(b0 + 2, 1.4, rootAt(2)); push(b0 + 3.5, 0.45, rootAt(3.5)); break;
      case 'half': push(b0, 1.9, rootAt(0)); push(b0 + 2, 1.9, rootAt(2)); break;
      case 'rootfifth': for (const p of [0, 2]) { const c = at(b0 + p); const fifth = p === 2 && c.start < b0 + 2; push(b0 + p, 0.9, c.root + (fifth ? 7 : 0)); } break;
      case 'bossa': for (const p of [0, 2]) { const c = at(b0 + p); push(b0 + p, 1.4, c.root); push(b0 + p + 1.5, 0.45, c.root + 7); } break;
      case 'tumbao': { const c = at(b0 + 1.5), n = at(b0 + 4 < total ? b0 + 4 : b0 + 3); push(b0 + 1.5, 1.4, c.root + 7); push(b0 + 3, 1, n.root); break; }
      case 'funk': { // root, syncopated root, octave pop, then root, 7th and 5th
        push(b0, 0.4, rootAt(0)); push(b0 + 0.75, 0.2, rootAt(0.75));
        const low = prev; out.push({ beat: b0 + 1.5, dur: 0.2, midi: low + 12 });
        const c = at(b0 + 3), seventh = tones(c).includes(10) ? 10 : 7;
        push(b0 + 2.5, 0.4, rootAt(2.5)); push(b0 + 3.25, 0.2, c.root + seventh); push(b0 + 3.5, 0.3, rootAt(3.5) + 7);
        break;
      }
      case 'boogie': {
        // Root, 3rd, 5th, 6th going up, then the 7th, 6th, 5th, 3rd coming down.
        const c = at(b0), iv = tones(c), third = iv.includes(3) ? 3 : 4;
        const up = (bar - Math.floor(c.start / BEATS)) % 2 === 0;
        const steps = up ? [0, third, 7, 9] : [10, 9, 7, third];
        steps.forEach((s, i) => push(b0 + i, 0.9, at(b0 + i).root + s));
        break;
      }
      case 'walk':
      default: {
        for (let i = 0; i < BEATS; i++) {
          const b = b0 + i, c = at(b), next = b + 1 < total ? at(b + 1) : score.chords[0];
          const changeNext = next !== c || b + 1 >= total;
          if (b === c.start) { push(b, 0.95, c.root); continue; }
          if (changeNext) { // approach the next root by a half step from above or below
            const target = bassNote(next.root, prev);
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

/** Chord hits: [{beat, dur, midis}] for the whole score. */
export function compPart(score, feel, rand) {
  const out = [];
  const at = (b) => score.chords.find((c) => b >= c.start && b < c.start + c.dur);
  const voicing = (c) => {
    const iv = tones(c);
    // Close voicing around middle C, rotating so the top stays in a narrow range.
    const notes = iv.map((x) => 52 + mod12(c.root + x - 4));
    return notes.sort((a, b) => a - b);
  };
  for (let bar = 0; bar < score.measures; bar++) {
    const b0 = bar * BEATS;
    if (feel.comp === 'arp') {
      for (const p of E8) {
        const c = at(b0 + p); if (!c) continue;
        const v = voicing(c), idx = [0, 1, 2, 1, 3, 1, 2, 1][E8.indexOf(p)] % v.length;
        out.push({ beat: b0 + p, dur: 0.9, midis: [v[idx] + 12] });
      }
      const c = at(b0); if (c) out.push({ beat: b0, dur: 3.9, midis: voicing(c).slice(0, 2), quiet: true });
      continue;
    }
    for (const [p, len] of feel.comp) {
      const c = at(b0 + p); if (!c) continue;
      out.push({ beat: b0 + p, dur: len, midis: voicing(c), accent: p % 1 === 0, skip: feel.voice === 'piano' && rand() < 0.04 });
    }
  }
  return out.filter((h) => !h.skip);
}

// ---------- synthesized drums ----------
function noiseBuffer(ac) {
  const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
  return b;
}

function drumKit(ac, out, rand) {
  const noise = noiseBuffer(ac);
  const env = (g, t, level, decay) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + decay); };
  const noiseHit = (t, level, decay, type, freq, q = 1) => {
    const src = ac.createBufferSource(); src.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); env(g, t, level, decay);
    src.connect(f).connect(g).connect(out); src.start(t, rand() * 0.5); src.stop(t + decay + 0.05);
  };
  const tone = (t, level, decay, f0, f1, type = 'sine') => {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.6);
    const g = ac.createGain(); env(g, t, level, decay);
    o.connect(g).connect(out); o.start(t); o.stop(t + decay + 0.05);
  };
  return {
    kick: (t, v = 1) => tone(t, 0.9 * v, 0.35, 140, 42),
    snare: (t, v = 1) => { noiseHit(t, 0.45 * v, 0.18, 'bandpass', 1900, 0.7); tone(t, 0.3 * v, 0.1, 220, 160, 'triangle'); },
    ghost: (t, v = 1) => noiseHit(t, 0.08 * v, 0.08, 'bandpass', 2200, 0.8),
    hat: (t, v = 1) => noiseHit(t, 0.12 * v, 0.045, 'highpass', 7500),
    ride: (t, v = 1) => { noiseHit(t, 0.1 * v, 0.45, 'bandpass', 6000, 1.5); tone(t, 0.025 * v, 0.4, 3150, 3100, 'triangle'); },
    pedal: (t, v = 1) => noiseHit(t, 0.07 * v, 0.06, 'highpass', 6000),
    rim: (t, v = 1) => tone(t, 0.25 * v, 0.04, 1700, 1600, 'square'),
    clave: (t, v = 1) => tone(t, 0.35 * v, 0.06, 2500, 2450, 'sine'),
    sticks: (t, v = 1) => { tone(t, 0.4 * v, 0.03, 2800, 2600, 'square'); },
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
 * Render the backing track for a score from jamScore(). Resolves to a WAV Blob.
 * @param {{drums?:boolean, bass?:boolean, chords?:boolean, seed?:number}} parts
 */
export async function renderBacking(score, { drums = true, bass = true, chords = true, seed = 1 } = {}) {
  const feel = FEELS[score.jam.feel] || FEELS.pop;
  const rand = rng(seed);
  const spb = 60 / score.tempo, lead = score.jam.lead, total = score.measures * BEATS;
  const swingAt = (beat) => {
    const frac = beat - Math.floor(beat);
    return feel.swing && Math.abs(frac - 0.5) < 1e-6 ? beat + 1 / 6 : beat;
  };
  const time = (beat) => lead + swingAt(beat) * spb;
  const seconds = lead + total * spb + 2.5;

  const bassNotes = bass ? bassLine(score, feel, rand) : [];
  const hits = chords ? compPart(score, feel, rand) : [];

  // Instrument samples, decoded once by the page's audio context (buffers work in any context).
  let samples = true;
  try {
    const live = audioContext();
    await Promise.all([
      bassNotes.length ? loadSamples(live, 'bass', bassNotes.map((n) => n.midi)) : null,
      hits.length ? loadSamples(live, feel.voice, hits.flatMap((h) => h.midis)) : null,
    ]);
  } catch { samples = false; }

  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ac = new OAC(1, Math.ceil(seconds * RATE), RATE);
  const mix = ac.createGain(); mix.gain.value = 0.9; mix.connect(ac.destination);
  const drumBus = ac.createGain(); drumBus.gain.value = feel.soft ? 0.7 : 0.9; drumBus.connect(mix);
  const kit = drumKit(ac, drumBus, rand);
  const human = () => 0.85 + rand() * 0.25;

  if (lead) for (let i = 0; i < BEATS; i++) kit.sticks(i * spb, i === 0 ? 1 : 0.7);

  if (drums) {
    for (let bar = 0; bar < score.measures; bar++) {
      const b0 = bar * BEATS;
      for (const [part, list] of Object.entries(feel.drums)) {
        // Two-bar patterns (clave, bossa rim): "rim" plays in odd bars, "rim2" in even ones.
        const base = part.replace(/2$/, ''), second = part !== base;
        if (feel.drums[`${base}2`] && second !== (bar % 2 === 1)) continue;
        const play = kit[base];
        if (!play) continue;
        for (const p of list) {
          const accent = base === 'hat' ? (p % 1 === 0 ? 1 : 0.7) : 1;
          play(feel.triplets ? lead + (b0 + p) * spb : time(b0 + p), accent * human());
        }
      }
      if (bar === score.measures - 1 && feel.drums.snare) kit.kick(time(b0 + 3.5), 0.8); // little push into the loop
    }
  }

  const voiceLevel = (feel.voice === 'guitar' ? 0.32 : 0.26) * (feel.loud || 1);
  for (const n of bassNotes) {
    const t = time(n.beat), d = n.dur * spb;
    if (samples) playSample(ac, mix, 'bass', n.midi, t, d, 0.75 * human());
    else synthNote(ac, mix, n.midi, t, d, 0.3, 'triangle');
  }
  for (const h of hits) {
    const t = time(h.beat), d = h.dur * spb;
    const level = voiceLevel * (h.quiet ? 0.6 : h.accent ? 1 : 0.85) * human();
    h.midis.forEach((m, k) => {
      const strum = feel.voice === 'guitar' ? k * 0.012 : 0;
      if (samples) playSample(ac, mix, feel.voice, m, t + strum, d - strum, level);
      else synthNote(ac, mix, m, t + strum, d, level * 0.25, 'sine');
    });
  }

  const buf = await ac.startRendering();
  const data = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  if (peak > 0) { const k = 0.89 / peak; for (let i = 0; i < data.length; i++) data[i] *= k; }
  return encodeWav(data, RATE);
}
