// Transcription benchmark (browser). Renders the test songs from cases.js with
// the app's own backing-track renderer and instrument samples, runs the real
// analysis on them, and scores the result against the known answers.
// It can also score your own recordings against a reference you froze from
// your corrected chords and melody. Nothing leaves this page.

import { renderBacking } from '../js/backing.js';
import { jamScore } from '../js/progressions.js';
import { audioContext, decodeToMono, encodeWav } from '../js/audio.js';
import { loadSamples, playSample } from '../js/sampler.js';
import { extractFeatures } from '../js/analysis.js';
import { transcribe, transcribeMelody, alignMelody, DEFAULT_OPTIONS } from '../js/transcribe.js';
import { INSTRUMENTS, chordName, makeKey, keyFromName } from '../js/theory.js';
import { listTakes, getTake, saveTake } from '../js/storage.js';
import { unzip } from '../js/backup.js';
import { APP_VERSION } from '../js/config.js';
import { makeCases, reference, KINDS } from './cases.js';
import { timeline, chordScores, noteScores, noteF, tempoVerdict, keyScore, summarize } from './metrics.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const RATE = 32000;

// ---------- Rendering the test songs ----------

/** Mono samples of a test song: {samples, sampleRate}. */
async function renderCase(c) {
  let backing = null;
  if (c.spec) backing = await decodeToMono(await renderBacking(jamScore(c.spec), c.spec));
  if (!c.melody) return backing;

  const spb = 60 / c.tempo;
  const notes = c.melody.notes;
  const end = notes.reduce((t, n) => Math.max(t, (n.start + n.dur) * spb), 0) + 1.5;
  const seconds = Math.max(end, backing ? backing.samples.length / backing.sampleRate : 0);
  const ac = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  await loadSamples(audioContext(), c.melody.voice, notes.map((n) => n.midi));
  const lag = c.lag || 0; // overdub: the recording comes in late
  for (const n of notes) playSample(ac, ac.destination, c.melody.voice, n.midi, lag + n.start * spb, n.dur * spb * 0.95, 0.6);
  const out = (await ac.startRendering()).getChannelData(0);
  if (backing) {
    // Mix the chords 6 dB under the tune (by RMS), as when someone plays a lead over soft chords.
    const bk = await resample(backing, RATE, out.length);
    const g = (rms(out) / (rms(bk) || 1)) * 0.5;
    for (let i = 0; i < out.length; i++) out[i] += g * bk[i];
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / peak;
  return { samples: out, sampleRate: RATE };
}

function rms(x) {
  let e = 0;
  for (let i = 0; i < x.length; i++) e += x[i] * x[i];
  return Math.sqrt(e / Math.max(1, x.length));
}

/** Mono samples at `rate`, `length` long (padded with silence). */
async function resample(audio, rate, length) {
  const ac = new OfflineAudioContext(1, length, rate);
  const buf = ac.createBuffer(1, audio.samples.length, audio.sampleRate);
  buf.copyToChannel(audio.samples, 0);
  const src = ac.createBufferSource();
  src.buffer = buf; src.connect(ac.destination); src.start(0);
  return (await ac.startRendering()).getChannelData(0);
}

/** "C@0.00 Am@2.00 …" for looking at a case by eye. */
const sequence = (chords, fifths) => chords.map((c) => `${chordName(c, fifths)}@${c.t0.toFixed(2)}`).join(' ');

function analyse(audio, options) {
  const inst = INSTRUMENTS[options.instrument] || INSTRUMENTS.piano;
  const F = extractFeatures(audio.samples, audio.sampleRate, { minF: inst.minF, maxF: inst.maxF });
  return { F, score: transcribe(F, options) };
}

/** An overdub: the grid is known (as in Add melody); only the latency is found. */
async function runOverdub(c, t) {
  const audio = await renderCase(c);
  const inst = INSTRUMENTS[c.instrument];
  const F = extractFeatures(audio.samples, audio.sampleRate, { minF: inst.minF, maxF: inst.maxF });
  const spb = 60 / c.tempo, total = c.bars * c.beats;
  const grid = Array.from({ length: total + 1 }, (_, i) => i * spb);
  const shift = alignMelody(F, grid);
  const notes = transcribeMelody(F, { beatTimes: grid.map((x) => x + shift), grid: 2 });
  const est = notes.map((n) => ({ t0: n.start * spb, t1: (n.start + n.dur) * spb, midi: n.midi }));
  return {
    id: c.id, kind: c.kind, instrument: c.instrument,
    chords: null, notes: noteScores(reference(c).notes, est),
    lag: c.lag, estLag: shift, alignOk: Math.abs(shift - c.lag) <= 0.025,
    ms: Math.round(performance.now() - t),
  };
}

/**
 * A melody over one of your recordings (experimental Add melody): the chords are
 * transcribed as usual, and the melody, recorded separately and late, is fitted
 * to the beats found in them. Its notes are scored on the audio's clock, so a
 * score that starts a bar early or late isn't held against it.
 */
async function runOverlay(c, t) {
  const rec = await renderCase({ ...c, melody: null });
  const { score } = analyse(rec, { ...DEFAULT_OPTIONS, instrument: c.recInstrument, melody: false, chordEdits: {} });
  const audio = await renderCase({ ...c, spec: null }); // the melody alone, on the same clock
  const inst = INSTRUMENTS[c.instrument];
  const F = extractFeatures(audio.samples, audio.sampleRate, { minF: inst.minF, maxF: inst.maxF });
  const shift = alignMelody(F, score.beatTimes);
  const notes = transcribeMelody(F, { beatTimes: score.beatTimes.map((x) => x + shift), grid: 2 });
  return {
    id: c.id, kind: c.kind, instrument: c.instrument,
    chords: null, notes: noteScores(reference(c).notes, timeline({ ...score, notes, chords: [] }).notes),
    tempo: tempoVerdict(c.tempo, score.tempo), refTempo: c.tempo, estTempo: score.tempo,
    meter: score.beatsPerBar === c.beats, refMeter: c.beats, estMeter: score.beatsPerBar,
    lag: c.lag, estLag: shift, alignOk: Math.abs(shift - c.lag) <= 0.025,
    ms: Math.round(performance.now() - t),
  };
}

/** Score one test song. */
async function runCase(c) {
  const t = performance.now();
  if (c.kind === 'overdub') return runOverdub(c, t);
  if (c.kind === 'overlay') return runOverlay(c, t);
  const audio = await renderCase(c);
  const { score } = analyse(audio, { ...DEFAULT_OPTIONS, instrument: c.instrument, chordEdits: {} });
  const ref = reference(c), est = timeline(score);
  return {
    id: c.id, kind: c.kind, instrument: c.instrument,
    chords: ref.chords ? chordScores(ref.chords, est.chords) : null,
    notes: ref.notes ? noteScores(ref.notes, est.notes) : null,
    tempo: tempoVerdict(c.tempo, score.tempo), refTempo: c.tempo, estTempo: score.tempo,
    meter: score.beatsPerBar === c.beats, refMeter: c.beats, estMeter: score.beatsPerBar,
    refChords: ref.chords ? sequence(ref.chords, score.key.fifths) : undefined,
    estChords: ref.chords ? sequence(est.chords, score.key.fifths) : undefined,
    key: score.key.name === c.key, keyScore: keyScore(keyFromName(c.key), score.key), refKey: c.key, estKey: score.key.name,
    ms: Math.round(performance.now() - t),
  };
}

// ---------- Your recordings ----------

const isRecording = (take) => take.settings && !take.settings.jam && !take.settings.shared;

/** Seconds on the audio's clock → stored form (rounded to ms). */
const r3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Freeze the corrected transcription of a take as its reference. Chords always
 * (so only freeze a take once every chord is right); the melody only if it was
 * edited by hand; tempo, meter and key only if they were set by hand.
 */
async function freeze(id) {
  const take = await getTake(id);
  const s = take.settings;
  const audio = await decodeToMono(take.audio);
  const { score } = analyse(audio, { ...DEFAULT_OPTIONS, ...s });
  const tl = timeline(score);
  const truth = {
    v: 1, frozen: new Date().toISOString(), app: APP_VERSION,
    chords: tl.chords.map((c) => [r3(c.t0), r3(c.t1), c.root, c.quality, c.bass ?? null]),
    notes: Array.isArray(s.notes) ? tl.notes.map((n) => [r3(n.t0), r3(n.t1), n.midi]) : null,
    tempo: s.tempo > 0 ? s.tempo : null,
    beats: s.beatsPerBar > 0 ? s.beatsPerBar : null,
    key: s.key && s.key !== 'auto' ? s.key : null,
  };
  await saveTake({ ...take, settings: { ...s, truth } });
}

async function unfreeze(id) {
  const take = await getTake(id);
  const { truth, ...settings } = take.settings;
  await saveTake({ ...take, settings });
}

const truthTimeline = (truth) => ({
  chords: truth.chords.map(([t0, t1, root, quality, bass]) => ({ t0, t1, root, quality, ...(bass != null ? { bass } : {}) })),
  notes: truth.notes ? truth.notes.map(([t0, t1, midi]) => ({ t0, t1, midi })) : null,
});

/**
 * Score a take with a frozen reference two ways:
 * yours: your settings (tempo, meter, start/end…) but no chord or note edits
 * auto:  what a fresh transcription gives (metronome tempo kept, as the app would)
 */
async function runTake(take) {
  const s = take.settings, truth = truthTimeline(s.truth);
  const audio = await decodeToMono(take.audio);
  const modes = {
    yours: { ...DEFAULT_OPTIONS, ...s, chordEdits: {}, notes: null },
    auto: {
      ...DEFAULT_OPTIONS, instrument: s.instrument, skip: s.skip || 0, anchor: s.anchor ?? true,
      rigid: !!s.rigid, tempo: s.rigid ? s.tempo : 0, beatsPerBar: s.rigid ? s.beatsPerBar : 0, chordEdits: {},
    },
  };
  const rows = [];
  for (const [mode, options] of Object.entries(modes)) {
    const { score } = analyse(audio, options);
    const est = timeline(score);
    rows.push({
      id: take.title || take.id, kind: `yours:${mode}`, instrument: s.instrument,
      chords: chordScores(truth.chords, est.chords),
      notes: truth.notes ? noteScores(truth.notes, est.notes) : null,
      ...(s.truth.tempo ? { tempo: tempoVerdict(s.truth.tempo, score.tempo), refTempo: s.truth.tempo } : {}), estTempo: score.tempo,
      ...(s.truth.beats ? { meter: score.beatsPerBar === s.truth.beats, refMeter: s.truth.beats } : {}), estMeter: score.beatsPerBar,
      ...(s.truth.key ? { key: score.key.name === s.truth.key, keyScore: keyScore(keyFromName(s.truth.key), score.key), refKey: s.truth.key } : {}), estKey: score.key.name,
    });
  }
  return rows;
}

// ---------- Reporting ----------

const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Summary per kind, plus "all" for the synthetic songs. */
function summaries(rows) {
  const out = {};
  for (const k of [...new Set(rows.map((r) => r.kind))]) out[k] = summarize(rows.filter((r) => r.kind === k));
  const synth = rows.filter((r) => KINDS.includes(r.kind));
  if (synth.length) out.all = summarize(synth);
  return out;
}

const COLS = [
  ['Chord root', (s) => s.chords && s.chords.root],
  ['Maj/min', (s) => s.chords && s.chords.majmin],
  ['Exact chord', (s) => s.chords && s.chords.exact],
  ['Note F', (s) => s.notes && s.notes.f],
  ['Note F (any octave)', (s) => s.notes && s.notes.octaveF],
  ['Tempo', (s) => s.tempo],
  ['Meter', (s) => s.meter],
  ['Key', (s) => s.key],
  ['Key score', (s) => s.keyScore],
  ['Latency found', (s) => s.align],
];

function delta(now, base) {
  if (now == null || base == null) return '';
  const d = Math.round((now - base) * 100);
  return d ? ` <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span>` : ' <span class="same">±0</span>';
}

function showSummary(sum, base) {
  const head = `<tr><th></th><th>Songs</th>${COLS.map(([n]) => `<th>${n}</th>`).join('')}<th>Chord changes found ÷ real</th></tr>`;
  const body = Object.entries(sum).map(([k, s]) => {
    const b = base && base[k];
    return `<tr class="${k === 'all' ? 'all' : ''}"><th>${esc(k)}</th><td>${s.cases}</td>${COLS.map(([, f]) => `<td>${pct(f(s))}${b ? delta(f(s), f(b)) : ''}</td>`).join('')}<td>${s.chords ? s.chords.changeRatio.toFixed(2) : '–'}</td></tr>`;
  }).join('');
  $('summary').innerHTML = `<table>${head}${body}</table>` + (base ? '<p class="hint">Small numbers after a value: change in percentage points from <code>baseline.json</code>.</p>' : '');
}

function showRows(rows) {
  const tick = (ok, est, ref) => (ok == null ? esc(est ?? '–') : `<span class="${ok === true || ok === 'ok' ? 'ok' : 'bad'}" title="real: ${esc(ref)}">${esc(est)}</span>`);
  $('rows').innerHTML = `<table><tr><th>Song</th><th>Instrument</th><th>Tempo</th><th>Meter</th><th>Key</th><th>Root</th><th>Maj/min</th><th>Exact</th><th>Changes</th><th>Note F</th><th>Any octave</th><th></th></tr>${rows.map((r, i) => {
    const nf = r.notes ? noteF(r.notes) : null, of = r.notes ? noteF({ ...r.notes, hits: r.notes.octaveHits }) : null;
    if (r.kind === 'overdub') r = { ...r, estTempo: `lag ${Math.round(r.estLag * 1000)} ms`, tempo: r.alignOk, refTempo: `${Math.round(r.lag * 1000)} ms` };
    return `<tr><td>${esc(r.id)}</td><td>${esc(r.instrument)}</td><td>${tick(r.tempo, r.estTempo, r.refTempo)}</td><td>${tick(r.meter, r.estMeter, r.refMeter)}</td><td>${tick(r.key, r.estKey, r.refKey)}</td>`
      + `<td>${pct(r.chords && r.chords.root)}</td><td>${pct(r.chords && r.chords.majmin)}</td><td>${pct(r.chords && r.chords.exact)}</td><td>${r.chords ? `${r.chords.estChanges}/${r.chords.refChanges}` : '–'}</td>`
      + `<td>${nf ? pct(nf.f) : '–'}</td><td>${of ? pct(of.f) : '–'}</td><td>${KINDS.includes(r.kind) ? `<button data-listen="${i}">▶</button>` : ''}</td></tr>`;
  }).join('')}</table>`;
}

let result = null, cases = [], audioEl = null;

function publish(rows, meta) {
  const sum = summaries(rows);
  result = { meta: { ...meta, app: APP_VERSION, browser: navigator.userAgent, date: new Date().toISOString() }, summary: sum, rows };
  window.benchResult = result;
  showSummary(sum, baseline && meta.seed === baseline.meta.seed && meta.count === baseline.meta.count ? baseline.summary : null);
  showRows(rows);
  $('download').disabled = false;
}

let baseline = null;
fetch('./baseline.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((b) => { baseline = b; }).catch(() => {});

async function runSynthetic() {
  const seed = Number($('seed').value) || 1, count = Math.max(1, Math.min(50, Number($('count').value) || 10));
  const kinds = KINDS.filter((k) => $(`k-${k}`).checked);
  cases = makeCases({ seed, count }).filter((c) => kinds.includes(c.kind));
  const rows = [];
  busy(true);
  for (const [i, c] of cases.entries()) {
    $('status').textContent = `Song ${i + 1} of ${cases.length}: ${c.id}…`;
    try { rows.push(await runCase(c)); } catch (err) { console.error(err); rows.push({ id: c.id, kind: c.kind, error: String(err) }); }
    if (i % 4 === 3) publish(rows.filter((r) => !r.error), { seed, count, kinds });
  }
  publish(rows.filter((r) => !r.error), { seed, count, kinds });
  const errs = rows.filter((r) => r.error);
  $('status').textContent = `Done: ${rows.length - errs.length} songs scored${errs.length ? `, ${errs.length} failed (see console)` : ''}.`;
  busy(false);
  return result;
}

async function runTakes(takes) {
  const rows = [];
  busy(true);
  for (const [i, t] of takes.entries()) {
    $('status').textContent = `Recording ${i + 1} of ${takes.length}: ${t.title || t.id}…`;
    try { rows.push(...await runTake(t)); } catch (err) { console.error(err); }
  }
  publish(rows, { source: 'recordings', count: takes.length });
  $('status').textContent = `Done: ${takes.length} recordings scored.`;
  busy(false);
}

function busy(on) {
  document.querySelectorAll('button.run').forEach((b) => { b.disabled = on; });
}

// ---------- Library list ----------

async function showLibrary() {
  let takes = [];
  try { takes = (await listTakes()).filter(isRecording); } catch { /* no library on this address */ }
  if (!takes.length) {
    $('library').innerHTML = '<p class="hint">No recordings in the Library on this address. Open this page on the same site where you use Riff Score (for example riffscore.app/bench/), or load a Library backup below.</p>';
    $('run-takes').disabled = true;
    return;
  }
  const frozen = takes.filter((t) => t.settings.truth);
  $('run-takes').disabled = !frozen.length;
  $('library').innerHTML = `<table><tr><th>Recording</th><th>Your edits</th><th>Reference</th><th></th></tr>${takes.map((t) => {
    const s = t.settings, nEdits = Object.keys(s.chordEdits || {}).length;
    const edits = `${nEdits} chord${nEdits === 1 ? '' : 's'}${Array.isArray(s.notes) ? ' · melody' : ''}`;
    const ref = s.truth ? `frozen ${esc(s.truth.frozen.slice(0, 10))} (${s.truth.chords.length} chords${s.truth.notes ? `, ${s.truth.notes.length} notes` : ''})` : '–';
    return `<tr><td>${esc(t.title || t.id)}</td><td>${edits}</td><td>${ref}</td><td>${s.truth
      ? `<button data-refreeze="${esc(t.id)}">Freeze again</button> <button data-unfreeze="${esc(t.id)}">Remove</button>`
      : `<button data-freeze="${esc(t.id)}">Freeze as reference</button>`}</td></tr>`;
  }).join('')}</table>`;
}

$('library').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  b.disabled = true;
  try {
    if (b.dataset.unfreeze) await unfreeze(b.dataset.unfreeze);
    else await freeze(b.dataset.freeze || b.dataset.refreeze);
  } catch (err) { alert(`Could not do that: ${err.message || err}`); }
  showLibrary();
});

$('run-takes').addEventListener('click', async () => {
  const list = (await listTakes()).filter((t) => isRecording(t) && t.settings.truth);
  const full = [];
  for (const t of list) full.push(await getTake(t.id));
  runTakes(full);
});

$('zip').addEventListener('change', async () => {
  const f = $('zip').files[0];
  if (!f) return;
  try {
    const files = unzip(await f.arrayBuffer());
    const index = JSON.parse(new TextDecoder().decode(files['library.json']));
    const takes = index.takes.filter((t) => isRecording(t) && t.settings.truth && files[t.audioFile])
      .map((t) => ({ ...t, audio: new Blob([files[t.audioFile]], { type: t.audioType }) }));
    if (!takes.length) { $('status').textContent = 'That backup has no recordings with a frozen reference.'; return; }
    runTakes(takes);
  } catch (err) { $('status').textContent = `Could not read that file: ${err.message || err}`; }
});

$('run').addEventListener('click', runSynthetic);
$('download').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 1)], { type: 'application/json' }));
  a.download = `bench-${result.meta.source || `seed${result.meta.seed}`}-${result.meta.date.slice(0, 10)}.json`;
  a.click();
});
$('rows').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-listen]');
  if (!b) return;
  const r = result.rows[Number(b.dataset.listen)], c = cases.find((x) => x.id === r.id);
  if (!c) return;
  b.textContent = '…';
  const audio = await renderCase(c);
  if (audioEl) { audioEl.pause(); URL.revokeObjectURL(audioEl.src); }
  audioEl = new Audio(URL.createObjectURL(encodeWav(audio.samples, audio.sampleRate)));
  audioEl.play();
  b.textContent = '▶';
  const sc = c.spec ? jamScore(c.spec) : null;
  $('status').textContent = sc ? `${c.id}: ${sc.chords.map((ch) => chordName(ch, sc.key.fifths)).join(' ')}` : `${c.id}: melody in ${c.key}`;
});

for (const k of KINDS) $(`k-${k}`).checked = !params.get('kinds') || params.get('kinds').split(',').includes(k);
if (params.get('seed')) $('seed').value = params.get('seed');
if (params.get('count')) $('count').value = params.get('count');
window.bench = { runSynthetic, makeCases, makeKey };
showLibrary();
if (params.get('auto') === '1') runSynthetic();
