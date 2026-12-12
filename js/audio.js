// Browser audio: microphone recording with optional metronome/count-in,
// decoding to mono samples, and synth playback of a transcription.

import { chordVoicing } from './midi.js';
import { CHORD_VOICE, MELODY_VOICE, loadSamples, playSample } from './sampler.js';

let ctx = null;
export function audioContext() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function click(ac, time, accent) {
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
  osc.connect(g).connect(ac.destination);
  osc.start(time); osc.stop(time + 0.06);
}

/** A short, soft beep for the countdown before recording. */
export function cue(high = false) {
  const ac = audioContext(), t = ac.currentTime + 0.01;
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.frequency.value = high ? 880 : 660;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(g).connect(ac.destination);
  osc.start(t); osc.stop(t + 0.14);
}

/**
 * Start recording. Returns a controller with stop() → Promise<Blob>.
 * @param {{metronome?: {bpm:number, beatsPerBar:number, countIn:boolean}, onLevel?:(v:number)=>void, onStart?:()=>void}} o
 */
export async function startRecording({ metronome, onLevel, onStart, onCount } = {}) {
  // Create/resume audio during the tap: browsers (iOS especially) only allow it then.
  const ac = audioContext();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const src = ac.createMediaStreamSource(stream);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  let raf = 0;
  const tick = () => {
    analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    onLevel && onLevel(peak);
    raf = requestAnimationFrame(tick);
  };
  tick();

  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  // Metronome scheduling
  let metroTimer = 0;
  let startDelay = 0;
  if (metronome) {
    const period = 60 / metronome.bpm;
    const countBeats = metronome.countIn ? metronome.beatsPerBar : 0;
    let next = ac.currentTime + 0.1, n = 0;
    startDelay = 0.1 + countBeats * period;
    const schedule = () => {
      while (next < ac.currentTime + 0.2) {
        click(ac, next, n % metronome.beatsPerBar === 0);
        // Show the count-in beats (4, 3, 2, 1) in time with the clicks.
        if (onCount && n < countBeats) {
          const left = countBeats - n;
          setTimeout(() => onCount(left), Math.max(0, (next - ac.currentTime) * 1000));
        }
        next += period; n++;
      }
    };
    schedule();
    metroTimer = setInterval(schedule, 50);
  }

  await new Promise((r) => setTimeout(r, startDelay * 1000));
  rec.start();
  onStart && onStart();

  return {
    mimeType: rec.mimeType || mime,
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        clearInterval(metroTimer);
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        src.disconnect();
        resolve(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
      };
      rec.stop();
    }),
    cancelMetronome: () => clearInterval(metroTimer),
  };
}

/** Decode an audio Blob/File into mono Float32 samples. */
export async function decodeToMono(blob) {
  const ac = audioContext();
  const buf = await ac.decodeAudioData(await blob.arrayBuffer());
  const n = buf.length, out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return { samples: out, sampleRate: buf.sampleRate };
}

/**
 * Play the transcription. Uses sampled instruments (falling back to a simple
 * synth if samples can't be loaded). Resolves to {stop, position, duration}.
 * @param {object} score
 * @param {{melody?:boolean, chords?:boolean, sound?:'samples'|'synth', from?:number, to?:number, onEnd?:()=>void, onFallback?:(err)=>void}} o
 */
export async function playScore(score, { melody = true, chords = true, sound = 'samples', from = 0, to = Infinity, onEnd, onFallback } = {}) {
  const ac = audioContext();
  const spb = 60 / score.tempo;
  const end = Math.min(to, score.measures * score.beatsPerBar);
  const notes = melody
    ? score.notes.filter((n) => n.start >= from && n.start < end).map((n) => ({ ...n, dur: Math.min(n.dur, end - n.start) }))
    : [];
  const chordList = chords
    ? score.chords.filter((c) => c.root >= 0 && c.start + c.dur > from && c.start < end)
      .map((c) => ({ ...c, dur: Math.min(c.start + c.dur, end) - c.start }))
    : [];
  const melVoice = MELODY_VOICE[score.instrument] || 'piano';
  const chdVoice = CHORD_VOICE[score.instrument] || 'piano';
  const chordNotes = chordList.map((c) => chordVoicing(c));

  let useSamples = sound === 'samples';
  if (useSamples) {
    try {
      await Promise.all([
        loadSamples(ac, melVoice, notes.map((n) => n.midi)),
        loadSamples(ac, chdVoice, chordNotes.flat()),
      ]);
    } catch (err) {
      useSamples = false;
      onFallback && onFallback(err);
    }
  }

  const t0 = ac.currentTime + 0.1 - from * spb; // time of beat 0
  const master = ac.createGain();
  master.gain.value = 0.8;
  master.connect(ac.destination);
  const nodes = [];

  const synth = (midi, start, dur, type, level) => {
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = type;
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    const a = Math.max(t0 + start, ac.currentTime + 0.1), e = a + Math.max(0.05, dur);
    g.gain.setValueAtTime(0.0001, a);
    g.gain.exponentialRampToValueAtTime(level, a + 0.01);
    g.gain.exponentialRampToValueAtTime(level * 0.5, a + Math.min(0.3, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, e);
    osc.connect(g).connect(master);
    osc.start(a); osc.stop(e + 0.02);
    nodes.push(osc);
  };
  const sample = (voice, midi, start, dur, level) => {
    const n = playSample(ac, master, voice, midi, t0 + start, dur, level);
    if (n) nodes.push(n);
  };

  for (const n of notes) {
    if (useSamples) sample(melVoice, n.midi, n.start * spb, n.dur * spb * 0.95, 0.8);
    else synth(n.midi, n.start * spb, n.dur * spb * 0.95, 'triangle', 0.25);
  }
  chordList.forEach((c, i) => {
    const strum = chdVoice === 'guitar' ? 0.018 : 0; // little downstroke for guitar
    chordNotes[i].forEach((p, k) => {
      const cs = Math.max(c.start, from);
      const start = cs * spb + k * strum, dur = (c.start + c.dur - cs) * spb * 0.98 - k * strum;
      if (useSamples) sample(chdVoice, p, start, dur, notes.length ? 0.22 : 0.35);
      else synth(p, start, dur, 'sine', 0.07);
    });
  });

  const total = score.measures * score.beatsPerBar * spb;
  const timer = setTimeout(() => onEnd && onEnd(), ((end - from) * spb + 0.6) * 1000);
  const stop = () => {
    clearTimeout(timer);
    master.gain.setTargetAtTime(0, ac.currentTime, 0.02);
    setTimeout(() => { nodes.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } }); master.disconnect(); }, 100);
    onEnd && onEnd();
  };
  return {
    stop,
    /** Current position in beats (negative during the short lead-in). */
    position: () => (ac.currentTime - t0) / spb,
    duration: total,
  };
}

/** Play one short note (used when editing). */
export async function playNote(midi, { instrument = 'piano', sound = 'samples', dur = 0.45 } = {}) {
  const ac = audioContext();
  const voice = MELODY_VOICE[instrument] || 'piano';
  if (sound === 'samples') {
    try {
      await loadSamples(ac, voice, [midi]);
      playSample(ac, ac.destination, voice, midi, ac.currentTime + 0.01, dur, 0.7);
      return;
    } catch { /* fall back to synth */ }
  }
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  const t = ac.currentTime + 0.01;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t); osc.stop(t + dur + 0.02);
}
