// Melody note editor: select, drag (pitch & time), add from a palette,
// change length/accidental, delete, undo/redo. Edits stay monophonic.

import { LETTERS, keyAlter, spell } from './theory.js';
import { N_ } from './i18n.js';

const SP = 8; // staff space, as in render.js
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const EPS = 1e-6;

/** Diatonic index (C4 = 28) of a sounding MIDI note as written on the staff. */
export function diatonicOf(midi, fifths, transpose = 0) {
  const p = spell(midi + transpose, fifths);
  return 7 * p.octave + LETTERS.indexOf(p.step);
}

/** Sounding MIDI note for a staff position, using the key signature's accidental. */
export function midiAt(d, fifths, transpose = 0) {
  const step = ((d % 7) + 7) % 7, octave = Math.floor(d / 7);
  return (octave + 1) * 12 + NATURAL[step] + keyAlter(LETTERS[step], fifths) - transpose;
}

/**
 * Insert or replace `edited` in a monophonic line: notes it overlaps are trimmed
 * (if they start before it) or removed (if they start inside it).
 * `skip` is the index of the original note being replaced (or -1).
 * Returns {notes, index} with notes sorted and `index` pointing at the edited note.
 */
export function applyEdit(notes, edited, skip, totalBeats) {
  const e = { ...edited };
  e.start = Math.max(0, e.start);
  e.dur = Math.max(0.25, Math.min(e.dur, totalBeats - e.start));
  const s = e.start, end = e.start + e.dur;
  const out = [];
  notes.forEach((n, i) => {
    if (i === skip) return;
    const ns = n.start, ne = n.start + n.dur;
    if (ns < s - EPS && ne > s + EPS) out.push({ ...n, dur: s - ns }); // trim the one ringing into it
    else if (ns >= s - EPS && ns < end - EPS) { /* overwritten */ }
    else out.push({ ...n });
  });
  out.push(e);
  out.sort((a, b) => a.start - b.start);
  return { notes: out, index: out.indexOf(e) };
}

export const LENGTHS = [
  { beats: 4, type: 'whole', label: N_('Whole note') },
  { beats: 2, type: 'half', label: N_('Half note') },
  { beats: 1, type: 'quarter', label: N_('Quarter note') },
  { beats: 0.5, type: 'eighth', label: N_('Eighth note') },
  { beats: 0.25, type: '16th', label: N_('Sixteenth note') },
];

/** Small SVG icon for a note length (palette buttons and drag ghost). */
export function noteIcon(type) {
  const hollow = type === 'whole' || type === 'half';
  const stem = type !== 'whole';
  const flags = type === 'eighth' ? 1 : type === '16th' ? 2 : 0;
  let s = `<svg viewBox="0 0 24 32" width="20" height="28" aria-hidden="true">` +
    `<ellipse cx="9" cy="24" rx="5.6" ry="4" transform="rotate(-20 9 24)" fill="${hollow ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="${hollow ? 1.8 : 1}"/>`;
  if (stem) s += `<line x1="14" y1="23" x2="14" y2="3" stroke="currentColor" stroke-width="1.5"/>`;
  for (let f = 0; f < flags; f++) s += `<path d="M14 ${3 + f * 6} c1 5 8 6 6 13" fill="none" stroke="currentColor" stroke-width="1.6"/>`;
  return s + '</svg>';
}

export class NoteEditor {
  /**
   * @param {object} o
   * @param {HTMLElement} o.container  element holding the score SVG
   * @param {import('./follow.js').ScoreFollower} o.follower
   * @param {() => object} o.getScore
   * @param {() => (object[]|null)} o.getEdits   the saved hand-edited melody (or null)
   * @param {() => number} o.getGrid              steps per beat
   * @param {(notes: object[]) => void} o.onPreview  show notes without saving (during a drag)
   * @param {(notes: object[]|null) => void} o.onCommit  save notes (null = back to detected)
   * @param {(midi: number) => void} o.onSound
   * @param {() => void} o.onChange               selection/history changed (refresh palette)
   */
  constructor(o) {
    Object.assign(this, o);
    this.active = false;
    this.selected = null;
    this.length = 1; // armed note length in beats (undotted)
    this.dotted = false;
    this.undoStack = [];
    this.redoStack = [];
    this.drag = null;
    this.tap = null;

    const c = this.container;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', () => this.cancelDrag());
    document.addEventListener('keydown', (e) => this.onKey(e));
  }

  get score() { return this.getScore(); }
  get notes() { return this.score.notes; }
  get total() { return this.score.measures * this.score.beatsPerBar; }
  get armedBeats() { return this.length * (this.dotted ? 1.5 : 1); }

  setActive(on) {
    this.active = on;
    this.container.classList.toggle('editing', on);
    if (!on) this.select(null);
    this.onChange();
  }

  // ---- selection
  select(i) {
    this.selected = i;
    this.container.querySelectorAll('.n.sel').forEach((g) => g.classList.remove('sel'));
    if (i != null) this.container.querySelectorAll(`.n[data-i="${i}"]`).forEach((g) => g.classList.add('sel'));
    this.onChange();
  }

  selectedNote() { return this.selected != null ? this.notes[this.selected] : null; }

  // ---- geometry
  /** Beat (snapped) and staff position under a screen point, or null. */
  locate(clientX, clientY, step = this.snapStep()) {
    const p = this.follower.pointAt(clientX, clientY);
    if (!p) return null;
    const { box, x, y } = p, M = this.score.beatsPerBar;
    const frac = Math.max(0, Math.min(0.9999, (x - box.x) / box.w));
    const raw = box.m * M + frac * M;
    const beat = Math.min(this.total - step, Math.max(0, Math.floor(raw / step + EPS) * step)); // the grid cell under the pointer
    const refBottom = this.score.clef === 'bass' ? 18 : 30;
    const d = refBottom + Math.round((box.top + 4 * SP - y) / (SP / 2));
    return { beat, raw, d: Math.max(refBottom - 12, Math.min(refBottom + 20, d)), y };
  }

  /** Snap to the rhythm grid, or finer if the note length needs it (16ths, dotted 8ths). */
  snapStep(len = this.armedBeats) {
    const unit = [1, 0.5, 0.25].find((u) => Math.abs(len / u - Math.round(len / u)) < EPS) || 0.25;
    return Math.min(1 / this.getGrid(), unit);
  }

  // ---- history
  commit(notes, selectIndex = null) {
    this.undoStack.push(this.getEdits());
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    this.selected = selectIndex;
    this.onCommit(notes);
    this.onChange();
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.getEdits());
    this.selected = null;
    this.onCommit(this.undoStack.pop());
    this.onChange();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.getEdits());
    this.selected = null;
    this.onCommit(this.redoStack.pop());
    this.onChange();
  }

  revert() {
    if (!this.getEdits()) return;
    this.commit(null);
  }

  // ---- operations
  /** Replace note i with `changes` (or add a note when i is -1). */
  update(i, changes) {
    const base = i >= 0 ? this.notes[i] : {};
    const res = applyEdit(this.notes, { ...base, ...changes }, i, this.total);
    this.commit(res.notes, res.index);
    return res;
  }

  addAt(clientX, clientY, beats = this.armedBeats) {
    const loc = this.locate(clientX, clientY, this.snapStep(beats));
    if (!loc) return false;
    const { fifths } = this.score.key, tr = this.score.transpose || 0;
    const midi = midiAt(loc.d, fifths, tr);
    this.update(-1, { start: loc.beat, dur: beats, midi });
    this.onSound(midi);
    return true;
  }

  setLength(beats) {
    const n = this.selectedNote();
    if (n) this.update(this.selected, { dur: beats });
  }

  toggleDot() {
    this.dotted = !this.dotted;
    const n = this.selectedNote();
    if (n) {
      const dotted = [6, 3, 1.5, 0.75, 0.375].some((v) => Math.abs(n.dur - v) < EPS);
      this.update(this.selected, { dur: dotted ? n.dur / 1.5 : n.dur * 1.5 });
    } else this.onChange();
  }

  shiftPitch(semitones) {
    const n = this.selectedNote();
    if (!n) return;
    const midi = Math.max(21, Math.min(108, n.midi + semitones));
    this.update(this.selected, { midi });
    this.onSound(midi);
  }

  /** Move the selected note up/down by staff steps (diatonic). */
  stepPitch(steps) {
    const n = this.selectedNote();
    if (!n) return;
    const { fifths } = this.score.key, tr = this.score.transpose || 0;
    const midi = midiAt(diatonicOf(n.midi, fifths, tr) + steps, fifths, tr);
    this.update(this.selected, { midi });
    this.onSound(midi);
  }

  naturalize() {
    const n = this.selectedNote();
    if (!n) return;
    const tr = this.score.transpose || 0;
    const p = spell(n.midi + tr, this.score.key.fifths);
    const midi = (p.octave + 1) * 12 + NATURAL[LETTERS.indexOf(p.step)] - tr;
    if (midi !== n.midi) { this.update(this.selected, { midi }); this.onSound(midi); }
  }

  moveBy(beats) {
    const n = this.selectedNote();
    if (!n) return;
    this.update(this.selected, { start: Math.max(0, Math.min(this.total - n.dur, n.start + beats)) });
  }

  remove() {
    if (this.selected == null) return;
    const notes = this.notes.filter((_, i) => i !== this.selected);
    this.commit(notes, null);
  }

  // ---- pointer handling on the score
  onDown(e) {
    if (!this.active || e.button > 0 || e.target.closest('.chord')) return;
    const g = e.target.closest('.n[data-i]');
    if (g) {
      const i = Number(g.dataset.i), n = this.notes[i];
      const loc = this.locate(e.clientX, e.clientY, 0.25);
      if (!n || !loc) return;
      e.preventDefault();
      this.select(i);
      const { fifths } = this.score.key, tr = this.score.transpose || 0;
      this.drag = {
        i, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, orig: { ...n },
        d0: diatonicOf(n.midi, fifths, tr), y0svg: loc.y, grab: loc.raw - n.start, last: null, lastMidi: n.midi,
      };
      this.container.setPointerCapture(e.pointerId);
      return;
    }
    this.tap = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }

  onMove(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    d.moved = true;
    const step = this.snapStep(d.orig.dur);
    const p = this.follower.pointAt(e.clientX, e.clientY);
    if (!p) return;
    const M = this.score.beatsPerBar;
    const frac = Math.max(0, Math.min(0.9999, (p.x - p.box.x) / p.box.w));
    const raw = p.box.m * M + frac * M - d.grab;
    const start = Math.max(0, Math.min(this.total - Math.min(d.orig.dur, step), Math.round(raw / step) * step));
    const steps = Math.round((d.y0svg - p.y) / (SP / 2));
    const { fifths } = this.score.key, tr = this.score.transpose || 0;
    // Pointer moved to another system: measure pitch from that staff instead.
    const home = this.follower.boxes.find((b) => b.m === Math.floor(d.orig.start / M));
    const sameLine = !home || Math.abs(p.box.top - home.top) < 1;
    const dNew = sameLine ? d.d0 + steps : (this.score.clef === 'bass' ? 18 : 30) + Math.round((p.box.top + 4 * SP - p.y) / (SP / 2));
    const midi = dNew === d.d0 ? d.orig.midi : midiAt(dNew, fifths, tr);
    const key = `${start}:${midi}`;
    if (key === d.last) return;
    d.last = key;
    const res = applyEdit(this.notes.map((n, i) => (i === d.i ? d.orig : n)), { ...d.orig, start, midi }, d.i, this.total);
    d.preview = res;
    if (midi !== d.lastMidi) { d.lastMidi = midi; this.onSound(midi); }
    cancelAnimationFrame(d.raf);
    d.raf = requestAnimationFrame(() => {
      this.selected = res.index;
      this.onPreview(res.notes);
    });
  }

  onUp(e) {
    const d = this.drag;
    if (d && e.pointerId === d.id) {
      this.drag = null;
      cancelAnimationFrame(d.raf);
      if (d.moved && d.preview) this.commit(d.preview.notes, d.preview.index);
      else if (!d.moved) this.onSound(d.orig.midi);
      return;
    }
    const t = this.tap;
    this.tap = null;
    if (!this.active || !t || e.pointerId !== t.id || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8) return;
    if (e.target.closest('.chord')) return;
    if (this.selected != null) { this.select(null); return; }
    this.addAt(e.clientX, e.clientY);
  }

  cancelDrag() {
    const d = this.drag;
    this.drag = null;
    this.tap = null;
    if (d && d.moved) { cancelAnimationFrame(d.raf); this.onCommit(this.getEdits()); }
  }

  onKey(e) {
    if (!this.active || e.target.closest('input, select, textarea, dialog')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
    if (this.selected == null) return;
    const step = this.snapStep(this.selectedNote().dur);
    const actions = {
      ArrowUp: () => (e.shiftKey ? this.shiftPitch(12) : this.stepPitch(1)),
      ArrowDown: () => (e.shiftKey ? this.shiftPitch(-12) : this.stepPitch(-1)),
      ArrowLeft: () => this.moveBy(-step),
      ArrowRight: () => this.moveBy(step),
      Delete: () => this.remove(),
      Backspace: () => this.remove(),
      Escape: () => this.select(null),
    };
    if (actions[e.key]) { e.preventDefault(); actions[e.key](); }
  }
}
