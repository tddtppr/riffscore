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
  constructor({ player, follower, getMix, showDiagrams, toast }) {
    Object.assign(this, { player, follower, getMix, showDiagrams, toast });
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

    $('tp-play').addEventListener('click', () => this.toggle());
    document.querySelectorAll('#tp-source button').forEach((b) =>
      b.addEventListener('click', () => this.setSource(b.dataset.src)));
    $('tp-loop').addEventListener('click', () => this.toggleLoop());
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

  // --- control
  toggle() { if (this.playing) this.pause(); else this.play(); }

  async play(from = this.cursor) {
    if (!this.score) return;
    const { start, end } = this.range();
    if (from < start || from >= end - 0.05) from = start;
    this.cursor = from;
    this.playing = true;
    const token = ++this.token;
    this.ui();
    if (this.source === 'audio') {
      const p = this.player;
      if (p.readyState < 1) await new Promise((r) => p.addEventListener('loadedmetadata', r, { once: true }));
      if (token !== this.token) return;
      p.currentTime = Math.max(0, this.beatToTime(from));
      try { await p.play(); } catch { this.halt(); return; }
      if (token !== this.token) return;
    } else {
      const mix = this.getMix();
      if (!mix.melody && !mix.chords) { this.toast('Turn on Melody or Chords to hear the transcription.'); this.halt(); return; }
      $('tp-play').classList.add('loading');
      const h = await playScore(this.score, {
        ...mix, from, to: end,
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
    $('tp-play').classList.remove('loading');
    this.ui();
  }

  ended() {
    if (this.loop.on) { this.restartAt(this.range().start); return; }
    this.halt();
    this.cursor = 0;
    this.follower.clear();
    this.showTime(0);
  }

  restartAt(beat) {
    if (this.playing && this.source === 'audio') { // seamless enough for audio: just move the playhead
      this.player.currentTime = Math.max(0, this.beatToTime(beat));
      return;
    }
    this.halt();
    this.play(beat);
  }

  seek(beat) {
    if (!this.score) return;
    beat = Math.max(0, Math.min(this.total, beat));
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
    }
    this.ui();
  }

  // --- display
  frame() {
    const b = this.currentBeat();
    const { start, end } = this.range();
    if (b >= end) {
      if (this.loop.on) {
        this.restartAt(start);
        if (this.source === 'synth') return; // play() starts a fresh frame loop
      } else if (this.source === 'audio') { this.ended(); return; }
    }
    this.follower.update(b);
    this.showTime(b);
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
    $('tp-pos').textContent = inScore ? `Bar ${Math.floor(b / M) + 1} · beat ${Math.floor(b % M) + 1}` : '';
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
    if (this.loop.on && this.score) {
      const a = this.loop.start + 1, z = this.loop.end + 1;
      info = (a === z ? `Looping bar ${a}` : `Looping bars ${a}–${z}`) +
        (this.loop.awaitEnd ? ' · tap the last bar' : ' · tap a bar to loop from there');
    }
    $('tp-loopinfo').textContent = info;
    this.showTime(this.currentBeat());
  }
}
