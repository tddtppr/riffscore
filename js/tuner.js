// Chromatic tuner: live pitch from the microphone, shown as a note name and a
// needle in cents. Stringed instruments also get their open strings to aim for,
// in the tuning chosen in Settings, and everything is measured from the chosen
// reference pitch (A4 = 440 Hz unless changed).
// The microphone is only on while the tuner panel is open.

import { audioContext, openMic, closeMic } from './audio.js';
import { t } from './i18n.js';
import { noteLabel } from './names.js';
import { a4, tuning } from './prefs.js';

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** The open strings to aim for on an instrument, in the order they sit (G C E A on a ukulele), or null. */
export function openStrings(instrument) {
  return tuning(instrument)?.strings || null;
}

export const noteName = (midi) => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
/** A note's name without its octave, in the chosen note names. */
const shownName = (midi) => noteLabel(NAMES[((midi % 12) + 12) % 12]);

/**
 * Pitch of a short mono frame by the normalised square difference function
 * (McLeod): returns {freq, clarity}, or freq 0 when there's no clear pitch.
 */
export function detectPitch(x, sr, minF = 38, maxF = 1400) {
  const n = x.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += x[i] * x[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.006) return { freq: 0, clarity: 0, rms };
  const tauMin = Math.max(2, Math.floor(sr / maxF)), tauMax = Math.min(n >> 1, Math.ceil(sr / minF));
  const nsdf = new Float32Array(tauMax + 2);
  for (let tau = tauMin - 1; tau <= tauMax + 1; tau++) {
    let r = 0, m = 0;
    for (let i = 0; i < n - tau; i++) { r += x[i] * x[i + tau]; m += x[i] * x[i] + x[i + tau] * x[i + tau]; }
    nsdf[tau] = m > 0 ? (2 * r) / m : 0;
  }
  // Key maxima: the highest point between each upward and downward zero crossing.
  const peaks = [];
  let tau = tauMin;
  while (tau <= tauMax && nsdf[tau] > 0) tau++; // skip the lobe around zero lag
  for (; tau <= tauMax; tau++) {
    if (nsdf[tau] <= 0) continue;
    let best = tau;
    while (tau <= tauMax && nsdf[tau] > 0) { if (nsdf[tau] > nsdf[best]) best = tau; tau++; }
    peaks.push(best);
  }
  if (!peaks.length) return { freq: 0, clarity: 0, rms };
  const max = Math.max(...peaks.map((p) => nsdf[p]));
  const p = peaks.find((q) => nsdf[q] >= 0.9 * max);
  const a = nsdf[p - 1], b = nsdf[p], c = nsdf[p + 1];
  const den = a - 2 * b + c;
  const shift = den ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  return { freq: sr / (p + shift), clarity: b, rms };
}

export class Tuner {
  /** @param {{el: HTMLElement, getInstrument: () => string}} o */
  constructor({ el, getInstrument }) {
    this.el = el;
    this.getInstrument = getInstrument;
    this.stream = null;
    this.raf = 0;
    this.history = [];
    this.lastSeen = 0;
    this.q = (sel) => el.querySelector(sel);
  }

  get running() { return !!this.stream; }

  async start() {
    if (this.stream || this.opening) return; // already on, or asking for the microphone
    this.renderStrings();
    this.show(null);
    try {
      this.opening = true;
      this.stream = await openMic();
    } catch (err) {
      this.q('.tu-note').textContent = '–';
      this.q('.tu-hint').textContent = err && err.name === 'NotAllowedError'
        ? t('Microphone permission was denied.') : t('Could not use the microphone.');
      return;
    } finally {
      this.opening = false;
    }
    if (!this.el.open) { this.stop(); return; } // closed while waiting for permission
    const ac = audioContext();
    this.src = ac.createMediaStreamSource(this.stream);
    this.an = ac.createAnalyser();
    this.an.fftSize = ac.sampleRate > 30000 ? 4096 : 2048; // ~85 ms, enough for a low E on bass
    this.src.connect(this.an);
    this.buf = new Float32Array(this.an.fftSize);
    this.dec = Math.max(1, Math.round(ac.sampleRate / 24000)); // analyse at ~24 kHz to stay light
    this.frame = new Float32Array(Math.floor(this.an.fftSize / this.dec));
    this.sr = ac.sampleRate / this.dec;
    this.q('.tu-hint').textContent = t('Play one note at a time.');
    this.tick();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    if (this.src) this.src.disconnect();
    if (this.stream) closeMic(this.stream);
    this.stream = this.src = this.an = null;
    this.history = [];
  }

  tick() {
    if (!this.an) return;
    this.an.getFloatTimeDomainData(this.buf);
    const d = this.dec, f = this.frame;
    for (let i = 0; i < f.length; i++) {
      let s = 0;
      for (let k = 0; k < d; k++) s += this.buf[i * d + k];
      f[i] = s / d;
    }
    const inst = this.getInstrument(), strings = openStrings(inst), ref = a4();
    const range = strings
      ? [Math.max(25, 0.8 * ref * 2 ** ((Math.min(...strings) - 69) / 12)), inst === 'bass' ? 500 : 2000]
      : [40, 2000];
    const { freq, clarity } = detectPitch(f, this.sr, range[0], range[1]);
    const now = performance.now();
    if (freq > 0 && clarity > 0.85) {
      const midiF = 69 + 12 * Math.log2(freq / ref);
      // Median of recent readings steadies the needle without lagging much.
      this.history.push(midiF);
      if (this.history.length > 5) this.history.shift();
      const sorted = [...this.history].sort((a, b) => a - b);
      this.lastSeen = now;
      this.show(sorted[sorted.length >> 1], freq);
    } else if (now - this.lastSeen > 1200) {
      this.history = [];
      this.show(null);
    }
    // ~20 updates a second is plenty and keeps phones cool.
    this.timer = setTimeout(() => { this.raf = requestAnimationFrame(() => this.tick()); }, 45);
  }

  renderStrings() {
    const list = openStrings(this.getInstrument()) || [];
    const box = this.q('.tu-strings');
    box.hidden = !list.length;
    box.innerHTML = list.map((m) => `<span class="tu-str" data-midi="${m}">${shownName(m)}<sub>${Math.floor(m / 12) - 1}</sub></span>`).join('');
    const ref = a4();
    this.q('.tu-ref').textContent = ref === 440 ? '' : `A4 = ${ref} Hz`;
  }

  /** Show a pitch (fractional MIDI number), or the idle state when null. */
  show(midiF, freq = 0) {
    const el = this.el;
    if (midiF == null) {
      el.classList.remove('in-tune', 'has-pitch');
      this.q('.tu-note').textContent = '–';
      this.q('.tu-cents').textContent = '';
      this.q('.tu-freq').textContent = '';
      this.q('.tu-needle').style.transform = 'translateX(-50%) rotate(0deg)';
      el.querySelectorAll('.tu-str').forEach((s) => s.classList.remove('on'));
      return;
    }
    const strings = openStrings(this.getInstrument());
    // On a stringed instrument, aim for the nearest open string; otherwise the nearest semitone.
    const target = strings
      ? strings.reduce((a, b) => (Math.abs(b - midiF) < Math.abs(a - midiF) ? b : a))
      : Math.round(midiF);
    const nearest = Math.round(midiF);
    // Far from any string (e.g. a fretted note): fall back to plain chromatic.
    const aim = Math.abs(target - midiF) <= 1.5 ? target : nearest;
    const cents = Math.round((midiF - aim) * 100);
    const shown = Math.max(-50, Math.min(50, cents));
    el.classList.add('has-pitch');
    el.classList.toggle('in-tune', Math.abs(cents) <= 5);
    this.q('.tu-note').innerHTML = `${shownName(aim)}<sub>${Math.floor(aim / 12) - 1}</sub>`;
    this.q('.tu-cents').textContent = Math.abs(cents) <= 5 ? t('In tune') : cents < 0 ? t('{n}¢ flat', { n: -cents }) : t('{n}¢ sharp', { n: cents });
    this.q('.tu-freq').textContent = `${freq.toFixed(1)} Hz`;
    this.q('.tu-needle').style.transform = `translateX(-50%) rotate(${shown * 0.9}deg)`;
    el.querySelectorAll('.tu-str').forEach((s) => s.classList.toggle('on', Number(s.dataset.midi) === aim));
  }
}
