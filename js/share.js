// Share by link: a score or backing-track recipe, compressed into the part of
// the URL after "#". Browsers never send that part to a server, so nothing is
// uploaded anywhere: the link itself is the shared file.

import { makeKey, INSTRUMENTS, QUALITY_BY_ID } from './theory.js';
import { t } from './i18n.js';

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

const PREFIX = '#share=';
const r3 = (x) => Math.round(x * 1000) / 1000;

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/** The compact form of a transcribed score (what a link carries). */
export function packScore(sc) {
  return {
    tp: sc.tempo, b: sc.beatsPerBar, kt: sc.key.tonic, km: sc.key.mode, m: sc.measures,
    i: sc.instrument, c: sc.clef, x: sc.transpose || 0,
    r: (sc.repeats || []).map((r) => [r.start, r.end, r.times]),
    ch: sc.chords.map((c) => (c.bass != null && c.bass !== c.root ? [r3(c.start), r3(c.dur), c.root, c.quality, c.bass] : [r3(c.start), r3(c.dur), c.root, c.quality])),
    n: sc.notes.map((n) => [n.midi, r3(n.start), r3(n.dur)]),
    // Added parts (a melody recorded over a recording): instrument and notes each.
    ...(sc.parts && sc.parts.length ? { p: sc.parts.map((pt) => ({ i: pt.instrument, n: (pt.notes || []).map((n) => [n.midi, r3(n.start), r3(n.dur)]) })) } : {}),
  };
}

/** Clef for a part: the instrument's, or (voice, other) by where its notes sit. */
function partClef(inst, notes) {
  if (inst.clef !== 'auto') return inst.clef;
  const m = notes.map((n) => n.midi).sort((a, b) => a - b);
  return m.length && m[Math.floor(m.length / 2)] < 55 ? 'bass' : 'treble';
}

/** A playable, printable score from packScore() output, with an even beat grid. */
export function unpackScore(p) {
  // Links come from anywhere: keep only well-formed values.
  const M = [2, 3, 4, 5, 6, 7].includes(p.b) ? p.b : 4, bars = Math.max(1, Math.min(512, p.m | 0)), tempo = Math.max(20, Math.min(400, Number(p.tp) || 100));
  const spb = 60 / tempo, total = bars * M;
  const list = (a) => (Array.isArray(a) ? a.slice(0, 20000) : []);
  const noteList = (a) => list(a).filter((n) => Array.isArray(n) && num(n[0], 0, 127) && num(n[1], 0, total) && num(n[2], 0.01, total)).map(([midi, start, dur]) => ({ midi, start, dur }));
  const notes = noteList(p.n);
  const parts = list(p.p).slice(0, 4).filter((pt) => pt && typeof pt.i === 'string' && Object.hasOwn(INSTRUMENTS, pt.i)).map((pt) => {
    const inst = INSTRUMENTS[pt.i], pn = noteList(pt.n);
    return { instrument: pt.i, label: inst.label, clef: partClef(inst, pn), transpose: inst.transpose || 0, notes: pn };
  }).filter((pt) => pt.notes.length);
  const chords = list(p.ch).filter((c) => Array.isArray(c) && num(c[0], 0, total) && num(c[1], 0.01, total) && num(c[2], -1, 11) && Object.hasOwn(QUALITY_BY_ID, c[3] || ''))
    .map(([start, dur, root, quality, bass]) => ({ start, dur, root, quality: quality || '', ...(num(bass, 0, 11) && root >= 0 ? { bass } : {}) }));
  const repeats = list(p.r).filter((r) => Array.isArray(r) && num(r[0], 0, bars - 1) && num(r[1], r[0], bars - 1) && num(r[2], 2, 8)).map(([start, end, times]) => ({ start, end, times }));
  return {
    tempo,
    beatsPerBar: M,
    beatTimes: Array.from({ length: total + 1 }, (_, i) => i * spb),
    key: makeKey(p.kt | 0, p.km === 'minor' ? 'minor' : 'major'),
    measures: bars,
    autoMeasures: bars,
    audioMeasures: bars,
    startOffset: 0,
    startExtraBars: 0,
    startTrimmed: 0,
    repeats,
    trimmed: 0,
    chords: chords.length ? chords : [{ start: 0, dur: total, root: -1, quality: '' }],
    notes,
    clef: p.c === 'bass' ? 'bass' : 'treble',
    transpose: [0, 12, -12].includes(p.x) ? p.x : 0,
    instrument: typeof p.i === 'string' && Object.hasOwn(INSTRUMENTS, p.i) ? p.i : 'piano',
    slashes: !notes.length,
    melodyEdited: false,
    shared: true,
    ...(parts.length ? { parts } : {}),
  };
}

/** Build the link for a payload: {k:'jam', t, spec} or {k:'score', t, s}. */
export async function shareUrl(payload, base = location.origin + location.pathname) {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, ...payload }));
  let body;
  if (typeof CompressionStream === 'function') {
    try { body = 'z' + b64url(await pipe(json, new CompressionStream('deflate-raw'))); } catch { /* fall through */ }
  }
  if (!body) body = 'j' + b64url(json);
  return base + PREFIX + body;
}

/** The payload in a link's hash, or null if it has none. Throws on a damaged link. */
export async function readShare(hash = location.hash) {
  if (!hash.startsWith(PREFIX)) return null;
  const body = hash.slice(PREFIX.length);
  if (body[0] === 'z' && typeof DecompressionStream !== 'function') throw new Error(t('This browser can’t open compressed share links.'));
  let data;
  try {
    let bytes = unb64url(body.slice(1));
    if (body[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    else if (body[0] !== 'j') throw new Error('format');
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(t('The link looks incomplete or damaged. Ask for it again, or copy all of it.'));
  }
  if (!data || data.v !== 1 || !['jam', 'score'].includes(data.k)) throw new Error(t('This link is from a newer version of Riff Score.'));
  return data;
}

/** A short, stable id for a link, so opening it twice doesn't make two copies. */
export async function shareId(hash) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hash)));
  return 'shared-' + [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
