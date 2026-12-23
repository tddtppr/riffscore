// Riff Score UI controller: views, recording, analysis, score controls,
// export, library (auto-saved). Playback lives in transport.js.

import { startRecording, recordOver, decodeToMono, playNote, audioContext, cue, encodeWav } from './audio.js';
import { transcribe, transcribeMelody, alignMelody, DEFAULT_OPTIONS } from './transcribe.js';
import { resample, median } from './dsp.js';
import { extractFeatures } from './analysis.js';
import { renderScore } from './render.js';
import { beatToTime, timeToBeat } from './score.js';
import { toMusicXML } from './musicxml.js';
import { toMidi } from './midi.js';
import { MP3_QUALITIES, MP3_RATE, mp3Size, audioChannels, encodeMp3 } from './mp3.js';
import { INSTRUMENTS, ALL_KEYS, chordName, parseChord, spell, keyFromName } from './theory.js';
import { saveTake, listTakes, getTake, deleteTake, deleteLibrary } from './storage.js';
import { exportLibrary, importLibrary } from './backup.js';
import { initFeedback, openFeedback } from './feedback.js';
import { ScoreFollower } from './follow.js';
import { Transport } from './transport.js';
import { pickChord } from './chordpicker.js';
import { NoteEditor, LENGTHS, noteIcon } from './editor.js';
import { Tuner } from './tuner.js';
import { TUNINGS, FRETTED, CHORDAL, pitchRange, stringLetter } from './tunings.js';
import { a4, setA4, tuning, setTuning, theme, setTheme, applyTheme, diagramFor, setDiagramFor, DIAGRAM_FOR, resetPrefs, A4_MIN, A4_MAX } from './prefs.js';
import { setDiagramTuning } from './guitar.js';
import { setPlaybackA4 } from './sampler.js';
import { ping, fetchStats, weekLine } from './stats.js';
import { noteError } from './diagnostics.js';
import {
  STYLES, PROGRESSIONS, PROGRESSION_BY_ID, COMPOSE_FEELS, jamScore, soloScales, progressionInKey, defaultBars,
  specProgression, specBeats, isCompose, keyChords, canSpice, METERS,
} from './progressions.js';
import { renderBacking, finish as finishMix, FEEL_LABELS, FEELS, VOICE_LABELS } from './backing.js';
import { SPICE_LABELS } from './spice.js';
import { packScore, unpackScore, shareUrl, readShare, shareId } from './share.js';
import { deleteBars, insertBars, keepBars, setChordAt, moveChord, withTempo, deleteSpecBars, insertSpecBars, repeatSpec } from './bars.js';
import { cutSettings, spliceChannels } from './splice.js';
import { SLICE_FROM, defaultSection, clampSection, fmtTime, parseTime, peaks, sectionChannels } from './slice.js';
import { t, tn, N_, num, currentLang, LANGS, LANG_KEY, pickLang, tIn, loadLanguage, translatePage, squash } from './i18n.js';
import { chordLabel, chordText, chordsText, keyLabel, noteLabel, NOTE_STYLES, NOTES_KEY, setNoteStyle, noteStyle, defaultNoteStyle } from './names.js';

const $ = (id) => document.getElementById(id);

// ---------- Language (before anything is shown) ----------

const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
{
  const lang = await loadLanguage(pickLang(navigator.languages || [navigator.language], stored(LANG_KEY)));
  setNoteStyle(stored(NOTES_KEY) || defaultNoteStyle(lang));
  document.documentElement.lang = lang;
  document.title = t(squash(document.title));
  translatePage();
  document.documentElement.classList.remove('i18n-wait');
}

const state = {
  id: null,
  created: 0,
  blob: null,
  features: null,
  audio: null, // {samples, sampleRate}
  settings: { ...DEFAULT_OPTIONS, chordEdits: {} },
  score: null,
  recorder: null,
  view: 'record',
  melodyBlob: null, // a melody recorded over a backing track or (experimental) a recording; settings.overdub describes it
  melodyF: null, // its analysis features, kept for re-aligning
};

// ---------- Setup ----------

for (const sel of [$('instrument'), $('instrument-adj')]) {
  for (const [id, inst] of Object.entries(INSTRUMENTS)) sel.add(new Option(t(inst.label), id));
}
$('instrument').value = localStorage.getItem('riffscore.instrument') || 'piano';
$('metro-on').checked = localStorage.getItem('riffscore.metro') === '1';
$('metro-bpm').value = localStorage.getItem('riffscore.bpm') || 100;
$('metro-opts').hidden = $('metro-extra').hidden = !$('metro-on').checked;
$('metro-meter').value = localStorage.getItem('riffscore.meter') || '4';
$('metro-mode').value = localStorage.getItem('riffscore.metroMode') || 'both';
$('countdown').value = localStorage.getItem('riffscore.countdown') ?? '3';
$('countdown-field').hidden = $('metro-on').checked; // the metronome has its own count-in
$('key-sel').add(new Option(t('Auto'), 'auto'));
for (const k of ALL_KEYS) $('key-sel').add(new Option(keyLabel(k), k.name));
$('diagrams-on').checked = localStorage.getItem('riffscore.diagrams') !== '0';
$('tabs-on').checked = localStorage.getItem('riffscore.tabs') === '1';
$('play-sound').value = localStorage.getItem('riffscore.sound') || 'samples';
for (const id of ['play-melody', 'play-chords', 'play-bass']) $(id).checked = localStorage.getItem(`riffscore.${id}`) !== '0';

const follower = new ScoreFollower($('score'), {
  topOffset: () => document.querySelector('header.top').offsetHeight,
});
const transport = new Transport({
  follower,
  getMix: () => {
    setPlaybackA4(takeA4());
    return { melody: $('play-melody').checked, chords: $('play-chords').checked, bass: $('play-bass').checked, sound: $('play-sound').value };
  },
  showDiagrams: () => $('diagrams-on').checked,
  toast,
  onMakeRepeat: (a, z) => addRepeat(a, z),
});

// Keep the page's bottom padding in step with the playback bar's height.
new ResizeObserver(() => {
  document.body.style.paddingBottom = $('transport').hidden ? '' : `calc(${$('transport').offsetHeight + 16}px + var(--tabbar-h))`;
}).observe($('transport'));

const editor = new NoteEditor({
  container: $('score'),
  follower,
  getScore: () => state.score,
  getEdits: () => (state.settings.shared ? state.score.notes : state.settings.jam ? state.settings.overdub?.notes || null : state.settings.notes || null),
  getGrid: () => (state.settings.jam ? state.settings.overdub?.grid || 2 : state.settings.grid),
  onPreview: (notes) => { state.score = { ...state.score, notes }; drawScore(); },
  onCommit: (notes) => {
    if (state.settings.shared) { if (notes) updateComposition({ ...state.score, notes }); return; }
    if (state.settings.jam) { if (state.settings.overdub) { state.settings.overdub.notes = notes; applyMelody(); } return; }
    state.settings.notes = notes; retranscribe();
  },
  onSound: (midi) => playNote(midi, { instrument: (state.settings.jam && state.settings.overdub?.instrument) || state.settings.instrument, sound: $('play-sound').value }),
  onChange: updatePalette,
});

// The tuner listens only while its panel is open.
const tuner = new Tuner({ el: $('tuner'), getInstrument: () => $('instrument').value });
const closeTuner = () => { $('tuner').open = false; tuner.stop(); };
// Start audio on the tap itself: browsers (iOS especially) only allow it during a user gesture.
$('tuner').querySelector('summary').addEventListener('click', () => { if (!$('tuner').open) audioContext(); });
$('tuner').addEventListener('toggle', () => ($('tuner').open ? tuner.start() : tuner.stop()));
document.addEventListener('visibilitychange', () => { if (document.hidden) closeTuner(); });

/** A tuning's name with its strings in the order they sit: "Drop D · D A D G B E". */
const tuningLabel = (tun) => `${t(tun.label)} · ${tun.strings.map((m) => noteLabel(stringLetter(m))).join(' ')}`;
/** Fill a select with an instrument's tunings; returns false if it has none. */
function fillTunings(sel, instrument) {
  const list = TUNINGS[instrument] || [];
  sel.replaceChildren(...list.map((tun) => new Option(tuningLabel(tun), tun.id)));
  if (list.length) sel.value = tuning(instrument).id;
  return list.length > 0;
}
/** The tuning picker in the tuner panel, for the instrument chosen on the Record page. */
function renderTunerTuning() {
  $('tu-tuning-row').hidden = !fillTunings($('tu-tuning'), $('instrument').value);
  tuner.renderStrings();
}
$('tu-tuning').addEventListener('change', () => {
  setTuning($('instrument').value, $('tu-tuning').value);
  renderTunerTuning();
  drawScore();
});
renderTunerTuning();

// ---------- Views ----------

document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

function showView(v) {
  state.view = v;
  document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('view-record').hidden = v !== 'record';
  $('view-score').hidden = v !== 'score';
  $('view-library').hidden = v !== 'library';
  $('tab-score').hidden = !state.score;
  const showTransport = v === 'score' && !!state.score;
  $('transport').hidden = !showTransport;
  document.body.classList.toggle('has-transport', showTransport);
  if (v !== 'score') { transport.pause(); setEditing(false); }
  if (v !== 'record') closeTuner();
  if (v === 'score' && state.score) drawScore(); // width may have changed while hidden
  if (v === 'library') refreshLibrary();
  window.scrollTo({ top: 0 });
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function busy(on, text = t('Analyzing…')) {
  $('busy').hidden = !on;
  $('busy-text').textContent = text;
  $('rec-btn').disabled = on;
}

// The ⋯ menu in the header: Help, feedback, About, Privacy, statistics, Language.
function setAppMenu(open) {
  $('app-menu').hidden = !open;
  $('app-menu-btn').setAttribute('aria-expanded', open);
}
$('app-menu-btn').addEventListener('click', (e) => { e.stopPropagation(); setAppMenu($('app-menu').hidden); });
$('app-menu').addEventListener('click', () => setAppMenu(false));
document.addEventListener('click', (e) => { if (!e.target.closest('.app-menu')) setAppMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setAppMenu(false); });

$('help-btn').addEventListener('click', () => {
  $('help-dlg').querySelectorAll('details').forEach((d) => (d.open = false));
  $('help-dlg').showModal();
  $('help-dlg').scrollTop = 0;
});
// A tap outside the help box closes it.
$('help-dlg').addEventListener('click', (e) => {
  if (e.target !== $('help-dlg')) return;
  const r = $('help-dlg').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('help-dlg').close();
});
// One topic open at a time (browsers without <details name> support too).
$('help-dlg').addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open) return;
  $('help-dlg').querySelectorAll('details').forEach((o) => { if (o !== d) o.open = false; });
  $('help-dlg').scrollTop = d.offsetTop - $('help-dlg').querySelector('.help-head').offsetHeight;
}, true);

// Language and note names: saved on this device; the page reloads in the new language.
$('lang-btn').addEventListener('click', () => {
  $('lang-sel').innerHTML = LANGS.map((l) => `<option value="${l.code}" lang="${l.code}">${l.name}</option>`).join('');
  $('lang-sel').value = currentLang();
  $('notes-sel').innerHTML = Object.entries(NOTE_STYLES).map(([id, label]) => `<option value="${id}">${t(label)}</option>`).join('');
  $('notes-sel').value = noteStyle();
  // A new language brings its usual note names, unless you chose your own.
  // Apply speaks the language you picked; Cancel stays in the one you have.
  const showApply = async () => {
    const code = $('lang-sel').value, text = await tIn(code, 'Apply');
    if ($('lang-sel').value !== code) return; // picked another meanwhile
    $('lang-ok').textContent = text;
    $('lang-ok').lang = code;
  };
  $('lang-sel').onchange = () => {
    if (!stored(NOTES_KEY)) $('notes-sel').value = defaultNoteStyle($('lang-sel').value);
    showApply();
  };
  showApply();
  $('lang-dlg').showModal();
});
$('lang-dlg').addEventListener('close', async () => {
  if ($('lang-dlg').returnValue !== 'ok') return;
  const code = $('lang-sel').value, notes = $('notes-sel').value;
  if (code === currentLang() && notes === noteStyle()) return;
  localStorage.setItem(LANG_KEY, code);
  if (notes === defaultNoteStyle(code)) localStorage.removeItem(NOTES_KEY); else localStorage.setItem(NOTES_KEY, notes);
  await flushSave();
  if (state.id && state.score) sessionStorage.setItem(REOPEN_KEY, state.id);
  location.reload();
});
const REOPEN_KEY = 'riffscore.reopen';

// ---------- Settings ----------
// Choices apply as they're made and are kept on this device (prefs.js).

for (const [id, inst] of Object.entries(INSTRUMENTS)) $('set-inst').add(new Option(t(inst.label), id));
for (const id of DIAGRAM_FOR.slice(1)) $('set-diagrams').add(new Option(t(INSTRUMENTS[id].label), id));
function fillSettings() {
  $('set-inst').value = $('instrument').value;
  $('set-tuning-field').hidden = !fillTunings($('set-tuning'), $('set-inst').value);
  $('set-a4').value = a4();
  $('set-theme').value = theme();
  $('set-diagrams').value = diagramFor();
  $('set-sound').value = $('play-sound').value;
}
$('settings-btn').addEventListener('click', () => {
  fillSettings();
  $('settings-dlg').showModal();
});
$('set-inst').addEventListener('change', () => {
  $('instrument').value = $('set-inst').value;
  $('instrument').dispatchEvent(new Event('change'));
  fillSettings();
});
$('set-tuning').addEventListener('change', () => {
  setTuning($('set-inst').value, $('set-tuning').value);
  renderTunerTuning();
  drawScore();
});
$('set-a4').addEventListener('change', () => {
  const v = Number($('set-a4').value);
  if (!(v >= A4_MIN && v <= A4_MAX)) {
    toast(t('Choose a reference pitch between {min} and {max} Hz.', { min: A4_MIN, max: A4_MAX }), 3500);
    $('set-a4').value = a4();
    return;
  }
  setA4(v);
  $('set-a4').value = a4();
  tuner.renderStrings();
});
$('set-theme').addEventListener('change', () => setTheme($('set-theme').value));
$('set-diagrams').addEventListener('change', () => {
  setDiagramFor($('set-diagrams').value);
  drawScore();
});
$('set-sound').addEventListener('change', () => {
  $('play-sound').value = $('set-sound').value;
  $('play-sound').dispatchEvent(new Event('change'));
});
$('set-lang').addEventListener('click', () => {
  $('settings-dlg').close();
  $('lang-btn').click();
});
$('set-reset').addEventListener('click', () => {
  if (!confirm(t('Put the settings back to how they started? Your riffs are kept.'))) return;
  resetPrefs();
  $('instrument').value = 'piano';
  $('instrument').dispatchEvent(new Event('change'));
  $('play-sound').value = 'samples';
  $('play-sound').dispatchEvent(new Event('change'));
  fillSettings();
  drawScore();
});
applyTheme();

$('about-link').addEventListener('click', () => {
  $('about').open = true;
  $('about').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---------- Usage statistics (anonymous, public) ----------

ping('open');
fetchStats().then((s) => {
  if (!s) return;
  const a = $('stats-line');
  a.textContent = weekLine(s);
  a.hidden = false;
});

// ---------- Feedback ----------

initFeedback({
  toast,
  // App context for bug reports: what's on screen and the score's shape, nothing personal.
  getContext: () => {
    const sc = state.score;
    return {
      view: state.view,
      score: sc ? {
        instrument: sc.instrument, tempo: sc.tempo, meter: `${sc.beatsPerBar}/4`, key: sc.key.name, bars: sc.measures,
        notes: sc.notes.length, chords: sc.chords.filter((c) => c.root >= 0).length, melodyEdited: !!sc.melodyEdited,
        trimmedStart: sc.startTrimmed, trimmedEnd: sc.trimmed, repeats: (sc.repeats || []).length,
      } : null,
    };
  },
  getTake: () => (state.blob && state.score ? { blob: state.blob, settings: state.settings } : null),
});
$('feedback-link').addEventListener('click', () => openFeedback());
$('help-feedback').addEventListener('click', () => { $('help-dlg').close(); openFeedback(); });

// ---------- Recording ----------

$('countdown').addEventListener('change', () => localStorage.setItem('riffscore.countdown', $('countdown').value));
$('metro-on').addEventListener('change', () => {
  $('metro-opts').hidden = $('metro-extra').hidden = !$('metro-on').checked;
  $('countdown-field').hidden = $('metro-on').checked;
  localStorage.setItem('riffscore.metro', $('metro-on').checked ? '1' : '0');
});
$('metro-meter').addEventListener('change', () => localStorage.setItem('riffscore.meter', $('metro-meter').value));
$('metro-mode').addEventListener('change', () => localStorage.setItem('riffscore.metroMode', $('metro-mode').value));
$('metro-bpm').addEventListener('change', () => {
  const v = Number($('metro-bpm').value);
  if (v >= 40 && v <= 240) localStorage.setItem('riffscore.bpm', Math.round(v));
});

// Metronome beat bar: one bar, "1 + 2 + 3 + 4 +", with a line sweeping across
// in time with the clicks; the beat you're on lights up (beat 1 in red), and
// the "+" lights for the off-beat. A label shows the count-in, then the bar.
// `metroRun` changes whenever a recording starts or ends, so beats still
// queued from an old one are ignored.
let metroRun = 0;
let beatBar = null; // {run, M, period, countBeats, n, at, raf} while it runs

/** Set up the beat bar for a recording with `M` beats a bar (hidden if run is null). */
function startBeatBar(run, M, bpm, countBeats) {
  stopBeatBar();
  const track = $('beat-track');
  track.innerHTML = Array.from({ length: M }, (_, i) => `<span class="bt-beat">${i + 1}</span><span class="bt-and">+</span>`).join('') + '<i class="bt-line"></i>';
  track.style.gridTemplateColumns = `repeat(${2 * M}, 1fr)`;
  $('beat-bar-label').textContent = t('Count-in…');
  $('beat-bar').hidden = false;
  beatBar = { run, M, period: 60000 / bpm, countBeats, n: -1, at: 0, raf: 0 };
}
/** A metronome beat (n counts from 0, count-in included), as it sounds. */
function beatBarBeat(run, n) {
  const b = beatBar;
  if (!b || b.run !== run) return;
  b.n = n; b.at = performance.now();
  const label = n < b.countBeats ? t('Count-in…') : t('Bar {bar}', { bar: Math.floor((n - b.countBeats) / b.M) + 1 });
  if ($('beat-bar-label').textContent !== label) $('beat-bar-label').textContent = label;
  if (!b.raf) b.raf = requestAnimationFrame(drawBeatBar);
}
function drawBeatBar() {
  const b = beatBar;
  if (!b) return;
  // Where we are in the bar, in beats: the last beat heard plus the time since.
  const into = Math.min(0.999, (performance.now() - b.at) / b.period);
  const beat = b.n % b.M, pos = beat + into;
  const track = $('beat-track');
  track.querySelector('.bt-line').style.left = `${(100 * pos) / b.M}%`;
  const cells = track.children; // beat, and, beat, and…, line
  for (let i = 0; i < 2 * b.M; i++) {
    const on = i === 2 * beat + (into >= 0.5 ? 1 : 0);
    if (cells[i].classList.contains('on') !== on) cells[i].classList.toggle('on', on);
  }
  b.raf = requestAnimationFrame(drawBeatBar);
}
function stopBeatBar() {
  if (beatBar) cancelAnimationFrame(beatBar.raf);
  beatBar = null;
  $('beat-bar').hidden = true;
}

// Detect: listen to a few bars played at the intended tempo, then set the
// metronome's BPM and beats per bar from the same analysis a recording gets.
const DETECT_MAX = 12; // seconds; tap Done to stop sooner
let detecting = null; // {rec, t0, timer} while listening
$('tempo-detect').addEventListener('click', async () => {
  if (detecting) { finishDetect(); return; }
  if (state.recorder) return;
  const btn = $('tempo-detect');
  transport.pause();
  closeTuner();
  btn.disabled = true;
  $('rec-btn').disabled = true;
  try {
    const rec = await startRecording({ onLevel });
    detecting = { rec, t0: performance.now(), timer: setTimeout(finishDetect, DETECT_MAX * 1000) };
    btn.disabled = false;
    btn.classList.add('listening');
    btn.textContent = t('Done');
    $('rec-time').textContent = t('Play a few bars at your tempo…');
  } catch (err) {
    resetRecorderUI();
    noteError('detect', err);
    toast(err && err.name === 'NotAllowedError' ? t('Microphone permission was denied.') : t('Could not start recording: {error}', { error: err.message || err }), 4000);
  }
});
async function finishDetect() {
  const d = detecting;
  if (!d) return;
  detecting = null;
  clearTimeout(d.timer);
  const btn = $('tempo-detect');
  btn.classList.remove('listening');
  btn.textContent = t('Detect');
  const secs = (performance.now() - d.t0) / 1000;
  const blob = await d.rec.stop();
  resetRecorderUI();
  if (secs < 3) { toast(t('Play a little longer: a few bars at least.'), 3500); return; }
  btn.disabled = true;
  $('rec-btn').disabled = true;
  $('rec-time').textContent = t('Finding the tempo…');
  try {
    const audio = await decodeToMono(blob);
    let peak = 0;
    for (let i = 0; i < audio.samples.length; i++) peak = Math.max(peak, Math.abs(audio.samples[i]));
    if (peak < 0.02) { toast(t('Didn’t hear anything. Press Detect, then play a few bars.'), 4000); return; }
    const F = await runExtraction(audio.samples, audio.sampleRate, rangeFor($('instrument').value, a4()));
    const sc = transcribe(F, { ...DEFAULT_OPTIONS, instrument: $('instrument').value });
    const bpm = Math.round(sc.tempo);
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240) throw new Error(`tempo ${sc.tempo}`);
    $('metro-bpm').value = bpm;
    localStorage.setItem('riffscore.bpm', bpm);
    const meter = [2, 3, 4].includes(sc.beatsPerBar) ? sc.beatsPerBar : Number($('metro-meter').value);
    $('metro-meter').value = String(meter);
    localStorage.setItem('riffscore.meter', String(meter));
    toast(t('About {bpm} BPM in {meter}/4. If it feels off, change the number.', { bpm, meter }), 5000);
  } catch (err) {
    noteError('detect', err);
    toast(t('Couldn’t find a steady tempo. Try again, playing clearly on the beat.'), 4000);
  } finally {
    btn.disabled = false;
    $('rec-btn').disabled = false;
    $('rec-time').textContent = '0:00';
  }
}
$('instrument').addEventListener('change', () => {
  localStorage.setItem('riffscore.instrument', $('instrument').value);
  renderTunerTuning();
});

const levels = [];
let recStart = 0;
function onLevel(v) {
  const c = $('meter'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = v > 0.97 ? '#d6452f' : '#3a9d5d';
  g.fillRect(0, 0, Math.min(1, v * 1.2) * c.width, c.height);
  if (!recStart) return;
  const now = performance.now();
  levels.push({ t: now, v });
  while (levels.length && levels[0].t < now - 2000) levels.shift();
  let warn = '';
  if (now - recStart > 2000) {
    const max = Math.max(...levels.map((l) => l.v));
    const clips = levels.filter((l) => l.t > now - 1000 && l.v >= 0.98).length;
    if (clips >= 3) warn = t('Too loud: it’s distorting. Move back a little or play softer.');
    else if (max < 0.03) warn = t('Very quiet: move closer to the mic or play louder.');
  }
  $('rec-warn').hidden = !warn;
  $('rec-warn').textContent = warn;
}

let timerId = 0;
let countdown = null; // {timer} while counting down before recording
function resetRecorderUI() {
  const btn = $('rec-btn');
  clearInterval(timerId);
  if (countdown) { clearInterval(countdown.timer); countdown = null; }
  btn.setAttribute('aria-label', t('Start recording'));
  $('rec-time').textContent = '0:00';
  recStart = 0;
  levels.length = 0;
  btn.disabled = false;
  btn.classList.remove('counting', 'recording');
  btn.textContent = t('Record');
  $('tempo-detect').disabled = false;
  metroRun++;
  stopBeatBar();
  $('rec-warn').hidden = true;
  onLevel(0);
}

$('rec-btn').addEventListener('click', async () => {
  const btn = $('rec-btn');
  if (state.recorder && countdown) { // tapped during the countdown: cancel
    const rec = state.recorder;
    state.recorder = null;
    resetRecorderUI();
    rec.stop();
    return;
  }
  if (detecting) return;
  if (state.recorder) {
    const rec = state.recorder;
    state.recorder = null;
    resetRecorderUI();
    const blob = await rec.stop();
    loadBlob(blob, { metronome: rec.metronome, skip: rec.skip || 0 });
    return;
  }
  transport.pause();
  closeTuner();
  const useMetro = $('metro-on').checked;
  const bpm = Math.max(40, Math.min(240, Number($('metro-bpm').value) || 100));
  const mode = $('metro-mode').value;
  const metronome = useMetro ? { bpm, beatsPerBar: Number($('metro-meter').value), countIn: true, sound: mode !== 'flash' } : null;
  const flash = useMetro && mode !== 'sound';
  if (useMetro) localStorage.setItem('riffscore.bpm', bpm);
  const seconds = metronome ? 0 : Number($('countdown').value) || 0;
  let rec = null, startedAt = 0, skip = 0;
  // Recording for real: the timer runs from here, and this is where bar 1 is looked for.
  const goLive = () => {
    if (countdown) { clearInterval(countdown.timer); countdown = null; }
    btn.classList.remove('counting');
    btn.classList.add('recording');
    btn.textContent = seconds ? t('Play!') : t('Stop');
    if (seconds) setTimeout(() => { if (btn.classList.contains('recording')) btn.textContent = t('Stop'); }, 700);
    btn.setAttribute('aria-label', t('Stop recording'));
    btn.disabled = false;
    recStart = performance.now();
    // The mic has been running through the countdown; ignore that part (a little
    // slack in case the first note comes in just before "Play!").
    skip = seconds ? Math.max(0, (recStart - startedAt) / 1000 - 0.3) : 0;
    if (rec) rec.skip = skip;
    timerId = setInterval(() => {
      const s = Math.floor((performance.now() - recStart) / 1000);
      $('rec-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 250);
  };
  const showCount = (n) => {
    btn.classList.add('counting');
    btn.textContent = String(n);
    $('rec-time').textContent = t('Get ready…');
  };
  try {
    btn.disabled = true;
    $('tempo-detect').disabled = true;
    if (metronome) { btn.classList.add('counting'); btn.textContent = '…'; }
    const run = ++metroRun;
    if (flash) startBeatBar(run, metronome.beatsPerBar, bpm, metronome.beatsPerBar);
    rec = await startRecording({
      metronome,
      onBeat: flash ? (n) => beatBarBeat(run, n) : null,
      onLevel,
      onCount: (n) => { showCount(n); btn.setAttribute('aria-label', t('Count-in {n}', { n })); },
      onStart: () => {
        startedAt = performance.now();
        if (!seconds) { goLive(); return; }
        // Countdown: the mic is already recording, so the first note can't be clipped.
        let left = seconds;
        btn.disabled = false;
        btn.setAttribute('aria-label', t('Cancel countdown'));
        showCount(left); cue(left === 1);
        countdown = {
          timer: setInterval(() => {
            left -= 1;
            if (left <= 0) { goLive(); return; }
            showCount(left); cue(left === 1);
          }, 1000),
        };
      },
    });
    rec.metronome = metronome;
    rec.skip = skip;
    state.recorder = rec;
  } catch (err) {
    resetRecorderUI();
    noteError('record', err);
    toast(err && err.name === 'NotAllowedError' ? t('Microphone permission was denied.') : t('Could not start recording: {error}', { error: err.message || err }), 4000);
  }
});

$('file-in').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const title = f.name.replace(/\.[^.]+$/, '');
  busy(true, t('Opening the file…'));
  let buf;
  try {
    buf = await audioContext().decodeAudioData(await f.arrayBuffer());
  } catch {
    busy(false);
    toast(/\.(ogg|oga|opus)$/i.test(f.name)
      ? t('Could not decode that file. This browser may not play Ogg files: try WAV, MP3 or M4A.')
      : t('Could not decode that audio file.'), 5000);
    return;
  }
  busy(false);
  if (buf.duration <= SLICE_FROM) { loadBlob(f, { title }); return; }
  const sec = await chooseSection(buf, f.name);
  if (!sec) return;
  if (sec.start <= 0.05 && sec.end >= buf.duration - 0.05) { loadBlob(f, { title }); return; }
  const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c));
  const blob = encodeWav(sectionChannels(chans, buf.sampleRate, sec.start, sec.end), buf.sampleRate);
  loadBlob(blob, { title: `${title} (${fmtTime(sec.start)}–${fmtTime(sec.end)})` });
});

/**
 * The "Choose a section" dialog for a long file: a waveform with a start and
 * an end to drag, times to type, and a preview. Resolves to {start, end} in
 * seconds, or null if cancelled.
 */
function chooseSection(buf, name) {
  const dlg = $('slice-dlg'), cv = $('slice-canvas'), dur = buf.duration;
  const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c));
  let sel = defaultSection(dur), wave = null, play = null, drag = null;
  $('slice-file').textContent = t('{file} · {length}. Pick the part to transcribe.', { file: name, length: fmtTime(dur) });

  const draw = () => {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); wave = null; }
    const cols = Math.floor(w / 2);
    if (!wave) { const p = peaks(chans, cols); const top = Math.max(...p) || 1; wave = p.map((v) => v / top); }
    const g = cv.getContext('2d'), css = getComputedStyle(document.body);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const x0 = (sel.start / dur) * w, x1 = (sel.end / dur) * w;
    g.fillStyle = css.getPropertyValue('--accent-soft');
    g.fillRect(x0, 0, x1 - x0, h);
    for (let c = 0; c < cols; c++) {
      const x = c * 2, a = Math.max(1, wave[c] * (h / 2 - 6));
      g.fillStyle = x >= x0 && x <= x1 ? css.getPropertyValue('--accent') : '#c9c4ba';
      g.fillRect(x, h / 2 - a, 1.4, a * 2);
    }
    g.fillStyle = css.getPropertyValue('--ink');
    for (const x of [x0, x1]) {
      g.fillRect(Math.min(w - 2, Math.max(0, x - 1)), 0, 2, h);
      g.fillRect(Math.min(w - 10, Math.max(0, x - 5)), h / 2 - 12, 10, 24);
    }
    if (play) {
      const t = sel.start + (audioContext().currentTime - play.at);
      if (t < sel.end) {
        g.fillStyle = css.getPropertyValue('--focus');
        g.fillRect((t / dur) * w - 1, 0, 2, h);
      }
    }
  };
  const show = () => {
    $('slice-start').value = fmtTime(sel.start);
    $('slice-end').value = fmtTime(sel.end);
    $('slice-len').textContent = fmtTime(sel.end - sel.start);
    draw();
  };
  const stop = () => {
    if (!play) return;
    try { play.src.stop(); } catch { /* already ended */ }
    cancelAnimationFrame(play.raf);
    play = null;
    $('slice-play').textContent = t('▶ Play section');
    draw();
  };
  const set = (start, end, moved) => { stop(); sel = clampSection(start, end, dur, moved); show(); };
  const move = (which, t) => (which === 'start' ? set(t, sel.end, 'start') : set(sel.start, t, 'end'));

  $('slice-play').onclick = async () => {
    if (play) { stop(); return; }
    transport.halt();
    const ac = audioContext();
    if (ac.state !== 'running') await ac.resume();
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.start(0, sel.start, sel.end - sel.start);
    play = { src, at: ac.currentTime, raf: 0 };
    src.onended = () => { if (play && play.src === src) stop(); };
    $('slice-play').textContent = t('■ Stop');
    const tick = () => { if (!play) return; draw(); play.raf = requestAnimationFrame(tick); };
    tick();
  };
  $('slice-all').onclick = () => set(0, dur);
  for (const b of dlg.querySelectorAll('[data-slice]')) {
    b.onclick = () => move(b.dataset.slice, sel[b.dataset.slice] + Number(b.dataset.by));
  }
  for (const which of ['start', 'end']) {
    const inp = $(`slice-${which}`);
    inp.onchange = () => { const t = parseTime(inp.value); if (Number.isNaN(t)) show(); else move(which, t); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.dispatchEvent(new Event('change')); } };
  }
  const timeAt = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur; };
  cv.onpointerdown = (e) => {
    const t = timeAt(e);
    drag = Math.abs(t - sel.start) <= Math.abs(t - sel.end) && !(t > sel.end) ? 'start' : 'end';
    cv.setPointerCapture(e.pointerId);
    move(drag, t);
  };
  cv.onpointermove = (e) => { if (drag) move(drag, timeAt(e)); };
  cv.onpointerup = cv.onpointercancel = () => { drag = null; };
  cv.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const which = e.shiftKey ? 'start' : 'end';
    move(which, sel[which] + (e.key === 'ArrowLeft' ? -1 : 1));
  };
  const onResize = () => draw();

  return new Promise((resolve) => {
    const done = (v) => {
      stop();
      window.removeEventListener('resize', onResize);
      dlg.onclose = null;
      if (dlg.open) dlg.close();
      resolve(v);
    };
    $('slice-ok').onclick = () => done({ ...sel });
    $('slice-cancel').onclick = () => done(null);
    dlg.onclose = () => done(null);
    window.addEventListener('resize', onResize);
    dlg.showModal();
    show();
  });
}

// ---------- Play along: backing tracks ----------

const JAM_KEY = 'riffscore.jam'; // last choices, so the dialog opens where you left it
const jamLast = () => { try { return JSON.parse(localStorage.getItem(JAM_KEY)) || {}; } catch { return {}; } };

function setJamMode(on) {
  $('view-score').classList.toggle('jam', on);
  if (!on) { // a melody recorded over a track belongs to that track only
    $('view-score').classList.remove('has-melody');
    $('melody-card').hidden = true;
    transport.setCompanion(null);
    transport.setLevels({ main: 1, companion: 1 });
  }
  const [rec, syn] = document.querySelectorAll('#tp-source button');
  rec.textContent = on ? t('Backing track') : t('Recording');
  syn.textContent = on ? t('Chords only') : t('Transcription');
}

function jamTitle(spec) {
  const key = keyLabel(jamScore(spec).key);
  if (isCompose(spec)) return t('New song in {key}', { key });
  const p = PROGRESSION_BY_ID[spec.progression];
  const spice = canSpice(spec) && spec.spice ? ` (${t(SPICE_LABELS[spec.spice]).toLocaleLowerCase(currentLang())})` : '';
  return t('{progression} in {key}', { progression: t(p.name) + spice, key });
}

/** Fill a "Chords played by" menu. */
function voiceOptions(sel, value) {
  sel.innerHTML = Object.entries(VOICE_LABELS).map(([id, label]) => `<option value="${id}">${t(label)}</option>`).join('');
  sel.value = Object.hasOwn(VOICE_LABELS, value) ? value : 'auto';
}

const COMPOSE_KEY = 'riffscore.compose';
const composeLast = () => { try { return JSON.parse(localStorage.getItem(COMPOSE_KEY)) || {}; } catch { return {}; } };

/** The blank-page dialog. Resolves to a spec without a progression, or null if cancelled. */
function askCompose(start = {}, { heading = t('Start from scratch'), action = '' } = {}) {
  const dlg = $('compose-dlg');
  $('compose-title').textContent = heading;
  const last = { ...composeLast(), ...start };
  const tonicSel = $('cmp-tonic'), modeSel = $('cmp-mode'), beatsSel = $('cmp-beats'), feelSel = $('cmp-feel');
  tonicSel.innerHTML = Array.from({ length: 12 }, (_, pc) => `<option value="${pc}"></option>`).join('');
  const names = () => {
    // Spell each key the usual way for the chosen mode.
    [...tonicSel.options].forEach((o) => {
      o.textContent = noteLabel(jamScore({ tonic: Number(o.value), mode: modeSel.value, tempo: 100, bars: 1 }).key.name.replace(/ (major|minor)$/, ''));
    });
  };
  const feels = (want) => {
    const list = COMPOSE_FEELS[beatsSel.value] || COMPOSE_FEELS[4];
    feelSel.innerHTML = list.map((f) => `<option value="${f}">${FEEL_LABELS[f] ? t(FEEL_LABELS[f]) : f}</option>`).join('');
    feelSel.value = list.includes(want) ? want : list[0];
  };
  modeSel.onchange = names;
  beatsSel.onchange = () => feels(feelSel.value);
  modeSel.value = last.mode === 'minor' ? 'minor' : 'major';
  beatsSel.value = String([3, 5].includes(last.beats) ? last.beats : 4);
  voiceOptions($('cmp-voice'), last.voice);
  $('cmp-bassstyle').value = last.bassStyle === 'steady' ? 'steady' : 'varied';
  names();
  tonicSel.value = String(last.tonic ?? 0);
  feels(last.feel || 'pop');
  $('cmp-tempo').value = last.tempo || 100;
  $('cmp-bars').value = last.bars || 8;
  for (const k of ['drums', 'bass', 'chords']) $(`cmp-${k}`).checked = last[k] !== false;
  $('cmp-countin').checked = last.countIn !== false;
  $('cmp-make').textContent = action || (start.feel ? t('Apply') : t('Start'));

  return new Promise((resolve) => {
    const done = (spec) => { dlg.close(); $('compose-form').onsubmit = null; $('cmp-cancel').onclick = null; resolve(spec); };
    $('cmp-cancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    $('compose-form').onsubmit = (e) => {
      e.preventDefault();
      const spec = {
        progression: null,
        mode: modeSel.value,
        beats: Number(beatsSel.value),
        feel: feelSel.value,
        voice: $('cmp-voice').value,
        bassStyle: $('cmp-bassstyle').value,
        tonic: Number(tonicSel.value),
        tempo: Math.max(40, Math.min(240, Math.round(Number($('cmp-tempo').value)) || 100)),
        bars: Math.max(1, Math.min(128, Math.round(Number($('cmp-bars').value)) || 8)),
        drums: $('cmp-drums').checked,
        bass: $('cmp-bass').checked,
        chords: $('cmp-chords').checked,
        countIn: $('cmp-countin').checked,
        seed: start.seed ?? Math.floor(Math.random() * 1e9),
        edits: {},
      };
      if (!spec.drums && !spec.bass && !spec.chords) { toast(t('Pick at least one of drums, bass or chords.')); return; }
      localStorage.setItem(COMPOSE_KEY, JSON.stringify({ ...spec, edits: undefined, seed: undefined }));
      done(spec);
    };
    dlg.showModal();
  });
}

/** Move per-beat chord edits to a new meter, keeping each chord in its bar. */
function remapEdits(edits, from, to) {
  if (from === to) return { ...edits };
  const out = {};
  for (const [b, name] of Object.entries(edits || {})) {
    const bar = Math.floor(Number(b) / from), pos = Math.min(Number(b) % from, to - 1);
    out[bar * to + pos] = name;
  }
  return out;
}

/** The dialog. Resolves to a backing-track spec, or null if cancelled. */
function askJam(start = {}) {
  const dlg = $('jam-dlg');
  const last = { ...jamLast(), ...start };
  const styleSel = $('jam-style'), progSel = $('jam-prog'), keySel = $('jam-key');
  styleSel.innerHTML = Object.entries(STYLES).map(([id, st]) => `<option value="${id}">${t(st.label)}</option>`).join('');
  keySel.innerHTML = Array.from({ length: 12 }, (_, pc) => `<option value="${pc}"></option>`).join('');
  const fill = (style, progId) => {
    progSel.innerHTML = PROGRESSIONS.filter((p) => p.style === style).map((p) => `<option value="${p.id}">${t(p.name)}</option>`).join('');
    if (progId && PROGRESSION_BY_ID[progId]?.style === style) progSel.value = progId;
  };
  const spiceShown = () => {
    const jazz = PROGRESSION_BY_ID[progSel.value]?.style === 'jazz';
    $('jam-spice-field').hidden = !jazz;
    $('jam-spice-hint').hidden = !jazz || $('jam-spice').value === '0';
  };
  $('jam-spice').onchange = spiceShown;
  const describe = () => {
    spiceShown();
    const p = PROGRESSION_BY_ID[progSel.value], tonic = Number(keySel.value);
    // Key names follow the progression's mode (A major / A minor), spelled the usual way.
    [...keySel.options].forEach((o) => { o.textContent = keyLabel(jamScore({ progression: p.id, tonic: Number(o.value), tempo: 100, bars: 1 }).key); });
    const n = progSel.value ? progressionInKey(p, tonic).split('|').length : 0;
    $('jam-pattern').textContent = `${chordsText(progressionInKey(p, tonic))}  ·  ${tn(n, '{n} bar per pass', '{n} bars per pass')}`;
  };
  const progChanged = () => {
    const p = PROGRESSION_BY_ID[progSel.value];
    $('jam-tempo').value = p.tempo;
    $('jam-bars').value = defaultBars(p);
    describe();
  };
  styleSel.onchange = () => { fill(styleSel.value); progChanged(); };
  progSel.onchange = progChanged;
  keySel.onchange = describe;

  const prog = PROGRESSION_BY_ID[last.progression] || PROGRESSIONS[0];
  styleSel.value = prog.style;
  fill(prog.style, prog.id);
  keySel.value = String(last.tonic ?? 9);
  $('jam-tempo').value = last.tempo || prog.tempo;
  $('jam-bars').value = last.bars || defaultBars(prog);
  for (const k of ['drums', 'bass', 'chords']) $(`jam-${k}`).checked = last[k] !== false;
  $('jam-countin').checked = last.countIn !== false;
  $('jam-beats').value = String([3, 5].includes(last.beats) ? last.beats : 4);
  voiceOptions($('jam-voice'), last.voice);
  $('jam-bassstyle').value = last.bassStyle === 'steady' ? 'steady' : 'varied';
  $('jam-spice').value = String([1, 2].includes(last.spice) ? last.spice : 0);
  describe();

  return new Promise((resolve) => {
    const done = (spec) => { dlg.close(); $('jam-form').onsubmit = null; $('jam-cancel').onclick = null; resolve(spec); };
    $('jam-cancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    $('jam-form').onsubmit = (e) => {
      e.preventDefault();
      const p = PROGRESSION_BY_ID[progSel.value];
      const spec = {
        progression: p.id,
        tonic: Number(keySel.value),
        tempo: Math.max(40, Math.min(240, Math.round(Number($('jam-tempo').value)) || p.tempo)),
        bars: Math.max(1, Math.min(128, Math.round(Number($('jam-bars').value)) || defaultBars(p))),
        drums: $('jam-drums').checked,
        bass: $('jam-bass').checked,
        chords: $('jam-chords').checked,
        countIn: $('jam-countin').checked,
        beats: Number($('jam-beats').value),
        voice: $('jam-voice').value,
        bassStyle: $('jam-bassstyle').value,
        spice: p.style === 'jazz' ? Number($('jam-spice').value) : 0,
        seed: start.seed ?? Math.floor(Math.random() * 1e9),
        edits: {},
      };
      if (!spec.drums && !spec.bass && !spec.chords) { toast(t('Pick at least one of drums, bass or chords.')); return; }
      localStorage.setItem(JAM_KEY, JSON.stringify({ ...spec, edits: undefined, seed: undefined }));
      done(spec);
    };
    dlg.showModal();
  });
}

/** Render a backing track and open it. keep: same take (chord edit), else a new one. */
async function makeJam(spec, { keep = false, extend = false, title: newTitle = '' } = {}) {
  if (keep && !extend && !melodyFits(spec) && state.settings.overdub?.audio
    && !confirm(t('Your melody recording only fits this track at the same tempo, length, meter and count-in. Change it anyway? Your melody stays as written notes (played with built-in sounds); the recording itself is removed.'))) return;
  transport.halt();
  busy(true, t('Making the backing track…'));
  let blob;
  try {
    setPlaybackA4(a4()); // a backing track is tuned to the reference chosen now
    blob = await renderBacking(jamScore(spec), spec);
  } catch (err) {
    busy(false);
    noteError('jam', err);
    toast(t('Could not make the backing track: {error}', { error: err.message || err }), 4000);
    return;
  }
  busy(false);
  const settings = { ...DEFAULT_OPTIONS, melody: false, chordEdits: {}, jam: spec };
  // extend: the track got longer under a melody recorded while it looped: keep it as it is.
  const melody = !keep ? null : extend ? { overdub: state.settings.overdub, blob: state.melodyBlob } : keptMelody(spec);
  if (melody) settings.overdub = melody.overdub;
  // Keep a title the user typed; otherwise name it after the new progression.
  const old = keep && state.settings.jam ? jamTitle(state.settings.jam) : null;
  const titleNow = $('title').value.trim();
  const name = keep && titleNow && titleNow !== old ? titleNow : newTitle || jamTitle(spec);
  await openJam(blob, keep
    ? { settings, id: state.id, created: state.created, title: name, save: true, keepLoop: true, melodyBlob: melody ? melody.blob : null }
    : { settings, title: name, save: true });
}

async function openJam(blob, { settings, id = null, created = 0, title = '', save = false, keepLoop = false, melodyBlob = null }) {
  await flushSave();
  if (barOne) setBarOneMode(false);
  if (!keepLoop) setBarsMode(false); // the same take re-rendered keeps Bars mode on
  transport.halt();
  setEditing(false);
  $('trim-note').hidden = true;
  state.id = id;
  state.created = created || Date.now();
  state.blob = blob;
  state.features = null;
  state.audio = null;
  state.settings = settings;
  setMelodyBlob(settings.overdub?.audio ? melodyBlob : null);
  state.jamDraft = settings.jamDraft || null; // chord picks not yet in the audio
  state.score = draftScore();
  $('title').value = title || jamTitle(settings.jam);
  transport.setAudio(blob);
  setSharedMode(false);
  setJamMode(true);
  if (transport.source !== 'audio') transport.setSource('audio');
  $('jam-another').style.display = isCompose(settings.jam) ? 'none' : '';
  renderJamInfo();
  renderChordGrid();
  renderPending();
  // A fresh blank page opens ready for chords.
  setChordEditing(isCompose(settings.jam) && !Object.keys(jamSpec().edits || {}).length);
  showView('score');
  syncControls();
  const prev = transport.score;
  const loop = keepLoop && transport.loop.on && prev && prev.measures === state.score.measures
    && !(transport.loop.start === 0 && transport.loop.end === prev.measures - 1) ? [transport.loop.start, transport.loop.end] : null;
  transport.setScore(state.score);
  // A backing track goes round and round until you stop it.
  if (loop) transport.setLoop(Math.min(loop[0], state.score.measures - 1), Math.min(loop[1], state.score.measures - 1));
  else transport.setLoop(0, state.score.measures - 1);
  renderMelodyCard();
  if (save) scheduleSave();
  else $('save-status').textContent = t('Saved in Library');
}

function renderJamInfo() {
  const spec = state.settings.jam, p = specProgression(spec);
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const scales = soloScales(p, spec.tonic).map((x) => `<li><b>${esc(scaleTitle(x))}</b> <span class="notes">${esc(scaleNotes(x))}</span></li>`).join('');
  $('jam-info').innerHTML = `<div><b>${esc(t('Solo with'))}</b></div><ul>${scales}</ul>`;
}

/** A scale suggestion's heading, "A minor pentatonic", in the chosen language and note names. */
function scaleTitle(x) {
  if (!x.scale) return t(x.name);
  const vars = { root: noteLabel(x.root), scale: t(x.scale) };
  return x.fromV ? t('{root} {scale} (over the V chord)', vars) : t('{root} {scale}', vars);
}
function scaleNotes(x) {
  return x.scale ? x.notes.split(' ').map((n) => noteLabel(n)).join(' ') : t(x.notes);
}

$('jam-btn').addEventListener('click', async () => {
  audioContext(); // start audio during the tap (iOS)
  const spec = await askJam();
  if (spec) makeJam(spec);
});
$('compose-btn').addEventListener('click', async () => {
  audioContext(); // start audio during the tap (iOS)
  const spec = await askCompose();
  if (spec) makeJam(spec);
});
$('jam-change').addEventListener('click', async () => {
  const cur = jamSpec();
  if (isCompose(cur)) {
    const spec = await askCompose(cur);
    if (!spec) return;
    // Your chords stay; a new key moves them with it.
    const shift = spec.tonic - cur.tonic;
    let edits = remapEdits(cur.edits, specBeats(cur), specBeats(spec));
    if (shift) edits = Object.fromEntries(Object.entries(edits).map(([b, n]) => [b, transposeName(n, shift, jamScore(spec).key.fifths)]));
    makeJam({ ...spec, edits }, { keep: true });
    return;
  }
  const spec = await askJam(cur);
  if (!spec) return;
  // Same progression and key: keep hand-picked chords (moved to the new meter).
  if (spec.progression === cur.progression && spec.tonic === cur.tonic) spec.edits = remapEdits(cur.edits || {}, specBeats(cur), specBeats(spec));
  makeJam(spec, { keep: true });
});
$('jam-another').addEventListener('click', () => {
  const cur = state.settings.jam, p = PROGRESSION_BY_ID[cur.progression];
  const others = PROGRESSIONS.filter((x) => x.style === p.style && x.id !== p.id);
  const next = others[Math.floor(Math.random() * others.length)] || p;
  const bars = cur.bars === defaultBars(p) ? defaultBars(next) : cur.bars;
  const spec = { ...cur, progression: next.id, tempo: cur.tempo === p.tempo ? next.tempo : cur.tempo, bars, edits: {}, seed: Math.floor(Math.random() * 1e9) };
  makeJam(spec, { keep: true });
});

// ---------- Add a melody: record over a backing track (or, experimental, a recording) ----------
//
// settings.overdub = {instrument, audio (a recording is stored as the take's
// melodyAudio), start (s of track at the recording's first sample, latency
// included), latency, shift (auto-alignment, s; + = the recording was late),
// nudge (the user's timing tweak, s; + = melody later), grid, detected (notes
// in beats), notes (hand-edited notes, or null)}.
//
// On a backing track the melody is the score's melody. On a recording (the
// experimental "added part") it goes on a staff of its own under the recording's
// score, its notes fitted to the recording's detected beats; the recording
// itself ("the track" here) is never changed.

const HEAR_KEY = 'riffscore.hear';
let recOver = null; // the recording in progress

/** Track time of the melody recording's first sample, after alignment and the user's tweak. */
const effStart = (od) => od.start - (od.shift || 0) + (od.nudge || 0);

/** The applied track's (or the recording's detected) beats on the melody recording's clock (count-in included). */
function melodyGrid(od, extra = effStart(od)) {
  const bt = state.settings.jam ? jamScore(state.settings.jam).beatTimes : state.score.beatTimes;
  return bt.map((t) => t - extra);
}

/** A melody recorded over a recording (not a backing track): the experimental added part. */
const hasPart = () => !!(state.settings.overdub && !state.settings.jam && !state.settings.shared);

function setMelodyBlob(blob) {
  state.melodyBlob = blob || null;
  state.melodyF = null;
}

/** Analysis features of the melody recording (cached for re-aligning). */
async function melodyFeatures(audio = null) {
  if (state.melodyF) return state.melodyF;
  const blob = state.melodyBlob, od = state.settings.overdub;
  const a = audio || await decodeToMono(blob);
  const F = await runExtraction(a.samples, a.sampleRate, rangeFor(INSTRUMENTS[od.instrument] ? od.instrument : 'voice', takeA4()));
  if (state.melodyBlob === blob) state.melodyF = F; // not if another take was opened meanwhile
  return F;
}

/** An added part's recording, analysed in the background once its take is open; then its notes are fitted again. */
async function loadPartFeatures() {
  const blob = state.melodyBlob, od = state.settings.overdub;
  if (!blob || !hasPart() || state.melodyF) return;
  const before = JSON.stringify(od.detected || []);
  try { await melodyFeatures(); } catch (err) { noteError('melody', err); return; }
  if (state.melodyBlob !== blob || state.settings.overdub !== od) return;
  state.score = withPart(state.score);
  applyMelody({ save: JSON.stringify(od.detected || []) !== before });
}

/** Find the notes of the recorded melody; `align` also lines its timing up with the beat. */
async function detectMelody({ align = false, audio = null } = {}) {
  const od = state.settings.overdub;
  const F = await melodyFeatures(audio);
  if (align) { od.nudge = 0; od.shift = alignMelody(F, melodyGrid(od, od.start)); }
  od.detected = transcribeMelody(F, { beatTimes: melodyGrid(od), grid: od.grid || 2 });
}

/** A backing track's score with the recorded (or shared) melody written in. */
function withMelody(sc) {
  const od = state.settings.overdub;
  if (!od) return sc;
  const notes = (od.notes || od.detected || []).filter((n) => n.start < sc.measures * sc.beatsPerBar);
  const inst = INSTRUMENTS[od.instrument] || INSTRUMENTS.voice;
  const clef = inst.clef !== 'auto' ? inst.clef : notes.length && median(notes.map((n) => n.midi)) < 55 ? 'bass' : 'treble';
  return { ...sc, notes, slashes: false, instrument: od.instrument, clef, transpose: inst.transpose, melodyEdited: !!od.notes };
}

/**
 * A recording's score with the melody recorded over it on a staff of its own.
 * Unless hand-edited, its notes are fitted to the score's beats every time, so
 * they follow changes to the tempo, bar lines, start and end.
 */
function withPart(sc) {
  const { parts, ...base } = sc;
  if (!hasPart()) return base;
  const od = state.settings.overdub;
  if (!od.notes && state.melodyF) {
    od.detected = transcribeMelody(state.melodyF, { beatTimes: base.beatTimes.map((t) => t - effStart(od)), grid: od.grid || 2 });
  }
  const total = base.measures * base.beatsPerBar;
  const notes = (od.notes || od.detected || []).filter((n) => n.start < total).map((n) => ({ ...n, dur: Math.min(n.dur, total - n.start) }));
  const inst = INSTRUMENTS[od.instrument] || INSTRUMENTS.voice;
  const clef = inst.clef !== 'auto' ? inst.clef : notes.length && median(notes.map((n) => n.midi)) < 55 ? 'bass' : 'treble';
  return { ...base, parts: [{ instrument: od.instrument, label: inst.label, clef, transpose: inst.transpose, notes }] };
}

/** Show a changed melody: score, playback, the melody panel; and save. */
function applyMelody({ save = true } = {}) {
  state.score = state.settings.jam ? draftScore() : withPart(state.score);
  transport.swapScore(state.score);
  drawScore();
  renderMelodyCard();
  if (save) scheduleSave();
}

function applyHear() {
  const od = !state.settings.shared && state.settings.overdub, hear = localStorage.getItem(HEAR_KEY) || 'both';
  const live = od && od.audio && state.melodyBlob;
  transport.setLevels({ main: live && hear === 'melody' ? 0 : 1, companion: hear === 'track' ? 0 : 1 });
  document.querySelectorAll('#melody-hear button').forEach((b) => b.classList.toggle('active', b.dataset.hear === hear));
}

function renderMelodyCard() {
  const od = state.settings.shared ? null : state.settings.overdub || null;
  const live = !!(od && od.audio && state.melodyBlob), part = hasPart();
  $('view-score').classList.toggle('has-melody', !!od);
  $('melody-card').hidden = !od;
  transport.setCompanion(live ? state.melodyBlob : null, live ? effStart(od) : 0);
  const [, syn] = document.querySelectorAll('#tp-source button');
  if (state.settings.jam) syn.textContent = od ? t('Built-in sounds') : t('Chords only');
  applyHear();
  if (!od) return;
  const n = (od.notes || od.detected || []).length;
  $('melody-title').textContent = part ? t('Your melody (experimental)') : t('Your melody');
  const instName = INSTRUMENTS[od.instrument] ? t(INSTRUMENTS[od.instrument].label) : '';
  $('melody-info').textContent = `${instName} · ${tn(n, '{n} note', '{n} notes')}${od.notes ? ` ${t('(edited)')}` : ''}${part ? ` · ${t('on its own staff')}` : ''}`;
  $('melody-hear-track').textContent = part ? t('Recording') : t('Track');
  $('melody-hear-wrap').hidden = !live;
  $('melody-timing').hidden = !live;
  $('melody-tabs-wrap').hidden = part; // Tabs are drawn under the recording's own melody
  const ms = Math.round((od.nudge || 0) * 1000);
  $('melody-offset').textContent = ms ? (ms > 0 ? t('{ms} ms later', { ms: Math.abs(ms) }) : t('{ms} ms earlier', { ms: Math.abs(ms) })) : t('auto');
  $('melody-auto').disabled = !ms;
  $('tabs-on-m').checked = $('tabs-on').checked;
  if (!part) $('pal-revert').disabled = !od.notes; // on a recording, the palette edits the recording's own melody
  $('melody-hint').textContent = part
    ? t('Experimental: your melody is written on its own staff, fitted to the beat found in your recording, which stays as it was. If the tempo or bar lines are off, fix them in Adjust and the melody follows. If the notes land a little early or late, move them with Timing. Its notes can’t be edited yet.')
    : !live
    ? t('Written notes only (the recording isn’t here), played with built-in sounds. Press Record again to record over the track.')
    : od.notes ? t('You edited the notes, so Timing now moves only the recording, not the notes.')
      : t('If the notes land a little early or late, move them with Timing. Press ✎ Edit notes to fix wrong notes.');
}

/** Does a recorded melody still fit a changed track? (Same timing: key, chords and groove may change.) */
function melodyFits(spec) {
  const cur = state.settings.jam;
  return !!cur && spec.tempo === cur.tempo && spec.bars === cur.bars && specBeats(spec) === specBeats(cur) && !!spec.countIn === !!cur.countIn;
}

/** The melody to carry over when a track is re-made: as it is if it fits, else as written notes. */
function keptMelody(spec) {
  const od = state.settings.overdub;
  if (!od) return null;
  if (melodyFits(spec)) return { overdub: od, blob: state.melodyBlob };
  const total = spec.bars * specBeats(spec);
  const notes = (od.notes || od.detected || []).filter((n) => n.start < total).map((n) => ({ ...n, dur: Math.min(n.dur, total - n.start) }));
  return { overdub: { ...od, audio: false, notes: null, detected: notes }, blob: null };
}

/** A melody that came with a share link: written notes only, checked like any shared score. */
function sharedMelody(m, spec) {
  if (!m || !Array.isArray(m.n) || !m.n.length) return null;
  const sc = unpackScore({ tp: spec.tempo, b: specBeats(spec), m: spec.bars, n: m.n, i: m.i });
  if (!sc.notes.length) return null;
  return { instrument: sc.instrument, audio: false, start: 0, latency: 0, shift: 0, nudge: 0, grid: 2, detected: sc.notes, notes: null };
}

function drawRecLevel(v) {
  const c = $('rec-over-meter'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = v > 0.97 ? '#d6452f' : '#3a9d5d';
  g.fillRect(0, 0, Math.min(1, v * 1.2) * c.width, c.height);
}

function endRecOverUi() {
  $('rec-over').hidden = true;
  document.body.classList.remove('recording-over');
  follower.clear();
}

$('melody-btn').addEventListener('click', () => askMelody());
$('rec-melody-btn').addEventListener('click', () => askMelody());
$('melody-again').addEventListener('click', () => askMelody());
$('melody-dlg-cancel').addEventListener('click', () => $('melody-dlg').close());

function askMelody() {
  if (recOver || !state.score || state.settings.shared) return;
  const jam = !!state.settings.jam;
  audioContext(); // start audio during the tap (iOS)
  const sel = $('melody-inst');
  if (!sel.options.length) for (const [id, inst] of Object.entries(INSTRUMENTS)) sel.add(new Option(t(inst.label), id));
  sel.value = state.settings.overdub?.instrument || localStorage.getItem('riffscore.melodyInst') || 'voice';
  $('melody-loop').checked = localStorage.getItem('riffscore.melodyLoop') !== '0';
  $('melody-loop-wrap').hidden = !jam;
  $('melody-dlg-title').textContent = jam ? t('Add a melody') : t('Add a melody (experimental)');
  $('melody-dlg-part').hidden = jam;
  $('melody-dlg-what').textContent = jam ? t('The track') : t('Your recording');
  $('melody-dlg-after').textContent = jam
    ? t('Play or sing one note at a time. Your notes are written into the score over the chords; then you can line them up with the beat, edit them, and play everything together.')
    : t('Play or sing one note at a time. Then you can line your notes up with the beat, hear the two together or apart, and export them mixed.');
  const spec = state.settings.jam;
  $('melody-dlg-countin').textContent = [
    !jam ? t('After a one-bar count-in of clicks, your recording plays from bar 1 while you play along. Recording stops at the end of the score, or when you press Stop.')
      : spec.countIn ? t('The track starts after a one-bar count-in. Recording stops when you press Stop (or at the end of the track, if it doesn’t keep going round).')
      : t('The track starts after a one-bar count-in of clicks. Recording stops when you press Stop (or at the end of the track, if it doesn’t keep going round).'),
    state.settings.overdub ? t('This replaces the melody you recorded before.') : '',
    state.jamDraft ? t('(Chord changes you haven’t applied yet aren’t in the track.)') : '',
  ].filter(Boolean).join(' ');
  $('melody-dlg').showModal();
}

$('melody-dlg-go').addEventListener('click', (e) => {
  e.preventDefault();
  $('melody-dlg').close();
  const inst = $('melody-inst').value;
  localStorage.setItem('riffscore.melodyInst', inst);
  localStorage.setItem('riffscore.melodyLoop', $('melody-loop').checked ? '1' : '0');
  startMelodyRecording(inst, !!state.settings.jam && $('melody-loop').checked);
});

const MAX_BARS = 128; // as for any backing track

/**
 * How many passes of a looping track a melody covered, from the track time heard
 * at Stop. A pass that had only just begun (less than a bar) doesn't count:
 * that's the moment of reaching for Stop, not more music.
 */
function passesPlayed(spec, end) {
  const sc = jamScore(spec), M = sc.beatsPerBar, spb = 60 / spec.tempo;
  const bars = (end - sc.jam.lead) / spb / M, full = Math.floor(bars / spec.bars), rest = bars - full * spec.bars;
  return Math.max(1, Math.min(Math.floor(MAX_BARS / spec.bars), rest < 1 ? full : full + 1));
}

async function startMelodyRecording(instrument, looping = false) {
  transport.halt();
  setChordEditing(false);
  setEditing(false);
  setBarsMode(false);
  const spec = state.settings.jam || null;
  // A recording plays from bar 1 (the clicks count in at its first bar's pace) to the end of the score.
  const sc = spec ? jamScore(spec) : state.score, M = sc.beatsPerBar, bt = sc.beatTimes;
  const spb = spec ? 60 / spec.tempo : (bt[M] - bt[0]) / M;
  const where = spec
    ? { clickBeats: spec.countIn ? 0 : M, loop: looping ? { start: sc.jam.lead, end: sc.jam.lead + sc.measures * M * spb } : null }
    : { clickBeats: M, from: bt[0], until: bt[bt.length - 1] + 0.3 };
  $('rec-over-text').textContent = t('Get ready…');
  $('rec-over').hidden = false;
  document.body.classList.add('recording-over');
  transport.setScore(state.score); // its beat times are the track's: used to follow along
  const beatAt = (t) => transport.timeToBeat(t);
  let rec;
  try {
    rec = await recordOver(state.blob, {
      ...where, spb, beatsPerBar: M, // going round: the count-in plays once, then the bars loop
      onLevel: drawRecLevel,
      onCount: (n) => { $('rec-over-text').textContent = t('Count-in: {n}', { n }); },
      onTick: (time) => {
        const b = beatAt(time);
        if (b < 0) { if (time >= 0 && spec) $('rec-over-text').textContent = t('Count-in…'); return; } // the track's own count-in bar
        const T = sc.measures * M, pass = Math.floor(b / T);
        if (!looping && b >= T) return;
        if (looping && (pass + 1) * sc.measures > MAX_BARS) { finishMelodyRecording(); return; }
        follower.update(b - pass * T);
        const vars = { pass: pass + 1, bar: Math.floor((b - pass * T) / M) + 1, bars: sc.measures };
        $('rec-over-text').textContent = looping ? t('Recording · pass {pass} · bar {bar} of {bars}', vars) : t('Recording · bar {bar} of {bars}', vars);
      },
    });
  } catch (err) {
    endRecOverUi();
    noteError('record-melody', err);
    toast(err && err.name === 'NotAllowedError' ? t('Microphone permission was denied.') : t('Could not start recording: {error}', { error: err.message || err }), 4000);
    return;
  }
  recOver = { rec, instrument, looping, spec };
  rec.ended.then(() => { if (recOver && recOver.rec === rec) finishMelodyRecording(); });
}

$('rec-over-stop').addEventListener('click', () => finishMelodyRecording());
$('rec-over-cancel').addEventListener('click', () => {
  if (!recOver) { endRecOverUi(); return; }
  recOver.rec.cancel();
  recOver = null;
  endRecOverUi();
});

async function finishMelodyRecording() {
  if (!recOver) return;
  const { rec, instrument, looping, spec } = recOver;
  recOver = null;
  const r = await rec.stop();
  endRecOverUi();
  if (!r) return;
  let peak = 0;
  for (let i = 0; i < r.samples.length; i++) peak = Math.max(peak, Math.abs(r.samples[i]));
  if (peak < 0.01) { toast(t('The microphone didn’t pick anything up. Check it’s allowed and not muted, then try again.'), 4500); return; }
  const RATE = 32000;
  const samples = r.sampleRate === RATE ? r.samples : resample(r.samples, r.sampleRate, RATE);
  setMelodyBlob(encodeWav(samples, RATE));
  state.settings.overdub = { instrument, audio: true, start: r.start, latency: r.latency, shift: 0, nudge: 0, grid: 2, detected: [], notes: null, recorded: Date.now() };
  const passes = looping && spec ? passesPlayed(spec, r.end) : 1;
  if (passes > 1) {
    // The melody went on for more passes: make the track that long, so it all fits.
    await makeJam(repeatSpec(spec, passes), { keep: true, extend: true });
  }
  busy(true, t('Listening to your melody…'));
  try {
    await detectMelody({ align: true, audio: { samples, sampleRate: RATE } });
  } catch (err) {
    noteError('melody', err);
    toast(t('Could not analyse the melody: {error}', { error: err.message || err }), 4000);
  }
  busy(false);
  applyMelody();
  const n = state.settings.overdub.detected.length;
  toast(!n ? t('No clear notes found. Try again a little louder, one note at a time.')
    : !spec ? tn(n, 'Melody added on its own staff: {n} note. Press ▶ to hear it with your recording.', 'Melody added on its own staff: {n} notes. Press ▶ to hear it with your recording.')
      : passes > 1 ? tn(n, 'Melody added: {n} note, over {passes} passes (the track is now {bars} bars). Press ▶ to hear it with the track.', 'Melody added: {n} notes, over {passes} passes (the track is now {bars} bars). Press ▶ to hear it with the track.', { passes, bars: state.score.measures })
      : tn(n, 'Melody added: {n} note. Press ▶ to hear it with the track.', 'Melody added: {n} notes. Press ▶ to hear it with the track.'), 4500);
  ping('transcribe');
}

let nudgeTimer = 0;
async function nudgeMelody(delta) {
  const od = state.settings.overdub;
  if (!od) return;
  od.nudge = delta === null ? 0 : Math.max(-0.3, Math.min(0.3, Math.round(((od.nudge || 0) + delta) * 1000) / 1000));
  renderMelodyCard(); // moves the recording at once
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(async () => {
    if (!od.notes && state.melodyBlob) { try { await detectMelody(); } catch (err) { noteError('melody', err); } }
    if (state.settings.overdub === od) applyMelody();
  }, 250);
}
$('melody-earlier').addEventListener('click', () => nudgeMelody(-0.01));
$('melody-later').addEventListener('click', () => nudgeMelody(0.01));
$('melody-auto').addEventListener('click', () => nudgeMelody(null));
$('melody-hear').addEventListener('click', (e) => {
  const b = e.target.closest('[data-hear]');
  if (!b) return;
  localStorage.setItem(HEAR_KEY, b.dataset.hear);
  applyHear();
});
$('tabs-on-m').addEventListener('change', () => { $('tabs-on').checked = $('tabs-on-m').checked; $('tabs-on').dispatchEvent(new Event('change')); });
$('melody-remove').addEventListener('click', () => {
  if (!confirm(state.settings.jam ? t('Remove your melody from this track?') : t('Remove the melody you added? Your recording stays as it is.'))) return;
  transport.halt();
  setEditing(false);
  delete state.settings.overdub;
  setMelodyBlob(null);
  applyMelody();
});

async function loadBlob(blob, { metronome = null, title = '', settings = null, id = null, created = 0, skip = 0, melodyBlob = null } = {}) {
  await flushSave();
  if (barOne) setBarOneMode(false);
  if (settings && settings.jam) { openJam(blob, { title, settings, id, created, melodyBlob }); return; }
  if (settings && settings.shared) { openSharedScore({ title, settings, id, created }); return; }
  setBarsMode(false);
  setJamMode(false);
  setSharedMode(false);
  setChordEditing(false);
  setMelodyBlob(settings && settings.overdub?.audio ? melodyBlob : null); // a melody added over the recording
  state.jamDraft = null;
  renderPending();
  transport.halt();
  setEditing(false);
  $('trim-note').hidden = true;
  editor.undoStack = [];
  editor.redoStack = [];
  state.id = id;
  state.created = created || Date.now();
  state.blob = blob;
  state.features = null;
  state.settings = settings
    // Takes saved before bar 1 was anchored to the first note keep their old bar lines.
    ? { ...DEFAULT_OPTIONS, ...('anchor' in settings ? {} : { anchor: false }), ...settings }
    : {
      ...DEFAULT_OPTIONS,
      skip, // seconds of countdown at the start of the recording
      chordEdits: {},
      instrument: $('instrument').value,
      ...(a4() !== 440 ? { a4: a4() } : {}), // the reference pitch it was played at
      tempo: metronome ? metronome.bpm : 0,
      rigid: !!metronome,
      beatsPerBar: metronome ? metronome.beatsPerBar : 0,
    };
  $('title').value = title || t('Riff {date}', { date: new Date(state.created).toLocaleString(currentLang(), { dateStyle: 'medium', timeStyle: 'short' }) });
  transport.setAudio(blob);
  if (state.view !== 'record') showView('record');
  busy(true, t('Decoding audio…'));
  try {
    state.audio = await decodeToMono(blob);
  } catch {
    busy(false);
    toast(t('Could not decode that audio file.'), 4000);
    return;
  }
  await analyze({ save: !id });
}

/** The pitch range to listen in for an instrument, in its chosen tuning, at a reference pitch. */
function rangeFor(instrument, ref) {
  return pitchRange(INSTRUMENTS[instrument] || INSTRUMENTS.piano, tuning(instrument), ref);
}
/**
 * The reference pitch (A4, Hz) of the open riff: a recording keeps the one it was
 * played at (440 before there was a choice); a backing track or shared score has
 * no recording to match, so it plays at the one chosen now.
 */
function takeA4() {
  return state.settings.jam || state.settings.shared ? a4() : state.settings.a4 || 440;
}

let worker = null;
let extracting = Promise.resolve();
/** Analysis features, off the main thread. One at a time: the worker answers in order. */
function runExtraction(samples, sampleRate, range) {
  const p = extracting.then(() => extractNow(samples, sampleRate, range));
  extracting = p.catch(() => {});
  return p;
}
function extractNow(samples, sampleRate, range) {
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

async function analyze({ save = true } = {}) {
  if (barOne) { barOne = null; setBarOneMode(false); }
  busy(true, t('Listening for notes and chords…'));
  try {
    state.features = await runExtraction(state.audio.samples, state.audio.sampleRate, rangeFor(state.settings.instrument, takeA4()));
  } catch (err) {
    busy(false);
    toast(t('Analysis failed: {error}', { error: err.message || err }), 4000);
    return;
  }
  busy(false);
  state.score = withPart(transcribe(state.features, state.settings));
  showView('score'); // draws the score
  syncControls();
  transport.setScore(state.score);
  renderMelodyCard();
  showTrimNote(save);
  if (save) { scheduleSave(); ping('transcribe'); }
  else $('save-status').textContent = t('Saved in Library');
  loadPartFeatures();
}

// ---------- Transcription & controls ----------

/** Re-run transcription after a settings change. */
function retranscribe() {
  if (!state.features) return;
  if (barOne) { barOne = null; setBarOneMode(false); } // a settings change ends choosing bar 1
  state.score = withPart(transcribe(state.features, state.settings));
  syncControls();
  drawScore();
  transport.setScore(state.score);
  scheduleSave();
}

function syncControls() {
  const s = state.settings, sc = state.score;
  $('tempo').value = sc.tempo;
  $('tempo-auto').disabled = !s.tempo;
  $('meter-sel').value = String(s.beatsPerBar || 0);
  $('meter-sel').options[0].text = s.beatsPerBar ? t('Auto') : `${t('Auto')} (${sc.beatsPerBar}/4)`;
  $('key-sel').value = s.key;
  $('key-sel').options[0].text = s.key === 'auto' ? `${t('Auto')} (${keyLabel(sc.key)})` : t('Auto');
  $('grid-sel').value = String(s.grid);
  $('chord-sel').value = s.chordRes;
  $('melody-on').checked = s.melody;
  $('pal-revert').disabled = !Array.isArray(s.notes);
  $('instrument-adj').value = s.instrument;
  $('start-earlier').disabled = !sc.startExtraBars;
  $('start-later').disabled = sc.measures <= 1;
  $('start-auto').disabled = !sc.startOffset;
  $('start-auto').classList.toggle('primary', !sc.startOffset);
  renderRepeats();
  $('end-val').textContent = sc.measures;
  $('end-less').disabled = sc.measures <= 1;
  $('end-more').disabled = sc.measures >= sc.audioMeasures;
  $('end-auto').disabled = !s.endBar;
  $('end-auto').classList.toggle('primary', !s.endBar);
  const chords = sc.chords.filter((c) => c.root >= 0).length;
  $('detected').textContent = [tn(sc.notes.length, '{n} note', '{n} notes') + (sc.melodyEdited ? ` ${t('(edited)')}` : ''), tn(chords, '{n} chord symbol', '{n} chord symbols'), s.tempo ? '' : t('tempo detected automatically')].filter(Boolean).join(' · ');
}

/** The tab tuning to draw under the melody, or null: the riff's instrument's if it has frets, else guitar. */
function tabTuning(sc) {
  if (!$('tabs-on').checked || !sc.notes.length) return null;
  return tuning(FRETTED.includes(sc.instrument) ? sc.instrument : 'guitar');
}

/** The tuning chord diagrams are drawn for: chosen in Settings, or the riff's instrument if it strums chords. */
function diagramTuning(sc) {
  const pick = diagramFor();
  return tuning(pick !== 'auto' ? pick : CHORDAL.includes(sc?.instrument) ? sc.instrument : 'guitar');
}

let printing = false;
function drawScore() {
  const sc = state.score;
  if (!sc) return;
  setDiagramTuning(diagramTuning(sc)); // also for the playback bar and the chord picker
  setPlaybackA4(takeA4()); // and for the notes heard while editing
  if (state.view !== 'score') return;
  $('sheet-meta').textContent = sc.jam
    ? `♩ = ${sc.tempo} · ${sc.beatsPerBar}/4 · ${keyLabel(sc.key)} · ${FEEL_LABELS[sc.jam.feel] ? t(FEEL_LABELS[sc.jam.feel]) : t('backing track')}${state.settings.jam && canSpice(state.settings.jam) && state.settings.jam.spice ? ` · ${t(SPICE_LABELS[state.settings.jam.spice])}` : ''} · ${tn(sc.measures, '{n} bar', '{n} bars')}`
    : `♩ = ${sc.tempo} · ${sc.beatsPerBar}/4 · ${keyLabel(sc.key)} · ${t(INSTRUMENTS[sc.instrument].label)}${(sc.parts || []).map((p) => ` + ${t(p.label)}`).join('')} · ${tn(sc.measures, '{n} bar', '{n} bars')}`;
  const width = printing ? 760 : Math.max(320, Math.min(940, $('sheet').clientWidth - 16));
  $('score').innerHTML = renderScore(sc, {
    width, measuresPerLine: printing ? 4 : undefined, diagrams: $('diagrams-on').checked, diagramScale: printing ? 1.2 : undefined,
    selected: editor.active && !printing ? editor.selected : null, tab: tabTuning(sc), ringing: chordEditing && !printing,
  });
  follower.refresh(sc.beatsPerBar);
  renderBarActions();
  if (transport.score === sc) transport.afterRedraw();
}

window.addEventListener('beforeprint', () => { printing = true; drawScore(); });
window.addEventListener('afterprint', () => { printing = false; drawScore(); });

let resizeTimer = 0;
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth) return; // ignore mobile toolbar show/hide
  lastWidth = window.innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => !printing && drawScore(), 150);
});

$('title').addEventListener('input', scheduleSave);
$('tempo').addEventListener('change', () => {
  const v = Number($('tempo').value);
  if (state.settings.shared) { if (v >= 30 && v <= 260) updateComposition(withTempo(state.score, v)); return; }
  if (v >= 30 && v <= 260) { state.settings.tempo = v; state.settings.endBar = 0; state.settings.startOffset = 0; delete state.settings.beats; retranscribe(); }
});
$('tempo-auto').addEventListener('click', () => { state.settings.tempo = 0; state.settings.rigid = false; state.settings.endBar = 0; state.settings.startOffset = 0; delete state.settings.beats; retranscribe(); });
$('meter-sel').addEventListener('change', () => { state.settings.beatsPerBar = Number($('meter-sel').value); state.settings.barShift = 0; state.settings.endBar = 0; state.settings.startOffset = 0; retranscribe(); });
$('key-sel').addEventListener('change', () => { state.settings.key = $('key-sel').value; retranscribe(); });
$('grid-sel').addEventListener('change', () => { state.settings.grid = Number($('grid-sel').value); retranscribe(); });
$('chord-sel').addEventListener('change', () => { state.settings.chordRes = $('chord-sel').value; state.settings.chordEdits = {}; retranscribe(); });
$('melody-on').addEventListener('change', () => {
  state.settings.melody = $('melody-on').checked;
  if (!state.settings.melody) setEditing(false);
  retranscribe();
});
// Bar lines ◀ ▶: bar 1 starts one beat earlier or later; everything else stays on the same music.
const shiftBarLines = (d) => { const sc = state.score; if (state.features) rebar(beatToTime(sc.beatTimes, d, sc.tempo), sc, sc); };
$('shift-left').addEventListener('click', () => shiftBarLines(-1));
$('shift-right').addEventListener('click', () => shiftBarLines(1));
$('instrument-adj').addEventListener('change', () => {
  state.settings.instrument = $('instrument-adj').value;
  $('instrument').value = state.settings.instrument;
  localStorage.setItem('riffscore.instrument', state.settings.instrument);
  analyze();
});
$('tabs-on').addEventListener('change', () => {
  localStorage.setItem('riffscore.tabs', $('tabs-on').checked ? '1' : '0');
  drawScore();
});
$('diagrams-on').addEventListener('change', () => {
  localStorage.setItem('riffscore.diagrams', $('diagrams-on').checked ? '1' : '0');
  drawScore();
});
for (const id of ['play-melody', 'play-chords', 'play-bass', 'play-sound']) {
  $(id).addEventListener('change', () => {
    localStorage.setItem(`riffscore.${id === 'play-sound' ? 'sound' : id}`, id === 'play-sound' ? $(id).value : $(id).checked ? '1' : '0');
    transport.refreshMix();
  });
}

// ---------- End of the recording ----------

/** After a new recording, say what was trimmed and offer to keep it. */
function showTrimNote(fresh) {
  const sc = state.score;
  const endBars = sc.audioMeasures - sc.measures;
  const cutStart = !state.settings.startOffset && sc.startExtraBars > 0 && sc.startTrimmed >= 1;
  const cutEnd = !state.settings.endBar && endBars > 0 && sc.trimmed >= 1;
  const show = fresh && (cutStart || cutEnd);
  $('trim-note').hidden = !show;
  if (!show) return;
  const parts = [];
  const before = num1(sc.startTrimmed), after = num1(sc.trimmed);
  $('trim-text').textContent = (cutStart && cutEnd ? t('Trimmed to what you played: left out {before} s before your first note and {after} s after your last.', { before, after })
    : cutStart ? t('Trimmed to what you played: left out {before} s before your first note.', { before })
    : t('Trimmed to what you played: left out {after} s after your last note.', { after })) + ' ' + t('Fine-tune in Adjust → Start and Last bar.');
}

function setEndBar(n) {
  state.settings.endBar = n;
  $('trim-note').hidden = true;
  retranscribe();
}

/**
 * Move the start of the score by whole bars. Hand edits (notes, chords,
 * repeats, the last bar) are shifted so they stay on the same music.
 */
function setStartOffset(offset) {
  const s = state.settings, sc = state.score, M = sc.beatsPerBar;
  const delta = offset - sc.startOffset; // bars; positive = start later
  if (!delta && offset === s.startOffset) return;
  const shift = -delta * M;
  if (Array.isArray(s.notes)) s.notes = s.notes.map((n) => ({ ...n, start: n.start + shift })).filter((n) => n.start >= 0);
  s.chordEdits = Object.fromEntries(Object.entries(s.chordEdits || {})
    .map(([k, v]) => [Number(k) + shift, v]).filter(([k]) => k >= 0));
  s.repeats = (s.repeats || []).map((r) => ({ ...r, start: r.start - delta, end: r.end - delta })).filter((r) => r.start >= 0);
  if (s.endBar) s.endBar = Math.max(1, s.endBar - delta);
  s.startOffset = offset;
  $('trim-note').hidden = true;
  retranscribe();
}

$('trim-ok').addEventListener('click', () => ($('trim-note').hidden = true));
$('trim-keep').addEventListener('click', () => {
  const sc = state.score;
  state.settings.endBar = sc.audioMeasures; // setStartOffset adds the bars put back at the start
  setStartOffset(sc.startOffset - sc.startExtraBars);
});
$('start-earlier').addEventListener('click', () => setStartOffset(state.score.startOffset - 1));
$('start-later').addEventListener('click', () => setStartOffset(state.score.startOffset + 1));
$('start-auto').addEventListener('click', () => setStartOffset(0));

// ---------- Repeats ----------

function addRepeat(a, z) {
  const keep = (state.settings.repeats || []).filter((r) => r.end < a || r.start > z);
  state.settings.repeats = [...keep, { start: a, end: z, times: 2 }].sort((x, y) => x.start - y.start);
  if (transport.loop.on) transport.toggleLoop();
  retranscribe();
  toast(t('Repeat added: bars {from}–{to}, played twice. Change it in Adjust → Repeats.', { from: a + 1, to: z + 1 }), 3500);
}

function renderRepeats() {
  const list = $('repeat-list');
  const reps = state.score.repeats || [];
  list.innerHTML = '';
  $('repeat-hint').hidden = reps.length > 0;
  reps.forEach((r, i) => {
    const li = document.createElement('li');
    const label = Object.assign(document.createElement('span'), {
      className: 'rep-label', textContent: r.start === r.end ? t('Bar {bar}', { bar: r.start + 1 }) : t('Bars {from}–{to}', { from: r.start + 1, to: r.end + 1 }),
    });
    const mk = (text, aria, fn, disabled = false) => {
      const b = Object.assign(document.createElement('button'), { className: 'btn small', textContent: text, disabled });
      b.setAttribute('aria-label', aria);
      b.addEventListener('click', fn);
      return b;
    };
    const times = Object.assign(document.createElement('output'), { className: 'end-val', textContent: `×${r.times}` });
    const setTimes = (t) => { state.settings.repeats = reps.map((x, k) => (k === i ? { ...x, times: t } : x)); retranscribe(); };
    li.append(label,
      mk('−', t('Play one time fewer'), () => setTimes(r.times - 1), r.times <= 2), times,
      mk('+', t('Play one time more'), () => setTimes(r.times + 1), r.times >= 16),
      mk(t('Remove'), t('Remove the repeat on {bars}', { bars: label.textContent }), () => { state.settings.repeats = reps.filter((_, k) => k !== i); retranscribe(); }));
    list.append(li);
  });
}
$('end-less').addEventListener('click', () => setEndBar(Math.max(1, state.score.measures - 1)));
$('end-more').addEventListener('click', () => setEndBar(Math.min(state.score.audioMeasures, state.score.measures + 1)));
$('end-auto').addEventListener('click', () => setEndBar(0));

$('adjust-btn').addEventListener('click', () => {
  const open = $('adjust').hidden;
  $('adjust').hidden = !open;
  $('adjust-btn').setAttribute('aria-expanded', open);
  $('adjust-btn').textContent = open ? t('Adjust ▴') : t('Adjust ▾');
});

// Score taps: chord → picker, anywhere else on a bar → play / set loop.
$('score').addEventListener('click', async (e) => {
  if (chordDragged) { chordDragged = false; return; } // the end of a chord drag, not a tap
  if (barOne) { const beat = follower.beatNear(e.clientX, e.clientY); if (beat != null) setBarOneAt(beat); return; }
  if (barsMode) { // anywhere in a bar's column counts: chords, staff or tab
    const beat = follower.beatNear(e.clientX, e.clientY);
    if (beat != null) tapBar(Math.floor(beat / state.score.beatsPerBar));
    return;
  }
  const el = e.target.closest('.chord');
  if (!el && editor.active) return; // the editor handles taps on the staff
  if (chordEditing) {
    const beat = el ? Number(el.dataset.start) : follower.beatAt(e);
    if (beat == null || !Number.isFinite(beat)) return;
    if (state.settings.jam) editJamChord(beat);
    else if (state.settings.shared) editCompositionChord(beat);
    else editRecordingChord(beat);
    return;
  }
  if (!el) {
    const beat = follower.beatAt(e);
    if (beat != null) transport.tap(beat);
    return;
  }
  const start = Number(el.dataset.start);
  const chord = state.score.chords.find((c) => c.start === start);
  if (!chord) return;
  if (state.settings.jam) { editJamChord(start); return; }
  if (state.settings.shared) { editCompositionChord(start); return; }
  editRecordingChord(start);
});

/** Edit chords on a recording: the picked chord starts on `beat` (splitting the one there). */
async function editRecordingChord(beat) {
  const sc = state.score, M = sc.beatsPerBar, fifths = sc.key.fifths;
  const sounding = sc.chords.find((c) => beat >= c.start && beat < c.start + c.dur) || { root: -1, quality: '' };
  const edits = { ...state.settings.chordEdits };
  const res = await pickChord({
    chord: sounding, fifths, edited: beat in edits,
    where: t('Bar {bar}, beat {beat}', { bar: Math.floor(beat / M) + 1, beat: Math.floor(beat % M) + 1 }), keyChords: keyChords(sc.key),
    resetLabel: t('Use detected'), removable: sounding.start === beat,
  });
  if (res === null) return;
  if (res === 'reset') delete edits[beat];
  else if (res === 'remove') edits[beat] = ''; // no change here: the chord before rings on
  else edits[beat] = chordName(res, fifths);
  state.settings.chordEdits = edits;
  retranscribe();
}

// Edit chords: drag a chord name to another beat to move it.
let chordDrag = null, chordDragged = false;
$('score').addEventListener('pointerdown', (e) => {
  if (!chordEditing || e.button > 0) return;
  const el = e.target.closest('.chord');
  if (!el || el.classList.contains('ringing')) return;
  chordDrag = { id: e.pointerId, from: Number(el.dataset.start), x0: e.clientX, y0: e.clientY, g: el.closest('.ch') || el, moved: false, to: null };
  $('score').setPointerCapture(e.pointerId);
});
$('score').addEventListener('pointermove', (e) => {
  const d = chordDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
  d.moved = true;
  const k = d.g.ownerSVGElement.getScreenCTM().a || 1; // screen px per SVG unit
  d.g.setAttribute('transform', `translate(${(e.clientX - d.x0) / k} ${(e.clientY - d.y0) / k})`);
  d.g.classList.add('dragging');
  d.to = follower.beatNear(e.clientX, e.clientY);
  const M = state.score.beatsPerBar;
  $('score-tip').textContent = d.to == null ? t('Drop it on a beat of the score') : t('Move to bar {bar}, beat {beat}', { bar: Math.floor(d.to / M) + 1, beat: (d.to % M) + 1 });
});
function endChordDrag(e, drop) {
  const d = chordDrag;
  if (!d || e.pointerId !== d.id) return;
  chordDrag = null;
  if (!d.moved) return; // a tap: the click handler opens the picker
  chordDragged = true;
  setTimeout(() => { chordDragged = false; }, 300);
  setChordEditing(true); // puts the tip back
  if (drop && d.to != null && d.to !== d.from) moveChordTo(d.from, d.to);
  else drawScore();
}
$('score').addEventListener('pointerup', (e) => endChordDrag(e, true));
$('score').addEventListener('pointercancel', (e) => endChordDrag(e, false));

const whereBeat = (b, M) => t('bar {bar}, beat {beat}', { bar: Math.floor(b / M) + 1, beat: (b % M) + 1 });
const num1 = (x) => x.toLocaleString(currentLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Move the chord that starts on beat `from` to beat `to`, whatever the take. */
function moveChordTo(from, to) {
  if (state.settings.jam) moveJamChord(from, to);
  else if (state.settings.shared) moveCompositionChord(from, to);
  else moveRecordingChord(from, to);
}

/** Backing track: the move goes into the draft, like a picked chord. */
function moveJamChord(from, to) {
  const spec = jamSpec(), sc = state.score, M = sc.beatsPerBar, fifths = sc.key.fifths;
  const c = sc.chords.find((x) => x.start === from);
  if (!c || to < 0 || to >= sc.measures * M) { drawScore(); return; }
  const name = chordName(c, fifths);
  const edits = { ...(spec.edits || {}), [to]: name };
  delete edits[from];
  // If a chord would still start at `from` (the progression's own), the one before it rings on instead.
  if (jamScore({ ...spec, edits }).chords.some((x) => x.start === from)) {
    const before = from > 0 ? jamScore({ ...spec, edits }).chords.find((x) => from - 1 >= x.start && from - 1 < x.start + x.dur) : null;
    edits[from] = before ? chordName(before, fifths) : 'N.C.';
  }
  setJamDraft({ ...spec, edits });
  toast(t('{chord} moved to {where}. Press Update backing track to hear it.', { chord: chordText(name), where: whereBeat(to, M) }), 3500);
}

function moveCompositionChord(from, to) {
  const sc = state.score, M = sc.beatsPerBar, c = sc.chords.find((x) => x.start === from);
  if (!c) { drawScore(); return; }
  updateComposition(moveChord(sc, from, to));
  toast(t('{chord} moved to {where}.', { chord: chordLabel(c, sc.key.fifths), where: whereBeat(to, M) }));
}

/** Move the chord that starts on beat `from` of a recording to beat `to`. */
function moveRecordingChord(from, to) {
  const sc = state.score, M = sc.beatsPerBar;
  const c = sc.chords.find((x) => x.start === from);
  if (!c || to < 0 || to >= sc.measures * M) { drawScore(); return; }
  const name = chordName(c, sc.key.fifths);
  state.settings.chordEdits = { ...state.settings.chordEdits, [from]: '', [to]: name };
  retranscribe();
  toast(t('{chord} moved to {where}.', { chord: chordText(name), where: whereBeat(to, M) }));
}

// ---------- Bar lines: keep hand edits on the same music; set where bar 1 starts ----------

/**
 * Settings `next`, with the hand edits of `s` (made against `old`) moved to the
 * same moments of the recording in `sc`: chords, notes, repeats.
 */
function carryEdits(old, s, sc, next) {
  const M = old.beatsPerBar;
  const at = (b) => beatToTime(old.beatTimes, b, old.tempo), to = (t) => timeToBeat(sc.beatTimes, t, sc.tempo);
  next.chordEdits = {};
  for (const [b, name] of Object.entries(s.chordEdits || {})) {
    const nb = Math.round(to(at(Number(b))));
    if (nb >= 0) next.chordEdits[nb] = name;
  }
  if (Array.isArray(s.notes)) {
    const g = s.grid || 2;
    next.notes = s.notes.map((n) => ({ ...n, start: Math.round(to(at(n.start)) * g) / g })).filter((n) => n.start >= 0);
  }
  next.repeats = (s.repeats || []).map((r) => ({
    ...r, start: Math.round(to(at(r.start * M)) / M), end: Math.round(to(at((r.end + 1) * M)) / M) - 1,
  })).filter((r) => r.start >= 0 && r.end >= r.start);
  return next;
}

/** The score `settings` give, without hand edits (they don't move beats). */
const bareScore = (settings) => transcribe(state.features, { ...settings, chordEdits: {}, notes: null, repeats: [] });

/**
 * Make the moment `t` (s in the recording) the first beat of bar 1: the bar
 * lines move so a bar starts there, and that bar becomes bar 1. A set last bar
 * and every hand edit (made against `old`) stay on the same music. `ref` is a
 * score with the current bar lines that has `t` on one of its beats.
 * Returns the beat `t` ended up on (0 unless the recording doesn't allow it).
 */
function rebar(t, ref, old) {
  const s = state.settings, M = old.beatsPerBar;
  const beat = Math.round(timeToBeat(ref.beatTimes, t, ref.tempo));
  const endT = s.endBar ? beatToTime(old.beatTimes, old.measures * M, old.tempo) : null;
  const next = { ...s, barShift: (s.barShift || 0) + (((beat % M) + M) % M), startOffset: 0, endBar: 0 };
  let sc = bareScore(next);
  next.startOffset = Math.round(timeToBeat(sc.beatTimes, t, sc.tempo) / M);
  sc = bareScore(next);
  if (endT != null) next.endBar = Math.max(1, Math.round(timeToBeat(sc.beatTimes, endT, sc.tempo) / M));
  state.settings = carryEdits(old, s, sc, next);
  $('trim-note').hidden = true;
  retranscribe();
  return timeToBeat(state.score.beatTimes, t, state.score.tempo);
}

// Set bar 1: the whole recording is shown, and a tap on a beat makes it the first downbeat.
let barOne = null; // {saved: the score before} while choosing

function setBarOneMode(on) {
  if (!on) {
    if (barOne && state.score !== barOne.saved) { state.score = barOne.saved; drawScore(); transport.setScore(state.score); }
    barOne = null;
  } else if (!barOne && state.features && !state.settings.jam && !state.settings.shared) {
    transport.halt();
    setEditing(false); setChordEditing(false); setBarsMode(false);
    const s = state.settings, old = state.score;
    // Everything the recording holds, from its first bar to its last.
    const next = { ...s, startOffset: (s.startOffset || 0) - old.startExtraBars, endBar: 9999 };
    barOne = { saved: old };
    state.score = transcribe(state.features, carryEdits(old, s, bareScore(next), next)); // (no added staff while choosing)
    drawScore();
    transport.setScore(state.score);
    $('trim-note').hidden = true;
  }
  const active = !!barOne;
  document.body.classList.toggle('bar1-mode', active);
  $('bar1-btn').setAttribute('aria-pressed', active);
  $('bar1-btn').textContent = active ? t('Cancel') : t('⌖ Set bar 1…');
  $('score-tip').textContent = active
    ? t('Tap the beat where the song really starts (its first downbeat). The whole recording is shown. Press Cancel to keep things as they are.')
    : t('Tap a bar to play from there · tap a chord to change it');
  if (active) $('score').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Make beat `beat` of the full view the first beat of bar 1. */
function setBarOneAt(beat) {
  const view = state.score, saved = barOne.saved;
  barOne = null;
  setBarOneMode(false);
  const off = rebar(beatToTime(view.beatTimes, beat, view.tempo), view, saved);
  toast(Math.abs(off) < 0.5 ? t('Bar 1 now starts there. Your chords and edits moved with it.')
    : t('Bar 1 moved as close to there as the recording allows.'), 3500);
}

$('bar1-btn').addEventListener('click', (e) => { e.preventDefault(); setBarOneMode(!barOne); });
$('trim-bar1').addEventListener('click', () => setBarOneMode(true));

// ---------- Chord chart (backing tracks and blank pages) ----------

function transposeName(name, shift, fifths) {
  const c = parseChord(name);
  return c && c.root >= 0 ? chordName({ root: (c.root + shift + 120) % 12, quality: c.quality }, fifths) : name;
}

/** One cell per beat: the chord that starts there, or a dot while the last one rings on. */
function renderChordGrid() {
  const sc = state.score, M = sc.beatsPerBar, fifths = sc.key.fifths;
  const edits = jamSpec().edits || {};
  const at = new Map(sc.chords.map((c) => [c.start, c]));
  let html = '';
  for (let bar = 0; bar < sc.measures; bar++) {
    html += `<div class="cg-bar"><span class="cg-num">${bar + 1}</span>`;
    for (let i = 0; i < M; i++) {
      const b = bar * M + i, c = at.get(b);
      // A chord ringing over the bar line is named again at the start of the bar, greyed.
      const ringing = !c && i === 0 ? sc.chords.find((x) => b > x.start && b < x.start + x.dur) : null;
      const label = c ? chordLabel(c, fifths) : ringing ? chordLabel(ringing, fifths) : '·';
      const cls = c ? (c.pending ? ' pending' : b in edits ? ' edited' : '') : ringing ? ' cont ring' : ' cont';
      const tip = `${t('Bar {bar}, beat {beat}', { bar: bar + 1, beat: i + 1 })}: ${c ? label : t('tap to put a chord here')}`;
      html += `<button type="button" class="cg-beat${cls}" data-beat="${b}" title="${tip}" aria-label="${tip}">${label.replace('N.C.', '–')}</button>`;
    }
    html += '</div>';
  }
  $('cg-bars').innerHTML = html;
}

/** Pick the chord that starts on `beat` of a backing track, then re-render it. */
async function editJamChord(beat) {
  const spec = jamSpec(), sc = state.score, M = sc.beatsPerBar, fifths = sc.key.fifths;
  const sounding = sc.chords.find((c) => beat >= c.start && beat < c.start + c.dur) || { root: -1, quality: '' };
  const edited = spec.edits && beat in spec.edits;
  const res = await pickChord({
    chord: sounding, fifths, edited,
    where: t('Bar {bar}, beat {beat}', { bar: Math.floor(beat / M) + 1, beat: (beat % M) + 1 }),
    keyChords: keyChords(sc.key),
    resetLabel: isCompose(spec) ? t('Remove') : t('Back to the progression'),
  });
  if (res === null) return;
  const edits = { ...(spec.edits || {}) };
  if (res === 'reset') delete edits[beat];
  else edits[beat] = chordName(res, fifths);
  setJamDraft({ ...spec, edits });
}

// Chord picks collect in a draft; the backing track is rendered once, on Update.
let chordEditing = false;
const jamSpec = () => state.jamDraft || state.settings.jam;
const sameEdits = (a = {}, b = {}) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};
const pendingCount = () => {
  if (!state.jamDraft) return 0;
  const a = state.settings.jam.edits || {}, d = state.jamDraft.edits || {};
  return new Set([...Object.keys(a), ...Object.keys(d)].filter((k) => a[k] !== d[k])).size;
};

/** The score for the draft, with chords that differ from the audio marked. */
function draftScore() {
  const sc = jamScore(jamSpec());
  if (state.jamDraft) {
    const a = state.settings.jam.edits || {}, d = state.jamDraft.edits || {};
    for (const c of sc.chords) if (a[c.start] !== d[c.start]) c.pending = true;
  }
  return withMelody(sc);
}

function setJamDraft(spec) {
  state.jamDraft = sameEdits(spec.edits, state.settings.jam.edits) ? null : spec;
  if (state.jamDraft) state.settings.jamDraft = state.jamDraft; else delete state.settings.jamDraft;
  state.score = draftScore();
  transport.swapScore(state.score);
  drawScore();
  renderChordGrid();
  renderPending();
  scheduleSave();
}

function renderPending() {
  const n = pendingCount();
  $('jam-pending').hidden = !n;
  if (n) $('jam-pending-text').textContent = tn(n, '{n} chord change not in the backing track yet', '{n} chord changes not in the backing track yet');
}

function setChordEditing(on) {
  if (on && barsMode) setBarsMode(false);
  if (on && barOne) setBarOneMode(false);
  document.body.classList.toggle('rec-chords', !!state.settings); // chord names can be dragged
  chordEditing = on;
  $('chord-edit-btn').setAttribute('aria-pressed', on);
  $('chord-edit-btn').classList.toggle('primary', on);
  if (on) setEditing(false);
  document.body.classList.toggle('chord-editing', on);
  $('score-tip').textContent = !on ? t('Tap a bar to play from there · tap a chord to change it')
    : state.settings.jam ? t('Tap a beat to put a chord there, or drag a chord to another beat · press Update backing track when you are done')
      : t('Tap any beat to put a chord there, or drag a chord to another beat; grey names are chords carried over from an earlier bar');
  if (state.score && state.view === 'score') drawScore();
}

$('chord-edit-btn').addEventListener('click', () => setChordEditing(!chordEditing));
$('jam-update').addEventListener('click', () => {
  const spec = state.jamDraft;
  if (!spec) return;
  setChordEditing(false);
  makeJam(spec, { keep: true });
});
$('jam-discard').addEventListener('click', () => setJamDraft({ ...state.settings.jam }));

const gridOpen = localStorage.getItem('riffscore.chordchart') === '1';
$('chord-grid').open = gridOpen;
$('chord-grid').addEventListener('toggle', () => localStorage.setItem('riffscore.chordchart', $('chord-grid').open ? '1' : '0'));

$('cg-bars').addEventListener('click', (e) => {
  const b = e.target.closest('.cg-beat');
  if (b) editJamChord(Number(b.dataset.beat));
});

// ---------- Share by link ----------

/** Shared scores have no recording: they play with the built-in sounds only. */
let sourceBeforeShared = null;
function setSharedMode(on) {
  $('view-score').classList.toggle('shared', on);
  const [rec] = document.querySelectorAll('#tp-source button');
  rec.hidden = on;
  if (on && transport.source !== 'synth') { sourceBeforeShared = transport.source; transport.halt(); transport.source = 'synth'; transport.ui(); }
  if (!on && sourceBeforeShared) { transport.halt(); transport.source = sourceBeforeShared; sourceBeforeShared = null; transport.ui(); }
}

async function openSharedScore({ title = '', settings, id = null, created = 0, save = false }) {
  await flushSave();
  if (barOne) setBarOneMode(false);
  setBarsMode(false);
  transport.halt();
  setEditing(false);
  setChordEditing(false);
  setJamMode(false);
  setMelodyBlob(null);
  state.jamDraft = null;
  renderPending();
  $('trim-note').hidden = true;
  state.id = id;
  state.created = created || Date.now();
  state.blob = encodeWav(new Float32Array(1), 8000); // a placeholder: the Library stores every take with audio
  transport.setAudio(null);
  state.features = null;
  state.audio = null;
  state.settings = settings;
  state.score = unpackScore(settings.shared);
  $('title').value = title || t('Shared score');
  $('tabs-on-s').checked = $('tabs-on').checked;
  $('shared-note').textContent = settings.origin === 'recording'
    ? t('Composition: an editable copy of your recording (the recording itself stays in your Library). Edit notes and chords, change the tempo, and press ▦ Bars to delete, keep or add bars. It plays with built-in sounds.')
    : t('Shared with you. The original recording isn’t included, so this plays with built-in sounds. Edit notes and chords, or press ▦ Bars to delete, keep or add bars.');
  $('tempo').value = state.score.tempo;
  setSharedMode(true);
  showView('score');
  transport.setScore(state.score);
  if (save) scheduleSave();
  else $('save-status').textContent = t('Saved in Library');
}

/** Save a changed composition (or shared score) and show it. */
function updateComposition(score) {
  const bars = score.measures !== state.score.measures;
  state.score = score;
  state.settings = { ...state.settings, shared: packScore(score) };
  $('tempo').value = score.tempo;
  drawScore();
  if (bars || score.tempo !== transport.score?.tempo) transport.setScore(score); else transport.swapScore(score);
  scheduleSave();
}

async function editCompositionChord(beat) {
  const sc = state.score, M = sc.beatsPerBar, fifths = sc.key.fifths;
  const sounding = sc.chords.find((c) => beat >= c.start && beat < c.start + c.dur) || { root: -1, quality: '' };
  const res = await pickChord({
    chord: sounding, fifths, edited: false,
    where: t('Bar {bar}, beat {beat}', { bar: Math.floor(beat / M) + 1, beat: Math.floor(beat % M) + 1 }), keyChords: keyChords(sc.key),
  });
  if (!res || res === 'reset') return;
  updateComposition(setChordAt(sc, beat, res));
}

/** Bars from the middle of a recording: 'cut' (a new take, audio cut), 'comp' or null. */
function askCut(a, z) {
  const dlg = $('cut-dlg');
  $('cut-what').textContent = barsMsg(a, z, N_('Bar {bar} is in the middle of the recording.'), N_('Bars {from}–{to} are in the middle of the recording.'));
  return new Promise((resolve) => {
    const done = (v) => { dlg.onclose = null; dlg.close(); resolve(v); };
    $('cut-audio').onclick = () => done('cut');
    $('cut-comp').onclick = () => done('comp');
    $('cut-cancel').onclick = () => done(null);
    dlg.onclose = () => resolve(null);
    dlg.showModal();
  });
}

/**
 * Cut bars a..z out of the middle of the recording, as a new take. The audio
 * (and an added melody's) is cut a moment before the bar lines; the new take
 * keeps this one's beat grid, cut the same way, so bar 1, chord picks, notes
 * and the melody stay on the same music (splice.js).
 */
async function cutRecording(a, z) {
  const sc = state.score, s = state.settings;
  const od = s.overdub?.audio && state.melodyBlob ? s.overdub : null;
  transport.halt();
  setBarsMode(false);
  busy(true, t('Cutting the recording…'));
  try {
    const { settings, cut, melodyCut } = cutSettings(s, sc, a, z, { melodyStart: od ? effStart(od) : null });
    const rec = await audioChannels(state.blob);
    const audio = encodeWav(spliceChannels(rec.channels, rec.sampleRate, ...cut), rec.sampleRate);
    let melody = null;
    if (od) {
      const m = await audioChannels(state.melodyBlob);
      melody = encodeWav(spliceChannels(m.channels, m.sampleRate, ...melodyCut), m.sampleRate);
    }
    busy(false);
    await loadBlob(audio, { title: t('{title} (cut)', { title: title() }), settings, melodyBlob: melody });
    $('trim-note').hidden = true; // nothing new was trimmed
    toast(barsMsg(a, z, N_('Bar {bar} cut. This is a new take; the original recording is still in your Library.'), N_('Bars {from}–{to} cut. This is a new take; the original recording is still in your Library.')), 4500);
  } catch (err) {
    busy(false);
    noteError('cut', err);
    toast(t('Could not cut the recording: {error}', { error: err.message || err }), 4500);
  }
}

/**
 * A backing track (a blank page: drums, bass, chords) from this score's
 * chords, tempo, meter and bars: a steady track to record new parts over.
 */
async function backingFromScore() {
  const sc = state.score;
  if (!sc || state.settings.jam) return;
  const M = sc.beatsPerBar, fifths = sc.key.fifths;
  if (!METERS.includes(M)) { toast(t('Backing tracks are in 3/4, 4/4 or 5/4. Change the time signature first.'), 4500); return; }
  if (!sc.chords.some((c) => c.root >= 0)) { toast(t('There are no chords to play yet: add some with ✎ Edit chords first.'), 4500); return; }
  audioContext(); // start audio during the tap (iOS)
  const edits = {};
  for (const c of sc.chords) edits[Math.round(c.start)] = chordName(c, fifths);
  const start = {
    ...composeLast(), tonic: sc.key.tonic, mode: sc.key.mode, beats: M,
    tempo: Math.max(40, Math.min(240, Math.round(sc.tempo))), bars: Math.min(128, sc.measures),
  };
  start.feel = start.feel || 'pop';
  const spec = await askCompose(start, { heading: t('Backing track from your chords'), action: t('Make it') });
  if (!spec) return;
  // A new key moves the chords with it; a new meter keeps each chord in its bar.
  let moved = remapEdits(edits, M, specBeats(spec));
  const shift = spec.tonic - sc.key.tonic;
  if (shift) moved = Object.fromEntries(Object.entries(moved).map(([b, n]) => [b, transposeName(n, shift, jamScore(spec).key.fifths)]));
  await makeJam({ ...spec, edits: moved }, { title: t('{title} (backing track)', { title: title() }) });
  if ((sc.repeats || []).length) toast(t('Made the backing track. Repeat signs aren’t played in backing tracks, so it runs straight through.'), 5000);
}
$('to-backing-btn').addEventListener('click', backingFromScore);

/** A copy of a transcribed recording that can be edited freely (bars, notes, chords). */
async function makeComposition() {
  const sc = state.score;
  if (!sc || state.settings.jam || state.settings.shared) return;
  transport.halt();
  const settings = { ...DEFAULT_OPTIONS, chordEdits: {}, shared: packScore(sc), origin: 'recording' };
  await openSharedScore({ title: t('{title} (composition)', { title: title() }), settings, save: true });
  toast(t('Made an editable copy. Your recording is still in the Library as it was.'), 4000);
}
$('make-comp').addEventListener('click', makeComposition);

// ---------- Bars mode: select bars, then delete, keep or insert ----------

let barsMode = false;
let barSel = null; // {a, z}: selected bars (0-based, inclusive)

/** What bar editing a take allows: 'recording' (trim only), 'edit' (anything), or null. */
function barsKind() {
  if (!state.score) return null;
  if (state.settings.jam && state.settings.overdub) return null; // a recorded melody is tied to the track's bars
  if (state.settings.shared || (state.settings.jam && isCompose(state.settings.jam))) return 'edit';
  if (state.settings.jam) return null; // standard progressions: bars are set with Change…
  return 'recording';
}

function setBarsMode(on) {
  on = on && !!barsKind();
  if (on && barOne) setBarOneMode(false);
  if (on) { setEditing(false); setChordEditing(false); if (transport.loop.on) transport.toggleLoop(); }
  barsMode = on;
  barSel = null;
  $('bars-btn').setAttribute('aria-pressed', on);
  $('bars-btn').classList.toggle('primary', on);
  document.body.classList.toggle('bars-mode', on);
  renderBarActions();
}

function renderBarActions() {
  $('bars-btn').hidden = !barsKind();
  $('bar-actions').hidden = !barsMode;
  follower.setSelection(barsMode && barSel ? [barSel.a, barSel.z] : null);
  if (!barsMode) return;
  const sc = state.score, kind = barsKind(), last = sc.measures - 1;
  const sel = barSel, whole = sel && sel.a === 0 && sel.z === last;
  $('bar-sel-text').textContent = !sel ? t('Tap a bar to select it, then tap more bars, on any line, to stretch the selection.')
    : barsMsg(sel.a, sel.z, N_('Bar {bar} selected'), N_('Bars {from}–{to} selected'));
  for (const id of ['bars-delete', 'bars-keep', 'bars-before', 'bars-after']) $(id).disabled = !sel;
  $('bars-delete').disabled = !sel || whole;
  $('bars-keep').disabled = !sel || whole;
  $('bars-before').hidden = $('bars-after').hidden = kind !== 'edit';
  $('bars-delete').title = kind === 'recording' && sel && sel.a > 0 && sel.z < last
    ? t('Bars in the middle of a recording are deleted from an editable copy') : t('Remove the selected bars');
}

/**
 * A tap on the score in Bars mode. The first tap selects a bar; a tap outside
 * the selection stretches it to that bar, so a range can grow across lines
 * (scrolling in between). A tap inside a range starts again from that bar, and
 * a tap on the only selected bar clears it.
 */
function tapBar(bar) {
  if (!barSel) barSel = { a: bar, z: bar };
  else if (bar < barSel.a) barSel = { a: bar, z: barSel.z };
  else if (bar > barSel.z) barSel = { a: barSel.a, z: bar };
  else if (barSel.a === barSel.z) barSel = null;
  else barSel = { a: bar, z: bar };
  renderBarActions();
}

/** Trim a recording's score to bars a..z (bars counted in the current score). */
function trimRecording(a, z) {
  const sc = state.score;
  state.settings.endBar = z + 1;
  if (a > 0) setStartOffset(sc.startOffset + a); // also shortens endBar by a
  else setEndBar(z + 1);
}

/** A message about bar a, or bars a–z (0-based): `one` has {bar}, `many` {from} and {to}. */
function barsMsg(a, z, one, many) {
  return a === z ? t(one, { bar: a + 1 }) : t(many, { from: a + 1, to: z + 1 });
}

function barsChanged(msg) {
  barSel = null;
  renderBarActions();
  toast(msg, 3000);
}

$('bars-btn').addEventListener('click', () => setBarsMode(!barsMode));
$('bars-done').addEventListener('click', () => setBarsMode(false));

$('bars-delete').addEventListener('click', async () => {
  if (!barSel) return;
  const { a, z } = barSel, sc = state.score, last = sc.measures - 1;
  const deleted = barsMsg(a, z, N_('Bar {bar} deleted.'), N_('Bars {from}–{to} deleted.'));
  if (state.settings.shared) { updateComposition(deleteBars(sc, a, z)); barsChanged(deleted); return; }
  if (state.settings.jam) { barsChanged(deleted); makeJam(deleteSpecBars(jamSpec(), sc.beatsPerBar, a, z), { keep: true }); return; }
  if (a === 0) { trimRecording(z + 1, last); barsChanged(barsMsg(a, z, N_('Bar {bar} trimmed from the start.'), N_('Bars {from}–{to} trimmed from the start.'))); return; }
  if (z === last) { trimRecording(0, a - 1); barsChanged(barsMsg(a, z, N_('Bar {bar} trimmed from the end.'), N_('Bars {from}–{to} trimmed from the end.'))); return; }
  const how = await askCut(a, z);
  if (how === 'cut') { await cutRecording(a, z); return; }
  if (how !== 'comp') return;
  await makeComposition();
  updateComposition(deleteBars(state.score, a, z));
  setBarsMode(true);
  barsChanged(barsMsg(a, z, N_('Bar {bar} deleted from the composition.'), N_('Bars {from}–{to} deleted from the composition.')));
});
$('bars-keep').addEventListener('click', () => {
  if (!barSel) return;
  const { a, z } = barSel, sc = state.score;
  const msg = barsMsg(a, z, N_('Kept bar {bar}.'), N_('Kept bars {from}–{to}.'));
  if (state.settings.shared) { updateComposition(keepBars(sc, a, z)); barsChanged(msg); return; }
  if (state.settings.jam) {
    let spec = jamSpec();
    if (z < sc.measures - 1) spec = deleteSpecBars(spec, sc.beatsPerBar, z + 1, sc.measures - 1);
    if (a > 0) spec = deleteSpecBars(spec, sc.beatsPerBar, 0, a - 1);
    barsChanged(msg); makeJam(spec, { keep: true }); return;
  }
  trimRecording(a, z);
  barsChanged(msg);
});
function insertBar(at, msg) {
  const sc = state.score;
  if (state.settings.shared) { updateComposition(insertBars(sc, at)); barsChanged(msg); return; }
  if (state.settings.jam) { barsChanged(msg); makeJam(insertSpecBars(jamSpec(), sc.beatsPerBar, at), { keep: true }); }
}
$('bars-before').addEventListener('click', () => barSel && insertBar(barSel.a, t('Empty bar added before bar {bar}.', { bar: barSel.a + 1 })));
$('bars-after').addEventListener('click', () => barSel && insertBar(barSel.z + 1, t('Empty bar added after bar {bar}.', { bar: barSel.z + 1 })));

$('tabs-on-s').addEventListener('change', () => { $('tabs-on').checked = $('tabs-on-s').checked; $('tabs-on').dispatchEvent(new Event('change')); });

/** Only the fields a backing-track recipe may have, within sensible limits. */
function cleanSpec(s) {
  const int = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  const progression = typeof s.progression === 'string' && Object.hasOwn(PROGRESSION_BY_ID, s.progression) ? s.progression : null;
  const edits = {};
  for (const [b, name] of Object.entries(s.edits && typeof s.edits === 'object' ? s.edits : {})) {
    if (/^\d+$/.test(b) && typeof name === 'string' && name.length <= 12 && parseChord(name)) edits[b] = name;
  }
  const spec = {
    progression, tonic: int(s.tonic, 0, 11, 0), tempo: int(s.tempo, 40, 240, 100), bars: int(s.bars, 1, 128, 8),
    drums: s.drums !== false, bass: s.bass !== false, chords: s.chords !== false, countIn: s.countIn !== false,
    seed: int(s.seed, 0, 1e9, 1), edits,
    beats: [3, 5].includes(s.beats) ? s.beats : 4,
    voice: typeof s.voice === 'string' && Object.hasOwn(VOICE_LABELS, s.voice) ? s.voice : 'auto',
    spice: int(s.spice, 0, 2, 0),
    bassStyle: s.bassStyle === 'steady' ? 'steady' : 'varied',
  };
  if (!progression) Object.assign(spec, { mode: s.mode === 'minor' ? 'minor' : 'major', feel: typeof s.feel === 'string' && Object.hasOwn(FEELS, s.feel) ? s.feel : 'pop' });
  if (!spec.drums && !spec.bass && !spec.chords) spec.chords = true;
  return spec;
}

/** Open a share link from the address bar, then tidy the address. */
async function openShareLink() {
  const hash = location.hash;
  let data;
  try { data = await readShare(hash); } catch (err) {
    history.replaceState(null, '', location.pathname + location.search);
    toast(t('Couldn’t open that link: {error}', { error: err.message || err }), 4500);
    return;
  }
  if (!data) return;
  history.replaceState(null, '', location.pathname + location.search);
  const id = await shareId(hash);
  const title = typeof data.t === 'string' ? data.t.slice(0, 120) : '';
  const existing = await getTake(id).catch(() => null);
  if (existing) { // opened before: keep any changes made since
    loadBlob(existing.audio, { title: existing.title, settings: existing.settings, id, created: existing.created, melodyBlob: existing.melodyAudio });
    return;
  }
  if (data.k === 'score') {
    const settings = { ...DEFAULT_OPTIONS, chordEdits: {}, shared: data.s };
    try { unpackScore(data.s); } catch { toast(t('That link is damaged.'), 4000); return; }
    await openSharedScore({ title, settings, id, save: true });
  } else {
    const spec = cleanSpec(data.spec || {});
    busy(true, t('Making the backing track…'));
    let blob;
    setPlaybackA4(a4());
    try { blob = await renderBacking(jamScore(spec), spec); } catch (err) {
      busy(false); toast(t('Could not make the backing track: {error}', { error: err.message || err }), 4000); return;
    }
    busy(false);
    const settings = { ...DEFAULT_OPTIONS, melody: false, chordEdits: {}, jam: spec };
    const melody = sharedMelody(data.m, spec);
    if (melody) settings.overdub = melody;
    await openJam(blob, { settings, id, title: title || jamTitle(spec), save: true });
  }
  await flushSave(); // keep it even if the page is closed straight away
  toast(t('Opened a shared score. It’s in your Library now.'), 3500);
}

$('share-btn').addEventListener('click', async () => {
  const sc = state.score;
  if (!sc) return;
  let payload, what;
  if (state.settings.jam) {
    payload = { k: 'jam', t: title(), spec: jamSpec() };
    what = t('The chords and the groove: whoever opens it gets the same backing track.');
    if (sc.notes.length) {
      payload.m = { i: sc.instrument, n: packScore(sc).n };
      what = t('The chords, the groove and your melody (as notes): whoever opens it gets the same backing track with your melody written in. Your recording stays on this device.');
    }
  } else {
    payload = { k: 'score', t: title(), s: packScore(sc) };
    const added = (sc.parts || []).filter((p) => p.notes.length).map((p) => t(p.label).toLocaleLowerCase(currentLang())).join(', ');
    what = !added ? (sc.notes.length ? t('The chords and the melody, ready to play, print or export. Your recordings stay on this device.') : t('The chords, ready to play, print or export. Your recordings stay on this device.'))
      : sc.notes.length ? t('The chords, the melody and the {part} melody you added (as notes, on its own staff), ready to play, print or export. Your recordings stay on this device.', { part: added })
      : t('The chords and the {part} melody you added (as notes, on its own staff), ready to play, print or export. Your recordings stay on this device.', { part: added });
  }
  const url = await shareUrl(payload);
  $('share-url').value = url;
  $('share-what').textContent = what + (url.length > 6000 ? ` ${t('(It’s a long link: some apps may cut it short, so email works best.)')}` : '');
  $('share-native').hidden = !navigator.share;
  $('share-dlg').showModal();
  $('share-url').select();
});
$('share-copy').addEventListener('click', async () => {
  const input = $('share-url');
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
  $('share-copy').textContent = t('Copied ✓');
  setTimeout(() => ($('share-copy').textContent = t('Copy link')), 1800);
});
$('share-native').addEventListener('click', () => {
  navigator.share({ title: title(), text: t('{title} — on Riff Score', { title: title() }), url: $('share-url').value }).catch(() => {});
});
window.addEventListener('hashchange', openShareLink);
openShareLink();

// After a change of language, open the take that was open.
{
  const id = sessionStorage.getItem(REOPEN_KEY);
  sessionStorage.removeItem(REOPEN_KEY);
  if (id && !location.hash) {
    getTake(id).then((take) => {
      if (take) loadBlob(take.audio, { title: take.title, settings: take.settings, id: take.id, created: take.created, melodyBlob: take.melodyAudio });
    }).catch(() => {});
  }
}

// ---------- Note editor ----------

function setEditing(on) {
  if (on && barsMode) setBarsMode(false);
  if (on && barOne) setBarOneMode(false);
  if (on && chordEditing) setChordEditing(false);
  if (on === editor.active) return;
  if (on) {
    transport.pause();
    if (!state.settings.melody && !state.settings.jam) { state.settings.melody = true; retranscribe(); }
  }
  editor.setActive(on);
  $('edit-btn').setAttribute('aria-pressed', on);
  $('edit-btn').classList.toggle('primary', on);
  $('palette').hidden = !on;
  document.body.classList.toggle('editing', on);
  $('score-tip').textContent = on
    ? t('Drag a note to move it · drag a length from the palette onto the staff (or tap the staff) to add')
    : t('Tap a bar to play from there · tap a chord to change it');
  drawScore();
}

$('edit-btn').addEventListener('click', () => setEditing(!editor.active));
$('pal-done').addEventListener('click', () => setEditing(false));

const EPS = 1e-6;
for (const L of LENGTHS) {
  const b = document.createElement('button');
  b.className = 'pal-btn pal-len';
  b.dataset.beats = L.beats;
  b.title = t('{length}: drag onto the staff to add, or pick and tap the staff', { length: t(L.label) });
  b.setAttribute('aria-label', t(L.label));
  b.innerHTML = noteIcon(L.type);
  $('pal-lengths').append(b);
}

function updatePalette() {
  if (!$('palette') || !state.score) return;
  const n = editor.selected != null ? state.score.notes[editor.selected] : null;
  // With a note selected, highlight its length; otherwise the armed length.
  let base = editor.length, dotted = editor.dotted;
  if (n) {
    dotted = [6, 3, 1.5, 0.75, 0.375].some((v) => Math.abs(n.dur - v) < EPS);
    base = dotted ? n.dur / 1.5 : n.dur;
  }
  document.querySelectorAll('.pal-len').forEach((b) => b.classList.toggle('on', Math.abs(Number(b.dataset.beats) - base) < EPS));
  $('pal-dot').setAttribute('aria-pressed', dotted);
  $('pal-dot').classList.toggle('on', dotted);
  for (const b of document.querySelectorAll('[data-acc]')) b.disabled = !n;
  $('pal-del').disabled = !n;
  $('pal-undo').disabled = !editor.undoStack.length;
  $('pal-redo').disabled = !editor.redoStack.length;
  $('pal-revert').disabled = !Array.isArray(state.settings.notes) || !!state.settings.shared;
  if (n) {
    const sc = state.score, M = sc.beatsPerBar;
    const name = spellNote(n.midi + (sc.transpose || 0), sc.key.fifths);
    $('pal-info').textContent = `${name} · ${t('bar {bar}, beat {beat}', { bar: Math.floor(n.start / M) + 1, beat: num(+((n.start % M) + 1).toFixed(2)) })}`;
  } else {
    $('pal-info').textContent = t('Tap a note to select it, or drag a length onto the staff.');
  }
}

function spellNote(midi, fifths) {
  const p = spell(midi, fifths);
  const acc = p.alter > 0 ? '♯'.repeat(p.alter) : p.alter < 0 ? '♭'.repeat(-p.alter) : '';
  return `${p.alter >= -1 && p.alter <= 1 ? noteLabel(p.step + acc) : p.step + acc}${p.octave}`;
}

// Palette: tap a length to arm it (or change the selected note); drag it onto the staff to add.
let palDrag = null;
$('pal-lengths').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.pal-len');
  if (!b || e.button > 0) return;
  e.preventDefault();
  b.setPointerCapture(e.pointerId);
  palDrag = { b, id: e.pointerId, x0: e.clientX, y0: e.clientY, ghost: null };
});
$('pal-lengths').addEventListener('pointermove', (e) => {
  const d = palDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
    d.ghost = Object.assign(document.createElement('div'), { className: 'drag-ghost', innerHTML: d.b.innerHTML });
    document.body.append(d.ghost);
  }
  d.ghost.style.transform = `translate(${e.clientX - 12}px, ${e.clientY - 34}px)`;
  d.ghost.classList.toggle('over', !!follower.pointAt(e.clientX, e.clientY));
});
function endPalDrag(e, drop) {
  const d = palDrag;
  if (!d || e.pointerId !== d.id) return;
  palDrag = null;
  const beats = Number(d.b.dataset.beats);
  if (d.ghost) {
    d.ghost.remove();
    if (drop) {
      editor.length = beats;
      const added = editor.addAt(e.clientX, e.clientY, beats * (editor.dotted ? 1.5 : 1));
      if (!added) toast(t('Drop the note onto a staff line or space.'));
    }
    return;
  }
  if (!drop) return;
  // A plain tap: arm this length, and apply it to the selected note.
  editor.length = beats;
  if (editor.selected != null) editor.setLength(beats * (editor.dotted ? 1.5 : 1));
  else updatePalette();
}
$('pal-lengths').addEventListener('pointerup', (e) => endPalDrag(e, true));
$('pal-lengths').addEventListener('pointercancel', (e) => endPalDrag(e, false));

$('pal-dot').addEventListener('click', () => editor.toggleDot());
for (const b of document.querySelectorAll('[data-acc]')) {
  b.addEventListener('click', () => {
    const acc = Number(b.dataset.acc);
    if (acc === 0) editor.naturalize();
    else editor.shiftPitch(acc);
  });
}
$('pal-del').addEventListener('click', () => editor.remove());
$('pal-undo').addEventListener('click', () => editor.undo());
$('pal-redo').addEventListener('click', () => editor.redo());
$('pal-revert').addEventListener('click', () => {
  if (confirm(t('Discard your note edits and go back to the detected melody?'))) editor.revert();
});

// ---------- Export ----------

const slug = (s) => (s || 'riff').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'riff';
const title = () => $('title').value.trim() || t('Untitled riff');

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** On phones, offer the share sheet (send to MuseScore, Files, email…); otherwise download. */
async function deliver(name, data, type) {
  const file = new File([data], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: title() }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  download(name, data, type);
}

function exportAs(fmt) {
  const sc = state.score, name = slug(title());
  ping('export');
  if (fmt === 'pdf') {
    const prev = document.title;
    document.title = title();
    window.print();
    setTimeout(() => (document.title = prev), 1000);
  } else if (fmt === 'musicxml') {
    deliver(`${name}.musicxml`, toMusicXML(sc, title(), { tab: tabTuning(sc) }), 'application/vnd.recordare.musicxml+xml');
  } else if (fmt === 'midi') {
    deliver(`${name}.mid`, toMidi(sc, title()), 'audio/midi');
  } else if (fmt === 'audio') {
    exportAudio(name);
  } else if (fmt === 'mp3') {
    askMp3(name);
  } else if (fmt === 'json') {
    const out = { format: 'riffscore', version: 1, title: title(), ...sc, chords: sc.chords.map((c) => ({ ...c, name: chordName(c, sc.key.fifths) })) };
    deliver(`${name}.json`, JSON.stringify(out, null, 2), 'application/json');
  }
}

const AUDIO_EXT = (type) => (/wav/.test(type) ? 'wav' : /mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /mpeg|mp3/.test(type) ? 'mp3' : 'webm');

/** The take's audio; with a melody recorded over it, the two mixed into one WAV file. */
async function exportAudio(name) {
  const od = !state.settings.shared && state.settings.overdub;
  if (!(od && od.audio && state.melodyBlob)) {
    deliver(`${name}.${AUDIO_EXT(state.blob.type)}`, state.blob, state.blob.type || 'audio/webm');
    return;
  }
  busy(true, t('Mixing…'));
  try {
    const mix = await mixdown(state.blob, state.melodyBlob, effStart(od));
    deliver(`${name}.wav`, encodeWav(mix.channels, mix.sampleRate), 'audio/wav');
  } catch (err) {
    toast(t('Could not mix the audio: {error}', { error: err.message || err }), 4000);
  } finally {
    busy(false);
  }
}

/** What Export → Audio gives: the take's audio, or with a recorded melody, the two mixed. */
const mixedMelody = () => {
  const od = !state.settings.shared && state.settings.overdub;
  return od && od.audio && state.melodyBlob ? od : null;
};

const MP3_KEY = 'riffscore.mp3';

/** Export → MP3: pick a quality, then encode (in a worker) and deliver. */
function askMp3(name) {
  const dlg = $('mp3-dlg'), seconds = transport.buffer ? transport.buffer.duration : 0;
  const od = mixedMelody(), last = Number(localStorage.getItem(MP3_KEY)) || 192;
  $('mp3-what').textContent = od ? (state.settings.jam ? t('The backing track and your melody, mixed.') : t('Your recording and the melody you added, mixed.'))
    : state.settings.jam ? t('The backing track.') : t('Your recording.');
  const mb = (k) => (seconds ? ` · ${t('about {size} MB', { size: num1(mp3Size(seconds, k) / 1e6) })}` : '');
  $('mp3-options').innerHTML = MP3_QUALITIES.map((q) => `<label class="check mp3-opt"><input type="radio" name="mp3q" value="${q.kbps}"${q.kbps === last ? ' checked' : ''}> <span><b>${t(q.label)}</b> · ${q.kbps} kbps<small>${t(q.hint)}${mb(q.kbps)}</small></span></label>`).join('');
  $('mp3-go').onclick = (e) => {
    e.preventDefault();
    const kbps = Number(dlg.querySelector('input[name="mp3q"]:checked')?.value) || 192;
    localStorage.setItem(MP3_KEY, String(kbps));
    dlg.close();
    exportMp3(name, kbps);
  };
  $('mp3-cancel').onclick = () => dlg.close();
  dlg.showModal();
}

async function exportMp3(name, kbps) {
  const od = mixedMelody();
  busy(true, od ? t('Mixing…') : t('Making the MP3…'));
  try {
    const { channels, sampleRate } = od ? await mixdown(state.blob, state.melodyBlob, effStart(od)) : await audioChannels(state.blob);
    $('busy-text').textContent = t('Making the MP3…');
    const blob = await encodeMp3(channels, sampleRate, kbps, (p) => { $('busy-text').textContent = `${t('Making the MP3…')} ${Math.round(p * 100)}%`; });
    busy(false);
    await deliver(`${name}.mp3`, blob, 'audio/mpeg');
  } catch (err) {
    noteError('mp3', err);
    toast(t('Could not make the MP3: {error}', { error: err.message || err }), 4500);
  } finally {
    busy(false);
  }
}

/** Track + melody (which starts at track time `start`) as stereo channels at 44.1 kHz, the melody brought to the track's level. */
async function mixdown(trackBlob, melodyBlob, start) {
  const ac = audioContext();
  const [track, melody] = await Promise.all([trackBlob, melodyBlob].map(async (b) => ac.decodeAudioData(await b.arrayBuffer())));
  const RATE = MP3_RATE;
  const rms = (buf) => {
    let e = 0, n = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]) > 1e-3) { e += d[i] * d[i]; n++; } // sound only, not the gaps
    }
    return n ? Math.sqrt(e / n) : 0;
  };
  const gain = Math.max(0.25, Math.min(8, (0.9 * rms(track)) / (rms(melody) || 1)));
  const length = Math.max(track.duration, start + melody.duration);
  const oc = new OfflineAudioContext(2, Math.ceil(length * RATE), RATE);
  const t = oc.createBufferSource();
  t.buffer = track; t.connect(oc.destination); t.start(0);
  const m = oc.createBufferSource(), g = oc.createGain();
  m.buffer = melody; g.gain.value = gain;
  m.connect(g).connect(oc.destination);
  if (start >= 0) m.start(start); else m.start(0, -start);
  const out = await oc.startRendering();
  const chans = [out.getChannelData(0), out.getChannelData(1)];
  finishMix(chans);
  return { channels: chans, sampleRate: RATE };
}

function setMenu(open) {
  $('export-menu').hidden = !open;
  $('export-btn').setAttribute('aria-expanded', open);
}
$('export-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  const od = !state.settings.shared && state.settings.overdub, mixed = !!(od && od.audio && state.melodyBlob);
  $('export-audio-what').textContent = state.settings.jam
    ? (mixed ? t('track and melody mixed') : t('the backing track'))
    : (mixed ? t('recording and melody mixed') : t('the recording'));
  setMenu($('export-menu').hidden);
});
$('export-menu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-export]');
  if (!b) return;
  setMenu(false);
  exportAs(b.dataset.export);
});
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

// ---------- Library (auto-save) ----------

let saveTimer = 0, savePending = false;
function scheduleSave() {
  if (!state.blob || !state.score) return;
  $('save-status').textContent = t('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
  savePending = true;
}

/** Save now if a save is waiting: call before switching to another take. */
async function flushSave() {
  if (!savePending) return;
  clearTimeout(saveTimer);
  await saveNow();
}

async function saveNow() {
  savePending = false;
  const now = Date.now();
  state.id = state.id || (crypto.randomUUID ? crypto.randomUUID() : String(now));
  try {
    await saveTake({
      id: state.id,
      title: title(),
      created: state.created,
      updated: now,
      audio: state.blob,
      ...(state.melodyBlob && state.settings.overdub?.audio ? { melodyAudio: state.melodyBlob } : {}),
      settings: state.settings,
      summary: { tempo: state.score.tempo, key: state.score.key.name, meter: `${state.score.beatsPerBar}/4`, bars: state.score.measures },
    });
    $('save-status').textContent = t('Saved in Library');
  } catch (err) {
    $('save-status').textContent = t('Not saved');
    toast(t('Could not save: {error}', { error: err.message || err }), 4000);
  }
}

async function refreshLibrary() {
  const list = $('library-list');
  list.innerHTML = '';
  let takes = [];
  try { takes = await listTakes(); } catch { /* storage unavailable */ }
  if (!takes.length) {
    list.innerHTML = `<li class="empty">${t('No riffs yet. Everything you record is saved here automatically.')}</li>`;
    return;
  }
  for (const item of takes) {
    const li = document.createElement('li');
    const open = Object.assign(document.createElement('button'), { className: 'lib-open' });
    const name = Object.assign(document.createElement('span'), { className: 'name', textContent: item.title });
    const s = item.summary || {};
    const key = keyFromName(s.key);
    const meta = Object.assign(document.createElement('span'), {
      className: 'meta',
      textContent: `${new Date(item.updated).toLocaleDateString(currentLang())} · ${s.tempo} BPM · ${s.meter} · ${key ? keyLabel(key) : s.key} · ${tn(s.bars, '{n} bar', '{n} bars')}`,
    });
    open.append(name, meta);
    open.onclick = async () => {
      const take = await getTake(item.id);
      loadBlob(take.audio, { title: take.title, settings: take.settings, id: take.id, created: take.created, melodyBlob: take.melodyAudio });
    };
    const del = Object.assign(document.createElement('button'), { className: 'btn small', textContent: t('Delete') });
    del.setAttribute('aria-label', t('Delete {title}', { title: item.title }));
    del.onclick = async () => {
      if (!confirm(t('Delete “{title}”?', { title: item.title }))) return;
      await deleteTake(item.id);
      if (state.id === item.id) state.id = null;
      refreshLibrary();
    };
    li.append(open, del);
    list.append(li);
  }
}

// ---------- Backup, restore, delete ----------

$('lib-export').addEventListener('click', async () => {
  const btn = $('lib-export');
  btn.disabled = true;
  try {
    const { blob, count } = await exportLibrary();
    if (!count) { toast(t('Your library is empty: nothing to back up yet.')); return; }
    await deliver(`riffscore-library-${new Date().toISOString().slice(0, 10)}.zip`, blob, 'application/zip');
    toast(tn(count, 'Backed up {n} riff.', 'Backed up {n} riffs.'));
  } catch (err) {
    toast(t('Backup failed: {error}', { error: err.message || err }), 4000);
  } finally {
    btn.disabled = false;
  }
});

$('lib-import').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const r = await importLibrary(f);
    const parts = [];
    if (r.added) parts.push(t('{n} added', { n: r.added }));
    if (r.updated) parts.push(t('{n} updated', { n: r.updated }));
    if (r.skipped) parts.push(t('{n} already here', { n: r.skipped }));
    toast(t('Restored: {what}.', { what: parts.join(', ') || t('nothing new') }), 3500);
    refreshLibrary();
  } catch (err) {
    toast(t('Couldn’t restore: {error}', { error: err.message || err }), 4500);
  }
});

$('lib-wipe').addEventListener('click', async () => {
  if (!confirm(t('Delete all your riffs, recordings and settings stored on this device? This can’t be undone. (Make a backup first if you want to keep them.)'))) return;
  transport.halt();
  await deleteLibrary().catch(() => {});
  localStorage.clear();
  if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  location.reload();
});

// ---------- PWA ----------

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
