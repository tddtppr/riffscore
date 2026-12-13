// One playback bar for both the original recording and the transcription:
// play/pause, seek, loop a range of bars, and follow along on the score.

import { playScore } from './audio.js';
import { chordName } from './theory.js';
import { guitarShape, diagramSvg } from './guitar.js';

const $ = (id) => document.getElementById(id);
const fmt = (t) => {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class Transport {
  /**
   * @param {{player: HTMLAudioElement, follower: import('./follow.js').ScoreFollower,
   *   getMix: () => {melody:boolean, chords:boolean, sound:string}, showDiagrams: () => boolean,
   *   toast: (msg:string) => void}} o
   */
  constructor({ player, follower, getMix, showDiagrams, toast, onMakeRepeat, onLoopUi }) {
    Object.assign(this, { player, follower, getMix, showDiagrams, toast, onMakeRepeat, onLoopUi });
    this.passes = new Map(); // repeat end bar → passes already played
    this.nextStop = null; // {beat, rep?}: where playback next has to jump back or stop
    this.source = localStorage.getItem('riffscore.source') === 'synth' ? 'synth' : 'audio';
    this.score = null;
    this.playing = false;
    this.synth = null;
    this.token = 0;
    this.cursor = 0; // beat position while paused
    this.loop = { on: false, start: 0, end: 0, awaitEnd: false }; // bars, inclusive
    this.raf = 0;
    this.dragging = false;
    this.chordKey = null;
    this.companion = null; // {el, start}: a melody recorded over a backing track, played along with it

    $('tp-play').addEventListener('click', () => this.toggle());
    document.querySelectorAll('#tp-source button').forEach((b) =>
      b.addEventListener('click', () => this.setSource(b.dataset.src)));
    $('tp-loop').addEventListener('click', () => this.toggleLoop());
    const setRange = () => {
      const n = this.score ? this.score.measures : 1;
      let a = Math.round(Number($('loop-from').value)) || 1, z = Math.round(Number($('loop-to').value)) || a;
      a = Math.max(1, Math.min(n, a)); z = Math.max(1, Math.min(n, z));
      this.setLoop(Math.min(a, z) - 1, Math.max(a, z) - 1);
    };
    $('loop-from').addEventListener('change', setRange);
    $('loop-to').addEventListener('change', setRange);
    $('loop-all').addEventListener('click', () => this.setLoop(0, this.score.measures - 1));
    $('loop-repeat').addEventListener('click', () => this.onMakeRepeat && this.onMakeRepeat(this.loop.start, this.loop.end));
    const seek = $('tp-seek');
    seek.addEventListener('input', () => { this.dragging = true; this.showTime(Number(seek.value)); });
    seek.addEventListener('change', () => { this.dragging = false; this.seek(Number(seek.value)); });
    player.addEventListener('ended', () => { if (this.playing && this.source === 'audio') this.ended(); });
    player.addEventListener('pause', () => {
      // Paused from outside (e.g. OS media controls)
      if (this.playing && this.source === 'audio' && !this.halting) { this.cursor = this.currentBeat(); this.halt(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || !this.score || $('transport').hidden) return;
      if (e.target.closest('input, select, textarea, button, dialog')) return;
      e.preventDefault();
      this.toggle();
    });
    this.ui();
  }

  get M() { return this.score.beatsPerBar; }
  get total() { return this.score.measures * this.M; }

  /** New or re-transcribed score. Call after it has been rendered. */
  setScore(score) {
    this.halt();
    this.score = score;
    this.cursor = Math.min(this.cursor, this.total);
    if (this.loop.on) {
      const last = score.measures - 1;
      this.loop.start = Math.min(this.loop.start, last);
      this.loop.end = Math.min(this.loop.end, last);
    }
    $('tp-seek').max = this.total;
    this.chordKey = null;
    this.passes.clear();
    this.afterRedraw();
  }

  /** Swap in a score with the same timing (chord edits) without stopping playback. */
  swapScore(score) {
    this.score = score;
    this.chordKey = null;
    this.afterRedraw();
  }

  /** Re-apply overlays after the score SVG was redrawn (resize, diagram toggle…). */
  afterRedraw() {
    if (!this.score) return;
    this.follower.setLoop(this.loop.on ? [this.loop.start, this.loop.end] : null);
    const b = this.currentBeat();
    if (this.playing || b > 0) this.follower.update(b);
    this.chordKey = null;
    this.showTime(b);
  }

  /**
   * A second recording that plays along with the main one (a melody recorded
   * over a backing track). `start` is the main recording's time at its first sample.
   */
  setCompanion(el, start = 0) {
    if (this.companion && this.companion.el !== el) this.companion.el.pause();
    this.companion = el ? { el, start } : null;
    if (this.playing && this.source === 'audio') this.syncCompanion(true);
  }

  /** Keep the companion in step with the main recording (re-seek if it drifts). */
  syncCompanion(force = false) {
    const c = this.companion;
    if (!c) return;
    const want = this.player.currentTime - c.start;
    const on = this.playing && this.source === 'audio' && !this.player.paused && want >= 0 && (!c.el.duration || want < c.el.duration);
    if (!on) { if (!c.el.paused) c.el.pause(); return; }
    if (force || Math.abs(c.el.currentTime - want) > 0.06) c.el.currentTime = want;
    if (c.el.paused) c.el.play().catch(() => {});
  }

  // --- time mapping (recording time ⇄ score beats)
  beatToTime(b) {
    const bt = this.score.beatTimes;
    if (!bt || bt.length < 2) return b * (60 / this.score.tempo);
    const i = Math.max(0, Math.min(bt.length - 2, Math.floor(b)));
    return bt[i] + (b - i) * (bt[i + 1] - bt[i]);
  }

  timeToBeat(t) {
    const bt = this.score.beatTimes;
    if (!bt || bt.length < 2) return t / (60 / this.score.tempo);
    if (t < bt[0]) return (t - bt[0]) / (bt[1] - bt[0]);
    let lo = 0, hi = bt.length - 1;
    if (t >= bt[hi]) return hi + (t - bt[hi]) / (bt[hi] - bt[hi - 1]);
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bt[mid] <= t) lo = mid; else hi = mid; }
    return lo + (t - bt[lo]) / (bt[lo + 1] - bt[lo]);
  }

  currentBeat() {
    if (!this.playing) return this.cursor;
    if (this.source === 'audio') return this.timeToBeat(this.player.currentTime);
    return this.synth ? this.synth.position() : this.cursor;
  }

  range() {
    return this.loop.on
      ? { start: this.loop.start * this.M, end: (this.loop.end + 1) * this.M }
      : { start: 0, end: this.total };
  }

  /** The next place after `from` where playback jumps back (a repeat) or stops. */
  stopPoint(from) {
    const end = this.range().end;
    let best = { beat: end };
    if (this.loop.on) return best; // a loop ignores repeat signs
    for (const r of this.score.repeats || []) {
      const e = (r.end + 1) * this.M;
      if (e > from + 1e-6 && e <= best.beat && (this.passes.get(r.end) || 0) < r.times - 1) best = { beat: e, rep: r };
    }
    return best;
  }

  // --- control
  toggle() { if (this.playing) this.pause(); else this.play(); }

  async play(from = this.cursor) {
    if (!this.score) return;
    const { start, end } = this.range();
    if (from < start || from >= end - 0.05) from = start;
    this.cursor = from;
    this.playing = true;
    this.nextStop = this.stopPoint(from);
    const token = ++this.token;
    this.ui();
    if (this.source === 'audio') {
      const p = this.player;
      if (p.readyState < 1) await new Promise((r) => p.addEventListener('loadedmetadata', r, { once: true }));
      if (token !== this.token) return;
      // A backing track's count-in plays when you start from the top.
      const countIn = from === 0 && this.score.jam && this.score.jam.lead;
      p.currentTime = countIn ? 0 : Math.max(0, this.beatToTime(from));
      try { await p.play(); } catch { this.halt(); return; }
      if (token !== this.token) return;
      this.syncCompanion(true);
    } else {
      const mix = this.getMix();
      if (!mix.melody && !mix.chords) { this.toast('Turn on Melody or Chords to hear the transcription.'); this.halt(); return; }
      $('tp-play').classList.add('loading');
      const h = await playScore(this.score, {
        ...mix, from, to: this.nextStop.beat,
        onFallback: () => this.toast('Could not load instrument sounds, using the simple synth.'),
        onEnd: () => { if (this.synth === h) this.ended(); },
      });
      $('tp-play').classList.remove('loading');
      if (token !== this.token || !this.playing) { h.stop(); return; }
      this.synth = h;
    }
    cancelAnimationFrame(this.raf);
    this.frame();
  }

  pause() {
    if (!this.playing) return;
    this.cursor = this.currentBeat();
    this.halt();
  }

  /** Stop all sound, keep the cursor. */
  halt() {
    this.playing = false;
    this.token++;
    cancelAnimationFrame(this.raf);
    if (this.synth) { const h = this.synth; this.synth = null; h.stop(); }
    if (!this.player.paused) { this.halting = true; this.player.pause(); this.halting = false; }
    if (this.companion && !this.companion.el.paused) this.companion.el.pause();
    $('tp-play').classList.remove('loading');
    this.ui();
  }

  /** Playback reached nextStop: go back for a repeat, wrap the loop, or finish. */
  ended() {
    const st = this.nextStop || { beat: this.range().end };
    if (st.rep) {
      this.passes.set(st.rep.end, (this.passes.get(st.rep.end) || 0) + 1);
      this.restartAt(st.rep.start * this.M);
      return;
    }
    if (this.loop.on) { this.restartAt(this.range().start); return; }
    this.halt();
    this.cursor = 0;
    this.passes.clear();
    this.follower.clear();
    this.showTime(0);
  }

  restartAt(beat) {
    if (this.playing && this.source === 'audio') { // seamless enough for audio: just move the playhead
      this.nextStop = this.stopPoint(beat);
      this.player.currentTime = Math.max(0, this.beatToTime(beat));
      this.syncCompanion(true);
      return;
    }
    this.halt();
    this.play(beat);
  }

  seek(beat) {
    if (!this.score) return;
    beat = Math.max(0, Math.min(this.total, beat));
    this.passes.clear();
    if (this.playing) { this.restartAt(beat); return; }
    this.cursor = beat;
    this.follower.update(beat);
    this.showTime(beat);
  }

  setSource(src) {
    if (src === this.source) return;
    const was = this.playing, b = this.currentBeat();
    this.halt();
    this.source = src;
    localStorage.setItem('riffscore.source', src);
    this.cursor = b;
    this.ui();
    if (was) this.play(b);
  }

  /** Mix or sound changed: carry on from the current beat. */
  refreshMix() {
    if (this.playing && this.source === 'synth') this.restartAt(this.currentBeat());
  }

  // --- looping
  toggleLoop() {
    if (!this.score) return;
    this.loop.on = !this.loop.on;
    if (this.loop.on) {
      const bar = Math.max(0, Math.min(this.score.measures - 1, Math.floor(this.currentBeat() / this.M)));
      // Loop the current bar; the next tap starts a fresh selection.
      Object.assign(this.loop, { start: bar, end: bar, awaitEnd: false });
    }
    this.passes.clear();
    this.loopChanged();
  }

  /** Loop bars a..z (0-based, inclusive). */
  setLoop(a, z) {
    if (!this.score) return;
    Object.assign(this.loop, { on: true, start: a, end: z, awaitEnd: false });
    this.loopChanged();
  }

  /** Tap on the score: set the loop range in loop mode, otherwise play from there. */
  tap(beat) {
    if (!this.score) return;
    const bar = Math.floor(beat / this.M);
    if (this.loop.on) {
      if (this.loop.awaitEnd) {
        Object.assign(this.loop, { start: Math.min(this.loop.start, bar), end: Math.max(this.loop.start, bar), awaitEnd: false });
      } else {
        Object.assign(this.loop, { start: bar, end: bar, awaitEnd: true });
      }
      this.loopChanged();
      return;
    }
    this.passes.clear();
    if (this.playing) this.seek(beat);
    else this.play(beat);
  }

  loopChanged() {
    this.follower.setLoop(this.loop.on ? [this.loop.start, this.loop.end] : null);
    const { start, end } = this.range();
    const b = this.currentBeat();
    if (this.loop.on && (b < start || b >= end)) {
      if (this.playing) this.restartAt(start); else this.seek(start);
    } else if (this.playing && this.source === 'synth') {
      this.restartAt(b); // re-schedule to the new loop end
    } else if (this.playing) {
      this.nextStop = this.stopPoint(b);
    }
    this.ui();
  }

  // --- display
  frame() {
    const b = this.currentBeat();
    if (this.nextStop && b >= this.nextStop.beat) {
      this.ended();
      // For the transcription, play() starts a fresh frame loop.
      if (!this.playing || this.source === 'synth') return;
    }
    this.follower.update(b);
    this.showTime(b);
    if (this.source === 'audio') this.syncCompanion();
    this.raf = requestAnimationFrame(() => this.frame());
  }

  showTime(b) {
    if (!this.score) return;
    const audio = this.source === 'audio';
    const t = audio ? this.beatToTime(b) - this.beatToTime(0) : b * (60 / this.score.tempo);
    const total = audio ? this.beatToTime(this.total) - this.beatToTime(0) : this.total * (60 / this.score.tempo);
    $('tp-time').textContent = fmt(t);
    $('tp-total').textContent = fmt(total);
    if (!this.dragging) $('tp-seek').value = b;
    const M = this.M, inScore = b >= 0 && b < this.total;
    let pos = inScore ? `Bar ${Math.floor(b / M) + 1} · beat ${Math.floor(b % M) + 1}` : b < 0 && this.playing && this.score.jam ? 'Count-in…' : '';
    const bar = Math.floor(b / M);
    const rep = inScore && !this.loop.on && (this.score.repeats || []).find((r) => bar >= r.start && bar <= r.end);
    if (rep) pos += ` · time ${Math.min(rep.times, (this.passes.get(rep.end) || 0) + 1)} of ${rep.times}`;
    $('tp-pos').textContent = pos;
    const chord = inScore ? this.score.chords.find((c) => b >= c.start && b < c.start + c.dur && c.root >= 0) : null;
    const key = (chord ? `${chord.root}:${chord.quality}` : '') + this.showDiagrams();
    if (key === this.chordKey) return;
    this.chordKey = key;
    $('tp-chord').textContent = chord ? chordName(chord, this.score.key.fifths) : '–';
    const shape = chord && this.showDiagrams() ? guitarShape(chord.root, chord.quality) : null;
    $('tp-diagram').innerHTML = shape
      ? `<svg viewBox="-1 -1 36 48" width="34" height="46" class="score-svg">${diagramSvg(shape, 0, 0)}</svg>` : '';
  }

  ui() {
    const btn = $('tp-play');
    btn.textContent = this.playing ? '❚❚' : '▶';
    btn.setAttribute('aria-label', this.playing ? 'Pause' : 'Play');
    document.querySelectorAll('#tp-source button').forEach((b) => {
      const on = b.dataset.src === this.source;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
    });
    $('tp-mix').hidden = this.source !== 'synth';
    $('tp-loop').classList.toggle('active', this.loop.on);
    $('tp-loop').setAttribute('aria-pressed', this.loop.on);
    let info = '';
    const looping = this.loop.on && !!this.score;
    if (looping) {
      info = this.loop.awaitEnd ? 'Tap the last bar to loop' : 'Tap bars on the score to change the loop';
      $('loop-from').value = this.loop.start + 1;
      $('loop-to').value = this.loop.end + 1;
      $('loop-from').max = $('loop-to').max = this.score.measures;
      $('loop-all').disabled = this.loop.start === 0 && this.loop.end === this.score.measures - 1;
    }
    $('tp-loopctl').hidden = !looping;
    $('tp-loopinfo').textContent = info;
    this.showTime(this.currentBeat());
  }
}
