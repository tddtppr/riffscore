// Standard MIDI File (type 1) export: tempo map, melody track, chord track,
// and a track for each added part.

import { QUALITY_BY_ID, INSTRUMENTS, mod12, hasBass } from './theory.js';
import { playSegments } from './score.js';

const PPQ = 480;

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

function track(events) {
  // events: [{tick, data:[...]}]; sorted, note-offs before note-ons at the same tick
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body = [];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  body.push(0, 0xff, 0x2f, 0);
  const len = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...body];
}

const text = (type, s) => {
  const b = Array.from(new TextEncoder().encode(s));
  return [0xff, type, ...vlq(b.length), ...b];
};

/** Chord tones voiced around C3–C4. */
export function chordVoicing(chord) {
  const q = QUALITY_BY_ID[chord.quality] || QUALITY_BY_ID[''];
  const root = 48 + mod12(chord.root);
  const notes = q.intervals.map((iv) => root + iv);
  return hasBass(chord) ? [36 + mod12(chord.bass), ...notes] : notes; // slash chord: its bass note below
}

export function toMidi(score, title = 'Untitled riff') {
  const inst = INSTRUMENTS[score.instrument] || INSTRUMENTS.piano;
  const usPerQ = Math.round(60000000 / score.tempo);
  const ks = score.key.fifths & 0xff;

  const meta = [
    { tick: 0, order: 0, data: text(0x03, title) },
    { tick: 0, order: 0, data: [0xff, 0x51, 3, (usPerQ >> 16) & 255, (usPerQ >> 8) & 255, usPerQ & 255] },
    { tick: 0, order: 0, data: [0xff, 0x58, 4, score.beatsPerBar, 2, 24, 8] },
    { tick: 0, order: 0, data: [0xff, 0x59, 2, ks, score.key.mode === 'minor' ? 1 : 0] },
  ];

  const mel = [
    { tick: 0, order: 0, data: text(0x03, inst.label) },
    { tick: 0, order: 0, data: [0xc0, inst.program] },
  ];
  // Repeats are written out in full, since MIDI has no repeat signs.
  const segs = playSegments(score);
  const unroll = (items) => segs.flatMap((sg) => items
    .filter((it) => it.start + it.dur > sg.from && it.start < sg.to)
    .map((it) => {
      const s0 = Math.max(it.start, sg.from), s1 = Math.min(it.start + it.dur, sg.to);
      return { ...it, start: sg.at + s0 - sg.from, dur: s1 - s0, cont: it.start < sg.from };
    }));
  for (const n of unroll(score.notes)) {
    if (n.cont) continue; // a tie from before the jump back
    const t0 = Math.round(n.start * PPQ), t1 = Math.round((n.start + n.dur) * PPQ) - 1;
    mel.push({ tick: t0, order: 2, data: [0x90, n.midi, 90] });
    mel.push({ tick: t1, order: 1, data: [0x80, n.midi, 0] });
  }

  const chd = [
    { tick: 0, order: 0, data: text(0x03, 'Chords') },
    { tick: 0, order: 0, data: [0xc1, 0] },
  ];
  for (const c of unroll(score.chords)) {
    if (c.root < 0) continue;
    const t0 = Math.round(c.start * PPQ), t1 = Math.round((c.start + c.dur) * PPQ) - 1;
    for (const p of chordVoicing(c)) {
      chd.push({ tick: t0, order: 2, data: [0x91, p, 60] });
      chd.push({ tick: t1, order: 1, data: [0x81, p, 0] });
    }
  }

  // Added parts: one track each, on channels 3, 4… (1 is the melody, 2 the chords).
  const parts = (score.parts || []).slice(0, 13).map((p, k) => {
    const ch = 2 + k, pi = INSTRUMENTS[p.instrument] || INSTRUMENTS.piano;
    const ev = [
      { tick: 0, order: 0, data: text(0x03, p.label || pi.label) },
      { tick: 0, order: 0, data: [0xc0 | ch, pi.program] },
    ];
    for (const n of unroll(p.notes || [])) {
      if (n.cont) continue;
      const t0 = Math.round(n.start * PPQ), t1 = Math.round((n.start + n.dur) * PPQ) - 1;
      ev.push({ tick: t0, order: 2, data: [0x90 | ch, n.midi, 90] });
      ev.push({ tick: t1, order: 1, data: [0x80 | ch, n.midi, 0] });
    }
    return ev;
  });

  const n = 3 + parts.length;
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (n >> 8) & 255, n & 255, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...header, ...track(meta), ...track(mel), ...track(chd), ...parts.flatMap(track)]);
}
