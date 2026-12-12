// Riff Score UI controller.

import { startRecording, decodeToMono, playScore } from './audio.js';
import { transcribe, DEFAULT_OPTIONS } from './transcribe.js';
import { extractFeatures } from './analysis.js';
import { renderScore } from './render.js';
import { toMusicXML } from './musicxml.js';
import { toMidi } from './midi.js';
import { INSTRUMENTS, ALL_KEYS, chordName, parseChord } from './theory.js';
import { saveTake, listTakes, getTake, deleteTake } from './storage.js';
import { ScoreFollower } from './follow.js';
import { guitarShape, diagramSvg } from './guitar.js';

const $ = (id) => document.getElementById(id);

const state = {
  id: null,
  created: 0,
  blob: null,
  features: null,
  featuresFor: null, // instrument the features were extracted for
  audio: null, // {samples, sampleRate}
  settings: { ...DEFAULT_OPTIONS, chordEdits: {} },
  score: null,
  recorder: null,
  stopPlayback: null,
  synth: null, // handle of the transcription playback ({stop, position})
};

// ---------- Setup ----------

for (const [id, inst] of Object.entries(INSTRUMENTS)) $('instrument').add(new Option(inst.label, id));
$('instrument').value = localStorage.getItem('riffscore.instrument') || 'piano';
$('metro-on').checked = localStorage.getItem('riffscore.metro') === '1';
$('metro-bpm').value = localStorage.getItem('riffscore.bpm') || 100;
$('metro-opts').hidden = !$('metro-on').checked;

$('key-sel').add(new Option('Auto', 'auto'));
for (const k of ALL_KEYS) $('key-sel').add(new Option(k.name, k.name));

document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

function showView(v) {
  document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('view-record').hidden = v !== 'record';
  $('view-library').hidden = v !== 'library';
  if (v === 'library') refreshLibrary();
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function busy(on, text = 'Analyzing…') {
  $('busy').hidden = !on;
  $('busy-text').textContent = text;
}

// ---------- Recording ----------

$('metro-on').addEventListener('change', () => {
  $('metro-opts').hidden = !$('metro-on').checked;
  localStorage.setItem('riffscore.metro', $('metro-on').checked ? '1' : '0');
});
$('instrument').addEventListener('change', () => {
  localStorage.setItem('riffscore.instrument', $('instrument').value);
  if (state.audio) {
    state.settings.instrument = $('instrument').value;
    analyze();
  }
});

let timerId = 0;
function drawLevel(v) {
  const c = $('meter'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = v > 0.95 ? '#d6452f' : '#3a9d5d';
  g.fillRect(0, 0, Math.min(1, v * 1.2) * c.width, c.height);
}

$('rec-btn').addEventListener('click', async () => {
  const btn = $('rec-btn');
  if (state.recorder) {
    const rec = state.recorder;
    state.recorder = null;
    clearInterval(timerId);
    btn.classList.remove('recording');
    btn.textContent = 'Record';
    drawLevel(0);
    const blob = await rec.stop();
    loadBlob(blob, { metronome: rec.metronome });
    return;
  }
  stopPlayback();
  const useMetro = $('metro-on').checked;
  const bpm = Math.max(40, Math.min(240, Number($('metro-bpm').value) || 100));
  const metronome = useMetro ? { bpm, beatsPerBar: Number($('metro-meter').value), countIn: true } : null;
  if (useMetro) localStorage.setItem('riffscore.bpm', bpm);
  try {
    btn.disabled = true;
    if (metronome) { btn.classList.add('counting'); btn.textContent = 'Count-in…'; }
    const rec = await startRecording({
      metronome,
      onLevel: drawLevel,
      onStart: () => {
        btn.classList.remove('counting');
        btn.classList.add('recording');
        btn.textContent = 'Stop';
        btn.disabled = false;
        const t0 = Date.now();
        timerId = setInterval(() => {
          const s = Math.floor((Date.now() - t0) / 1000);
          $('rec-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        }, 250);
      },
    });
    rec.metronome = metronome;
    state.recorder = rec;
  } catch (err) {
    btn.disabled = false;
    btn.classList.remove('counting', 'recording');
    btn.textContent = 'Record';
    toast(err && err.name === 'NotAllowedError' ? 'Microphone permission was denied.' : `Could not start recording: ${err.message || err}`, 4000);
  }
});

$('file-in').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) {
    loadBlob(f, { title: f.name.replace(/\.[^.]+$/, '') });
  }
  e.target.value = '';
});

async function loadBlob(blob, { metronome = null, title = '', settings = null, id = null, created = 0 } = {}) {
  stopPlayback();
  state.id = id;
  state.created = created || Date.now();
  state.blob = blob;
  state.features = null;
  state.settings = settings
    ? { ...DEFAULT_OPTIONS, ...settings }
    : {
      ...DEFAULT_OPTIONS,
      chordEdits: {},
      instrument: $('instrument').value,
      tempo: metronome ? metronome.bpm : 0,
      rigid: !!metronome,
      beatsPerBar: metronome ? metronome.beatsPerBar : 0,
    };
  $('instrument').value = state.settings.instrument;
  $('title').value = title || `Riff ${new Date(state.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
  const player = $('player');
  if (player.src) URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(blob);
  $('result').hidden = true;
  busy(true, 'Decoding audio…');
  try {
    state.audio = await decodeToMono(blob);
  } catch (err) {
    busy(false);
    toast('Could not decode that audio file.', 4000);
    return;
  }
  await analyze();
}

let worker = null;
function runExtraction(samples, sampleRate, range) {
  try {
    worker = worker || new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) return Promise.resolve(extractFeatures(samples, sampleRate, range));
  return new Promise((resolve, reject) => {
    worker.onmessage = (e) => (e.data.ok ? resolve(e.data.F) : reject(new Error(e.data.error)));
    worker.onerror = (e) => { worker = null; resolve(extractFeatures(samples, sampleRate, range)); e.preventDefault(); };
    worker.postMessage({ samples: samples.slice(), sampleRate, range });
  });
}

async function analyze() {
  const inst = INSTRUMENTS[state.settings.instrument] || INSTRUMENTS.piano;
  busy(true, 'Listening for notes and chords…');
  try {
    state.features = await runExtraction(state.audio.samples, state.audio.sampleRate, { minF: inst.minF, maxF: inst.maxF });
    state.featuresFor = state.settings.instrument;
  } catch (err) {
    busy(false);
    toast(`Analysis failed: ${err.message || err}`, 4000);
    return;
  }
  busy(false);
  $('result').hidden = false;
  retranscribe();
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- Transcription & controls ----------

function retranscribe() {
  if (!state.features) return;
  stopPlayback();
  stopFollow('synth');
  state.score = transcribe(state.features, state.settings);
  syncControls();
  drawScore();
}

function syncControls() {
  const s = state.settings, sc = state.score;
  $('tempo').value = sc.tempo;
  $('tempo-auto').disabled = !s.tempo;
  $('meter-sel').value = String(s.beatsPerBar || 0);
  $('meter-sel').options[0].text = s.beatsPerBar ? 'Auto' : `Auto (${sc.beatsPerBar}/4)`;
  $('key-sel').value = s.key;
  $('key-sel').options[0].text = s.key === 'auto' ? `Auto (${sc.key.name})` : 'Auto';
  $('grid-sel').value = String(s.grid);
  $('chord-sel').value = s.chordRes;
  $('melody-on').checked = s.melody;
  const chords = sc.chords.filter((c) => c.root >= 0).length;
  $('detected').textContent = `${sc.measures} bars · ${sc.notes.length} notes · ${chords} chord symbols` +
    (s.tempo ? '' : ' · tempo detected automatically');
}

function drawScore() {
  const sc = state.score;
  const title = $('title').value.trim() || 'Untitled riff';
  $('sheet-title').textContent = title;
  $('sheet-meta').textContent = `♩ = ${sc.tempo} · ${sc.beatsPerBar}/4 · ${sc.key.name} · ${INSTRUMENTS[sc.instrument].label}`;
  const width = Math.max(320, Math.min(940, $('sheet').clientWidth - 16));
  $('score').innerHTML = renderScore(sc, { width, measuresPerLine: printing ? 4 : undefined, diagrams: $('diagrams-on').checked });
  follower.refresh(sc.beatsPerBar);
}

let printing = false;
window.addEventListener('beforeprint', () => { if (state.score) { printing = true; drawScoreFixed(); } });
window.addEventListener('afterprint', () => { printing = false; if (state.score) drawScore(); });
function drawScoreFixed() {
  $('score').innerHTML = renderScore(state.score, { width: 760, measuresPerLine: 4, diagrams: $('diagrams-on').checked });
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.score && !printing && drawScore(), 150);
});

$('title').addEventListener('input', () => state.score && drawScore());
$('tempo').addEventListener('change', () => {
  const v = Number($('tempo').value);
  if (v >= 30 && v <= 260) { state.settings.tempo = v; retranscribe(); }
});
$('tempo-auto').addEventListener('click', () => { state.settings.tempo = 0; state.settings.rigid = false; retranscribe(); });
$('meter-sel').addEventListener('change', () => { state.settings.beatsPerBar = Number($('meter-sel').value); state.settings.barShift = 0; retranscribe(); });
$('key-sel').addEventListener('change', () => { state.settings.key = $('key-sel').value; retranscribe(); });
$('grid-sel').addEventListener('change', () => { state.settings.grid = Number($('grid-sel').value); retranscribe(); });
$('chord-sel').addEventListener('change', () => { state.settings.chordRes = $('chord-sel').value; state.settings.chordEdits = {}; retranscribe(); });
$('melody-on').addEventListener('change', () => { state.settings.melody = $('melody-on').checked; retranscribe(); });
$('shift-left').addEventListener('click', () => { state.settings.barShift -= 1; state.settings.chordEdits = {}; retranscribe(); });
$('shift-right').addEventListener('click', () => { state.settings.barShift += 1; state.settings.chordEdits = {}; retranscribe(); });

$('diagrams-on').checked = localStorage.getItem('riffscore.diagrams') !== '0';
$('diagrams-on').addEventListener('change', () => {
  localStorage.setItem('riffscore.diagrams', $('diagrams-on').checked ? '1' : '0');
  nowChordKey = null;
  if (state.score) drawScore();
});

$('score').addEventListener('click', (e) => {
  const el = e.target.closest('.chord');
  if (!el) { seekToBar(e); return; }
  const start = Number(el.dataset.start);
  const chord = state.score.chords.find((c) => c.start === start);
  const current = chordName(chord, state.score.key.fifths);
  const input = prompt('Chord symbol (e.g. C, Am, F#m7, Bbmaj7, G7, Dsus4, E5, N.C.)', current);
  if (input == null) return;
  if (!parseChord(input)) { toast(`Didn't recognise "${input}".`); return; }
  state.settings.chordEdits = { ...state.settings.chordEdits, [start]: input };
  retranscribe();
});

// ---------- Playback ----------

let playToken = 0; // invalidates playback whose samples are still loading
function stopPlayback() {
  playToken++;
  if (state.stopPlayback) { const s = state.stopPlayback; state.stopPlayback = null; s(); }
}
const PLAY_LABEL = '▶ Play transcription';
const restartPlayback = () => {
  if (!state.stopPlayback || !state.synth) return;
  const from = Math.max(0, Math.floor(state.synth.position()));
  stopPlayback();
  startTranscription(from);
};
for (const id of ['play-melody', 'play-chords']) {
  $(id).checked = localStorage.getItem(`riffscore.${id}`) !== '0';
  $(id).addEventListener('change', () => {
    localStorage.setItem(`riffscore.${id}`, $(id).checked ? '1' : '0');
    restartPlayback(); // carry on from the current beat with the new mix
  });
}
$('play-sound').value = localStorage.getItem('riffscore.sound') || 'samples';
$('play-sound').addEventListener('change', () => {
  localStorage.setItem('riffscore.sound', $('play-sound').value);
  restartPlayback();
});

async function startTranscription(from = 0) {
  const melody = $('play-melody').checked, chords = $('play-chords').checked;
  if (!melody && !chords) { toast('Turn on Melody or Chords to hear something.'); return; }
  if (melody && !chords && !state.score.notes.length) toast('No melody notes in this transcription.');
  $('player').pause();
  const btn = $('play-btn');
  const token = ++playToken;
  btn.disabled = true;
  btn.textContent = 'Loading sounds…';
  const handle = await playScore(state.score, {
    melody,
    chords,
    from,
    sound: $('play-sound').value,
    onFallback: () => toast('Could not load instrument sounds, using the simple synth.'),
    onEnd: () => {
      if (state.stopPlayback === handle.stop) state.stopPlayback = null;
      btn.textContent = PLAY_LABEL;
      stopFollow('synth');
    },
  });
  btn.disabled = false;
  if (token !== playToken || !state.score) { handle.stop(); return; }
  state.stopPlayback = handle.stop;
  state.synth = handle;
  btn.textContent = '■ Stop';
  startFollow('synth');
}

$('play-btn').addEventListener('click', () => {
  if (state.stopPlayback) { stopPlayback(); return; }
  startTranscription(0);
});

// ---------- Following playback on the score ----------

const follower = new ScoreFollower($('score'), {
  topOffset: () => document.querySelector('header.top').offsetHeight + ($('now').hidden ? 0 : $('now').offsetHeight),
});
const follow = { source: null, raf: 0 };
let nowChordKey = null;

const fmtTime = (t) => {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Recording time (s) → score beat, using the beat map from the transcription. */
function timeToBeat(t) {
  const bt = state.score.beatTimes;
  if (!bt || bt.length < 2) return t / (60 / state.score.tempo);
  if (t < bt[0]) return (t - bt[0]) / (bt[1] - bt[0]);
  let lo = 0, hi = bt.length - 1;
  if (t >= bt[hi]) return hi + (t - bt[hi]) / (bt[hi] - bt[hi - 1]);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bt[mid] <= t) lo = mid; else hi = mid; }
  return lo + (t - bt[lo]) / (bt[lo + 1] - bt[lo]);
}

function startFollow(source) {
  follow.source = source;
  nowChordKey = null;
  $('now-source').textContent = source === 'audio' ? 'Recording' : 'Transcription';
  $('now').hidden = false;
  cancelAnimationFrame(follow.raf);
  const frame = () => {
    if (!state.score) return;
    const sc = state.score, spb = 60 / sc.tempo;
    let beat, time, total;
    if (source === 'audio') {
      const p = $('player');
      time = p.currentTime; total = p.duration || 0; beat = timeToBeat(time);
    } else {
      beat = state.synth.position(); time = beat * spb; total = sc.measures * sc.beatsPerBar * spb;
    }
    follower.update(beat);
    updateNow(beat, time, total);
    follow.raf = requestAnimationFrame(frame);
  };
  frame();
}

function stopFollow(source) {
  if (source && follow.source !== source) return;
  follow.source = null;
  cancelAnimationFrame(follow.raf);
  follower.clear();
  $('now').hidden = true;
}

function updateNow(beat, time, total) {
  const sc = state.score, M = sc.beatsPerBar;
  $('now-time').textContent = `${fmtTime(time)} / ${fmtTime(total)}`;
  $('now-progress').style.width = `${total ? Math.min(100, (time / total) * 100) : 0}%`;
  const inScore = beat >= 0 && beat < sc.measures * M;
  $('now-pos').textContent = inScore ? `Bar ${Math.floor(beat / M) + 1} · beat ${Math.floor(beat % M) + 1}` : '';
  const chord = inScore ? sc.chords.find((c) => beat >= c.start && beat < c.start + c.dur && c.root >= 0) : null;
  const key = chord ? `${chord.root}:${chord.quality}` : '';
  if (key === nowChordKey) return;
  nowChordKey = key;
  $('now-chord').textContent = chord ? chordName(chord, sc.key.fifths) : '–';
  const shape = chord && $('diagrams-on').checked ? guitarShape(chord.root, chord.quality) : null;
  $('now-diagram').innerHTML = shape ? `<svg viewBox="-2 -2 38 50" width="58" height="76" class="score-svg">${diagramSvg(shape, 0, 0)}</svg>` : '';
}

$('now-stop').addEventListener('click', () => { stopPlayback(); $('player').pause(); });

const player = $('player');
player.addEventListener('play', () => { stopPlayback(); startFollow('audio'); });
player.addEventListener('pause', () => stopFollow('audio'));
player.addEventListener('ended', () => stopFollow('audio'));

/** Tap a bar: restart the transcription there if it's playing, otherwise play the recording from there. */
function seekToBar(e) {
  if (!state.score) return;
  const beat = follower.beatAt(e);
  if (beat == null) return;
  if (state.stopPlayback) { stopPlayback(); startTranscription(beat); return; }
  const bt = state.score.beatTimes;
  const t = bt && bt[beat] != null ? bt[beat] : beat * (60 / state.score.tempo);
  player.currentTime = Math.max(0, t);
  player.play();
}

// ---------- Export ----------

const slug = (s) => (s || 'riff').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'riff';
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const title = () => $('title').value.trim() || 'Untitled riff';

$('xml-btn').addEventListener('click', () =>
  download(`${slug(title())}.musicxml`, toMusicXML(state.score, title()), 'application/vnd.recordare.musicxml+xml'));
$('midi-btn').addEventListener('click', () => download(`${slug(title())}.mid`, toMidi(state.score, title()), 'audio/midi'));
$('json-btn').addEventListener('click', () => {
  const sc = state.score;
  const out = {
    format: 'riffscore', version: 1, title: title(), ...sc,
    chords: sc.chords.map((c) => ({ ...c, name: chordName(c, sc.key.fifths) })),
  };
  download(`${slug(title())}.json`, JSON.stringify(out, null, 2), 'application/json');
});
$('pdf-btn').addEventListener('click', () => {
  const prev = document.title;
  document.title = title();
  window.print();
  setTimeout(() => (document.title = prev), 1000);
});
$('new-btn').addEventListener('click', () => {
  stopPlayback();
  $('result').hidden = true;
  state.audio = state.features = state.score = null;
  $('rec-time').textContent = '0:00';
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---------- Library ----------

$('save-btn').addEventListener('click', async () => {
  if (!state.blob) return;
  const now = Date.now();
  state.id = state.id || (crypto.randomUUID ? crypto.randomUUID() : String(now));
  try {
    await saveTake({
      id: state.id,
      title: title(),
      created: state.created,
      updated: now,
      audio: state.blob,
      settings: state.settings,
      summary: { tempo: state.score.tempo, key: state.score.key.name, meter: `${state.score.beatsPerBar}/4`, bars: state.score.measures },
    });
    toast('Saved to your library on this device.');
  } catch (err) {
    toast(`Could not save: ${err.message || err}`, 4000);
  }
});

async function refreshLibrary() {
  const list = $('library-list');
  list.innerHTML = '';
  let takes = [];
  try { takes = await listTakes(); } catch { /* storage unavailable */ }
  if (!takes.length) {
    list.innerHTML = '<li class="empty">No saved riffs yet. Record something and press Save.</li>';
    return;
  }
  for (const t of takes) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = t.title;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const s = t.summary || {};
    meta.textContent = `${new Date(t.updated).toLocaleDateString()} · ${s.tempo} BPM · ${s.meter} · ${s.key} · ${s.bars} bars`;
    info.append(name, meta);
    const btns = document.createElement('div');
    btns.className = 'inline';
    const open = Object.assign(document.createElement('button'), { className: 'btn small', textContent: 'Open' });
    const del = Object.assign(document.createElement('button'), { className: 'btn small', textContent: 'Delete' });
    open.onclick = async () => {
      const take = await getTake(t.id);
      showView('record');
      loadBlob(take.audio, { title: take.title, settings: take.settings, id: take.id, created: take.created });
    };
    del.onclick = async () => {
      if (!confirm(`Delete "${t.title}"?`)) return;
      await deleteTake(t.id);
      if (state.id === t.id) state.id = null;
      refreshLibrary();
    };
    btns.append(open, del);
    li.append(info, btns);
    list.append(li);
  }
}

// ---------- PWA ----------

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
