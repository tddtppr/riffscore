// Lightweight sample player using a sparse subset of the FluidR3 GM soundfont
// (one sample every 3 semitones; neighbours are pitch-shifted by ≤1 semitone).
// Samples are fetched lazily, only for the notes a score needs, and cached.

export const VOICES = {
  piano: { label: 'Piano', dir: 'piano', lo: 21, hi: 108, release: 0.35 },
  guitar: { label: 'Steel guitar', dir: 'guitar', lo: 39, hi: 87, release: 0.25 },
  bass: { label: 'Finger bass', dir: 'bass', lo: 27, hi: 66, release: 0.2 },
  voice: { label: 'Choir', dir: 'voice', lo: 48, hi: 84, release: 0.3 },
  violin: { label: 'Violin', dir: 'violin', lo: 54, hi: 96, release: 0.3 },
  banjo: { label: 'Banjo', dir: 'banjo', lo: 48, hi: 84, release: 0.2 },
  // No General MIDI ukulele or mandolin: a nylon and a steel guitar stand in,
  // strumming the instrument's own chord shapes (sound.js).
  ukulele: { label: 'Nylon guitar', dir: 'nylon', lo: 48, hi: 87, release: 0.25 },
  mandolin: { label: 'Steel guitar', dir: 'guitar', lo: 39, hi: 87, release: 0.2 },
};

/** Which sampled voice plays the melody / the chords for each recording instrument. */
export const MELODY_VOICE = {
  piano: 'piano', guitar: 'guitar', bass: 'bass', voice: 'voice', other: 'piano',
  violin: 'violin', ukulele: 'ukulele', mandolin: 'mandolin', banjo: 'banjo',
};
export const CHORD_VOICE = {
  piano: 'piano', guitar: 'guitar', bass: 'piano', voice: 'piano', other: 'piano',
  violin: 'piano', ukulele: 'ukulele', mandolin: 'mandolin', banjo: 'banjo',
};

// Reference pitch: everything plays relative to A4 = `ref` Hz, so playback
// matches a recording made on an instrument tuned to it.
let ref = 440;
/** Set the pitch of A4 for playback (Hz). */
export function setPlaybackA4(hz) { ref = hz > 0 ? hz : 440; }
/** A MIDI note's frequency at the playback reference pitch. */
export const hz = (midi) => ref * 2 ** ((midi - 69) / 12);

const pending = new Map(); // key -> Promise<AudioBuffer>
const buffers = new Map(); // key -> AudioBuffer

function samplePoint(voice, midi) {
  const v = VOICES[voice];
  return Math.max(v.lo, Math.min(v.hi, Math.round(midi / 3) * 3));
}

function load(ac, voice, p) {
  const key = `${voice}/${p}`;
  if (!pending.has(key)) {
    const url = new URL(`../sounds/${VOICES[voice].dir}/${p}.mp3`, import.meta.url);
    const prom = fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((b) => ac.decodeAudioData(b))
      .then((buf) => { buffers.set(key, buf); return buf; })
      .catch((err) => { pending.delete(key); throw err; });
    pending.set(key, prom);
  }
  return pending.get(key);
}

/** Load every sample needed to play `midis` on `voice`. Rejects if any fail. */
export function loadSamples(ac, voice, midis) {
  const points = new Set(midis.map((m) => samplePoint(voice, m)));
  return Promise.all([...points].map((p) => load(ac, voice, p)));
}

/** Schedule one note. Samples must already be loaded. Returns the source node. */
export function playSample(ac, dest, voice, midi, when, dur, gain) {
  const p = samplePoint(voice, midi);
  const buf = buffers.get(`${voice}/${p}`);
  if (!buf) return null;
  const { release } = VOICES[voice];
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = 2 ** ((midi - p) / 12) * (ref / 440);
  const g = ac.createGain();
  const end = when + Math.max(0.05, dur);
  g.gain.setValueAtTime(gain, when);
  g.gain.setValueAtTime(gain, end);
  g.gain.exponentialRampToValueAtTime(0.0001, end + release);
  src.connect(g).connect(dest);
  src.start(when);
  src.stop(end + release + 0.05);
  return src;
}
