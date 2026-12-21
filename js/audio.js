// Browser audio: microphone recording with optional metronome/count-in,
// decoding to mono samples, and synth playback of a transcription.

import { fullVoicing, sendToReverb } from './sound.js';
import { CHORD_VOICE, MELODY_VOICE, loadSamples, playSample } from './sampler.js';
import { resample } from './dsp.js';
import { mod12, bassPc } from './theory.js';

let ctx = null;
export function audioContext() {
  if (!ctx) {
    setSession(micOpen ? 'auto' : 'playback');
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// iOS audio session. 'playback' plays like a music app, even with the ringer
// switch on silent, but iOS then refuses the microphone ("audio session category
// is not compatible with audio capture"). So it is 'auto' (iOS's own choice,
// which allows recording) while the microphone is open, and 'playback' otherwise.
let micOpen = 0;
function setSession(type) {
  try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { /* older Safari */ }
}

/** Open the microphone, untouched by voice processing. Pair every call with closeMic(). */
export async function openMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error(window.isSecureContext ? "this browser doesn't offer microphone access" : 'the microphone needs a secure (https) connection');
  }
  micOpen++;
  setSession('auto');
  stayAwake('mic', true); // ask now, while the tap still counts as a user gesture
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    micOpen = Math.max(0, micOpen - 1);
    if (!micOpen) { setSession('playback'); stayAwake('mic', false); }
    throw err;
  }
}

/** Close a microphone stream from openMic(). */
export function closeMic(stream) {
  if (!stream || stream.closedByUs) return;
  stream.closedByUs = true;
  stream.getTracks().forEach((t) => t.stop());
  micOpen = Math.max(0, micOpen - 1);
  if (!micOpen) { setSession('playback'); stayAwake('mic', false); }
}

// Keep the screen on while the microphone is open (recording, the tuner, tempo
// detection) or something is playing, so the phone doesn't dim or lock before
// you can press Stop. Two ways, both used on iPhone:
// - the Screen Wake Lock API. Browsers drop the lock when the page is hidden,
//   so it is asked for again on return.
// - a tiny silent video playing on a loop, unseen. iOS doesn't sleep while
//   video plays, and this works where the Wake Lock doesn't: in a home-screen
//   app before iOS 18.4, the lock was granted but the screen slept anyway.
const awakeFor = new Set(); // reasons: 'mic', 'play'
/** Keep the screen on (or stop) for one reason; it sleeps once no reason is left. Call it during a tap when turning on. */
export function stayAwake(reason, on) {
  if (on) { awakeFor.add(reason); keepAwake(); return; }
  awakeFor.delete(reason);
  if (!awakeFor.size) letSleep();
}

const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
// 16×16 black, 2 s, H.264 baseline, no sound (1.5 KB). A data URL, because iOS
// wants range requests for video files and the dev server doesn't do them.
const AWAKE_MP4 = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMqbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlV0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHNbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABeG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAThzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMACDxYuSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAoIAAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAABAAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAACeAAAAAoAAAAUc3RjbwAAAAAAAAABAAADWgAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAoptZGF0AAACYgYF//9e3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBb///w9FAAFPf4AAAAAGQZo4CvqA';
let awakeVideo = null;
function videoAwake(on) {
  if (!IOS) return;
  if (!on) { if (awakeVideo) awakeVideo.pause(); return; }
  if (!awakeVideo) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.setAttribute('aria-hidden', 'true');
    v.src = AWAKE_MP4;
    awakeVideo = v;
  }
  if (awakeVideo.paused) awakeVideo.play().catch(() => { /* not allowed now: the wake lock may still work */ });
}

let wakeLock = null, wakePending = false;
function keepAwake() {
  if (!awakeFor.size || document.visibilityState !== 'visible') return;
  videoAwake(true);
  if (wakeLock || wakePending || !navigator.wakeLock) return;
  wakePending = true;
  navigator.wakeLock.request('screen').then((lock) => {
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
    wakeLock = lock;
    if (!awakeFor.size) letSleep(); // no longer wanted by the time it came
  }).catch(() => { /* refused (battery saver, no permission): the screen may sleep */ })
    .finally(() => { wakePending = false; });
}
function letSleep() {
  videoAwake(false);
  const lock = wakeLock;
  wakeLock = null;
  if (lock) lock.release().catch(() => {});
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', keepAwake);

function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function click(ac, time, accent, dest = ac.destination) {
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
  osc.connect(g).connect(dest);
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
 * `metronome.sound` false keeps the clicks silent (for a flashing beat only).
 * onBeat(n, accent) is called on every metronome beat (count-in included), in
 * time with the click you hear.
 * @param {{metronome?: {bpm:number, beatsPerBar:number, countIn:boolean, sound?:boolean}, onLevel?:(v:number)=>void, onStart?:()=>void, onCount?:(n:number)=>void, onBeat?:(n:number, accent:boolean)=>void}} o
 */
export async function startRecording({ metronome, onLevel, onStart, onCount, onBeat } = {}) {
  // Create/resume audio during the tap: browsers (iOS especially) only allow it then.
  const ac = audioContext();
  const stream = await openMic();
  try {
    return await recordFrom(ac, stream, { metronome, onLevel, onStart, onCount, onBeat });
  } catch (err) {
    closeMic(stream); // don't leave the mic on after a failure
    throw err;
  }
}

async function recordFrom(ac, stream, { metronome, onLevel, onStart, onCount, onBeat }) {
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

  const rec = window.MediaRecorder ? mediaRecorder(stream) : await pcmRecorder(ac, src);

  // Metronome scheduling
  let metroTimer = 0;
  let startDelay = 0;
  if (metronome) {
    const period = 60 / metronome.bpm;
    const countBeats = metronome.countIn ? metronome.beatsPerBar : 0;
    const sound = metronome.sound !== false;
    // What you see waits for what you hear (Bluetooth headphones lag a lot).
    const lag = sound ? (ac.outputLatency || ac.baseLatency || 0) : 0;
    let next = ac.currentTime + 0.1, n = 0;
    startDelay = 0.1 + countBeats * period;
    const schedule = () => {
      while (next < ac.currentTime + 0.2) {
        const accent = n % metronome.beatsPerBar === 0, wait = Math.max(0, (next + lag - ac.currentTime) * 1000);
        if (sound) click(ac, next, accent);
        // Show the count-in beats (4, 3, 2, 1) in time with the clicks.
        if (onCount && n < countBeats) {
          const left = countBeats - n;
          setTimeout(() => onCount(left), wait);
        }
        if (onBeat) { const k = n; setTimeout(() => onBeat(k, accent), wait); }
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
    mimeType: rec.mimeType,
    stop: async () => {
      const blob = await rec.stop();
      clearInterval(metroTimer);
      cancelAnimationFrame(raf);
      closeMic(stream);
      src.disconnect();
      return blob;
    },
    cancelMetronome: () => clearInterval(metroTimer),
  };
}

/** The usual recorder: compressed audio (WebM/Opus, MP4…) via MediaRecorder. */
function mediaRecorder(stream) {
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  return {
    get mimeType() { return rec.mimeType || mime || 'audio/webm'; },
    start: () => rec.start(),
    stop: () => new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
      rec.stop();
    }),
  };
}

// Fallback for browsers without MediaRecorder (Ladybird, for one): take the raw
// samples through Web Audio and save them as a WAV file at the analysis rate.
const WAV_RATE = 22050;
// Each block carries the frame it was captured at, so a recording can be lined
// up exactly with sound played on the same audio clock (see recordOver).
const CAPTURE = `registerProcessor('riffscore-capture', class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage({ f: currentFrame, d: c.slice(0) }); return true; }
});`;
let captureModule = null; // added once per audio context

async function pcmRecorder(ac, src) {
  const chunks = [];
  let on = false;
  const sink = ac.createGain(); // keeps the graph running without sending the mic to the speakers
  sink.gain.value = 0;
  sink.connect(ac.destination);
  let node = null;
  if (ac.audioWorklet && window.AudioWorkletNode) {
    try {
      if (!captureModule) {
        const url = URL.createObjectURL(new Blob([CAPTURE], { type: 'application/javascript' }));
        captureModule = ac.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      }
      await captureModule;
      node = new AudioWorkletNode(ac, 'riffscore-capture', { channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (e) => { if (on) chunks.push(e.data.d); };
    } catch { captureModule = null; node = null; }
  }
  if (!node) {
    node = ac.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => { if (on) chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
  }
  src.connect(node);
  node.connect(sink);
  return {
    mimeType: 'audio/wav',
    start: () => { on = true; },
    stop: async () => {
      on = false;
      node.disconnect(); sink.disconnect();
      if (node.port) node.port.onmessage = null;
      const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.length; }
      const rate = Math.min(ac.sampleRate, WAV_RATE);
      return encodeWav(rate === ac.sampleRate ? all : resample(all, ac.sampleRate, rate), rate);
    },
  };
}

/**
 * Record the microphone while a backing track plays, on one audio clock, so the
 * recording can be placed exactly against the track. Use headphones: with
 * speakers the microphone hears the track too.
 *
 * `clickBeats` count-in clicks (every `spb` s) come before the track starts.
 * `loop` {start, end} (s of the track): go round that part until stopped, so a
 * melody can carry on for as many passes as the player likes.
 * `from` (s of the track) is where it starts playing, right after the clicks (a
 * recording's bar 1); `until` (s of the track) is where it stops, if given.
 * Resolves (once the track has started playing) to
 *   {stop(): Promise<result|null>, cancel(), ended: Promise, trackStart}
 * where result = {samples, sampleRate, start, end, latency}: `start` is the time
 * in the backing track (s) at the recording's first sample, latency included;
 * `end` is the track time heard when Stop was pressed (counted on through loops).
 * onTick(trackTime) is called every animation frame with what you hear now.
 */
export async function recordOver(track, { clickBeats = 0, spb = 0.5, beatsPerBar = 4, loop = null, from = 0, until = 0, onLevel, onCount, onTick } = {}) {
  const ac = audioContext();
  const buf = await ac.decodeAudioData(await track.arrayBuffer());
  const stream = await openMic();
  const mic = ac.createMediaStreamSource(stream);
  const out = ac.createGain(); // the track and the clicks: cut at once on cancel
  out.connect(ac.destination);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 1024;
  mic.connect(analyser);
  const level = new Float32Array(analyser.fftSize);
  const sink = ac.createGain();
  sink.gain.value = 0; // keeps the capture running without sending the mic to the speakers
  sink.connect(ac.destination);

  // Raw samples with their frame numbers (MediaRecorder can't tell when it started).
  const chunks = [];
  let first = -1, node;
  try {
    if (!(ac.audioWorklet && window.AudioWorkletNode)) throw new Error('no worklet');
    if (!captureModule) {
      const url = URL.createObjectURL(new Blob([CAPTURE], { type: 'application/javascript' }));
      captureModule = ac.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    }
    await captureModule;
    node = new AudioWorkletNode(ac, 'riffscore-capture', { channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => { if (first < 0) first = e.data.f; chunks.push(e.data.d); };
  } catch {
    captureModule = null;
    node = ac.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => {
      if (first < 0) first = Math.round((e.playbackTime - 4096 / ac.sampleRate) * ac.sampleRate);
      chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
  }
  mic.connect(node);
  node.connect(sink);

  const t0 = ac.currentTime + 0.3;
  for (let i = 0; i < clickBeats; i++) {
    click(ac, t0 + i * spb, i % beatsPerBar === 0, out);
    if (onCount) setTimeout(() => onCount(clickBeats - i), Math.max(0, (t0 + i * spb - ac.currentTime) * 1000));
  }
  // Context time of track time 0 (earlier than the first click when starting part-way in).
  const trackStart = t0 + clickBeats * spb - from;
  const player = ac.createBufferSource();
  player.buffer = buf;
  if (loop) { player.loop = true; player.loopStart = loop.start; player.loopEnd = loop.end; }
  player.connect(out);
  const at = Math.max(0, from); // a start before the recording's first sample: wait for it
  if (until > at) player.start(trackStart + at, at, until - at);
  else player.start(trackStart + at, at);
  const ended = new Promise((resolve) => { player.onended = resolve; });

  // What you hear lags what's scheduled by the output latency; what the mic
  // captures lags what you play by the input latency.
  const outLat = (ac.outputLatency || 0) + (ac.baseLatency || 0);
  const settings = stream.getAudioTracks()[0]?.getSettings?.() || {};
  const latency = Math.max(0, Math.min(0.5, outLat + (Number(settings.latency) || 0)));

  let raf = 0;
  const tick = () => {
    analyser.getFloatTimeDomainData(level);
    let peak = 0;
    for (const v of level) peak = Math.max(peak, Math.abs(v));
    if (onLevel) onLevel(peak);
    if (onTick) onTick(ac.currentTime - outLat - trackStart);
    raf = requestAnimationFrame(tick);
  };
  tick();

  let done = false;
  const finish = () => {
    if (done) return false;
    done = true;
    cancelAnimationFrame(raf);
    try { player.stop(); } catch { /* not started yet */ }
    out.disconnect(); mic.disconnect(); node.disconnect(); sink.disconnect();
    if (node.port) node.port.onmessage = null;
    closeMic(stream);
    return true;
  };
  return {
    trackStart,
    ended,
    cancel: () => { finish(); },
    stop: async () => {
      const end = ac.currentTime - outLat - trackStart;
      if (!finish() || first < 0) return null;
      const samples = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) { samples.set(c, at); at += c.length; }
      return { samples, sampleRate: ac.sampleRate, start: first / ac.sampleRate - trackStart - latency, end, latency };
    },
  };
}

/** 16-bit PCM WAV: one Float32Array (mono) or an array of channels (e.g. [left, right]). */
export function encodeWav(samples, rate) {
  const chans = Array.isArray(samples) ? samples : [samples];
  const nc = chans.length, n = chans[0].length;
  const buf = new ArrayBuffer(44 + n * nc * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const x = Math.max(-1, Math.min(1, chans[c][i]));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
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
 * Chords are struck again every bar (so long chords don't fade away), with a
 * bass note on the root underneath unless `bass` is off or the take is a bass part.
 * Added parts (`score.parts`) play with the melody, each in its own instrument's voice.
 * @param {{melody?:boolean, chords?:boolean, bass?:boolean, sound?:'samples'|'synth', from?:number, to?:number, onEnd?:()=>void, onFallback?:(err)=>void}} o
 */
export async function playScore(score, { melody = true, chords = true, bass = true, sound = 'samples', from = 0, to = Infinity, onEnd, onFallback } = {}) {
  const ac = audioContext();
  const spb = 60 / score.tempo;
  const end = Math.min(to, score.measures * score.beatsPerBar);
  const inRange = (list) => list.filter((n) => n.start >= from && n.start < end).map((n) => ({ ...n, dur: Math.min(n.dur, end - n.start) }));
  const notes = melody ? inRange(score.notes) : [];
  const parts = melody ? (score.parts || []).map((p) => ({ voice: MELODY_VOICE[p.instrument] || 'piano', notes: inRange(p.notes || []) })) : [];
  const chordList = chords
    ? score.chords.filter((c) => c.root >= 0 && c.start + c.dur > from && c.start < end)
      .map((c) => ({ ...c, dur: Math.min(c.start + c.dur, end) - c.start }))
    : [];
  const melVoice = MELODY_VOICE[score.instrument] || 'piano';
  const chdVoice = CHORD_VOICE[score.instrument] || 'piano';
  // Strike each chord at its start and again at every bar line inside it.
  const M = score.beatsPerBar;
  const strikes = [];
  for (const c of chordList) {
    const stops = [c.start];
    for (let b = Math.floor(c.start / M) * M + M; b < c.start + c.dur; b += M) stops.push(b);
    stops.forEach((b, i) => {
      const e = i + 1 < stops.length ? stops[i + 1] : c.start + c.dur;
      if (e > from && b < end) strikes.push({ chord: c, start: Math.max(b, from), end: Math.min(e, end), first: i === 0 });
    });
  }
  const chordNotes = strikes.map((s) => fullVoicing(s.chord, chdVoice));
  const withBass = bass && chords && score.instrument !== 'bass';
  let prevBass = 40;
  const bassNotes = withBass ? strikes.map((s) => {
    let m = 31 + mod12(bassPc(s.chord) - 31); // G1..F#2 (the slash note for F/A)
    if (Math.abs(m + 12 - prevBass) < Math.abs(m - prevBass) && m + 12 <= 50) m += 12;
    prevBass = m;
    return m;
  }) : [];

  let useSamples = sound === 'samples';
  if (useSamples) {
    try {
      await Promise.all([
        loadSamples(ac, melVoice, notes.map((n) => n.midi)),
        ...parts.map((p) => loadSamples(ac, p.voice, p.notes.map((n) => n.midi))),
        loadSamples(ac, chdVoice, chordNotes.flat()),
        bassNotes.length ? loadSamples(ac, 'bass', bassNotes) : null,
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
  const wet = sendToReverb(ac, master, 0.16); // a little room around it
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
  for (const p of parts) {
    for (const n of p.notes) {
      if (useSamples) sample(p.voice, n.midi, n.start * spb, n.dur * spb * 0.95, 0.8);
      else synth(n.midi, n.start * spb, n.dur * spb * 0.95, 'square', 0.12);
    }
  }
  strikes.forEach((s, i) => {
    const strum = chdVoice === 'guitar' ? 0.014 : 0; // little downstroke for guitar
    const vn = chordNotes[i];
    // More notes: each softer, so the chord sits under the melody. Later strikes a bit softer.
    const level = (notes.length || parts.some((p) => p.notes.length) ? 0.2 : 0.32) * Math.min(1, 4 / vn.length) * (s.first ? 1 : 0.8);
    vn.forEach((p, k) => {
      const start = s.start * spb + k * strum, dur = (s.end - s.start) * spb * 0.98 - k * strum;
      if (useSamples) sample(chdVoice, p, start, dur, level);
      else synth(p, start, dur, 'sine', 0.05);
    });
    if (bassNotes.length) {
      const dur = (s.end - s.start) * spb * 0.95;
      if (useSamples) sample('bass', bassNotes[i], s.start * spb, dur, 0.7);
      else synth(bassNotes[i], s.start * spb, dur, 'triangle', 0.18);
    }
  });

  const total = score.measures * score.beatsPerBar * spb;
  const timer = setTimeout(() => onEnd && onEnd(), ((end - from) * spb + 0.6) * 1000);
  const stop = () => {
    clearTimeout(timer);
    master.gain.setTargetAtTime(0, ac.currentTime, 0.02);
    setTimeout(() => { nodes.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } }); master.disconnect(); if (wet) wet.disconnect(); }, 100);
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
