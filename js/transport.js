// One playback bar for both the original recording and the transcription:
// play/pause, seek, loop a range of bars, and follow along on the score.
//
// Recordings and backing tracks play through Web Audio: the decoded audio is
// played in stretches ("segments": up to the next loop end or repeat sign), each
// scheduled to start on the exact sample the previous one ends, so loops and
// repeats are seamless. A melody recorded over a track (the "companion") is
// scheduled with every segment, so the two stay locked together.

import { playScore, audioContext, stayAwake } from './audio.js';
import { t } from './i18n.js';
import { chordLabel } from './names.js';
import { chordShape, diagramSvg, diagramTuningKey } from './guitar.js';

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
    this.companion = null; // {buffer, start}: a melody recorded over a backing track, played along with it
    this.buffer = null; // decoded recording / backing track
    this.bufferP = null; // its decoding, in progress
    this.levels = { main: 1, companion: 1 };
    this.segs = []; // scheduled segments: {from, to (s of audio), when (context time), nodes}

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

  /** The recording (or backing track) to play. Decodes in the background. */
  setAudio(blob) {
    this.halt();
    this.buffer = null;
    if (!blob) { this.bufferP = null; return null; }
    const ac = audioContext();
    const p = blob.arrayBuffer().then((b) => ac.decodeAudioData(b));
    this.bufferP = p;
    p.then((buf) => { if (this.bufferP === p) this.buffer = buf; }).catch(() => {});
    return p;
  }

  /**
   * A second recording that plays along with the main one (a melody recorded
   * over a backing track). `start` is the main recording's time at its first
   * sample. Pass the same blob again to change only `start`.
   */
  async setCompanion(blob, start = 0) {
    const was = this.playing && this.source === 'audio', b = was ? this.currentBeat() : 0;
    if (!blob) {
      this.companion = null;
    } else if (this.companion && this.companion.blob === blob) {
      if (this.companion.start === start) return;
      this.companion.start = start;
    } else {
      const c = { blob, start, buffer: null };
      this.companion = c;
      try { c.buffer = await audioContext().decodeAudioData(await blob.arrayBuffer()); } catch { if (this.companion === c) this.companion = null; return; }
      if (this.companion !== c) return;
    }
    if (was && this.playing) this.restartAt(b);
  }

  /** Levels 0–1 of the recording and the companion (used to mute either). */
  setLevels(levels) {
    Object.assign(this.levels, levels);
    for (const seg of this.segs) {
      if (seg.mainGain) seg.mainGain.gain.value = this.levels.main;
      if (seg.compGain) seg.compGain.gain.value = this.levels.companion;
    }
  }

  /** Schedule one stretch of audio [from, to) (seconds) to start at context time `when`. */
  schedule(from, to, when, info = {}) {
    const ac = audioContext(), dur = to - from, F = 0.004;
    const seg = { from, to, when, nodes: [], ...info };
    const play = (buffer, offset, at, length, level) => {
      if (offset >= buffer.duration || length <= 0.01) return null;
      length = Math.min(length, buffer.duration - offset);
      const src = ac.createBufferSource(), fade = ac.createGain(), vol = ac.createGain();
      src.buffer = buffer;
      vol.gain.value = level;
      // A few ms of fade at each end: no clicks where stretches join.
      fade.gain.setValueAtTime(0, at);
      fade.gain.linearRampToValueAtTime(1, at + F);
      fade.gain.setValueAtTime(1, at + length - F);
      fade.gain.linearRampToValueAtTime(0, at + length);
      src.connect(fade).connect(vol).connect(ac.destination);
      src.start(at, offset, length);
      seg.nodes.push(src);
      return vol;
    };
    seg.mainGain = play(this.buffer, Math.max(0, from), when + Math.max(0, -from), dur - Math.max(0, -from), this.levels.main);
    const c = this.companion;
    if (c && c.buffer) {
      let off = from - c.start, at = when, len = dur;
      if (off < 0) { at -= off; len += off; off = 0; }
      seg.compGain = play(c.buffer, off, at, len, this.levels.companion);
    }
    this.segs.push(seg);
    return seg;
  }

  /** After a segment that ends at `stop` (from stopPoint): where playback goes next, or null at the end. */
  nextAfter(stop) {
    if (stop.rep) {
      this.passes.set(stop.rep.end, (this.passes.get(stop.rep.end) || 0) + 1);
      return stop.rep.start * this.M;
    }
    if (this.loop.on) return this.range().start;
    return null;
  }

  /** Keep the next segment scheduled behind the last one (called every frame). */
  scheduleAhead() {
    const last = this.segs[this.segs.length - 1];
    if (!last || last.final || last.queued) return;
    if (last.when - audioContext().currentTime > 1) return; // far enough ahead
    last.queued = true;
    const beat = this.nextAfter(last.stop);
    if (beat == null) { last.final = true; return; }
    const stop = this.stopPoint(beat);
    const seg = this.schedule(this.beatToTime(beat), this.beatToTime(stop.beat), last.when + (last.to - last.from));
    seg.stop = stop;
  }

  /** Stop and forget every scheduled segment. */
  unschedule() {
    for (const seg of this.segs) for (const n of seg.nodes) { try { n.stop(); } catch { /* not started */ } }
    this.segs = [];
  }

  /** The segment sounding now (output latency allowed for), or null. */
  nowSeg() {
    const ac = audioContext(), now = ac.currentTime - (ac.outputLatency || 0);
    while (this.segs.length > 1 && now >= this.segs[1].when) this.segs.shift().nodes.length = 0;
    const seg = this.segs[0];
    return seg ? { seg, t: seg.from + Math.max(0, now - seg.when), now } : null;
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
    if (this.source === 'audio') {
      const n = this.nowSeg();
      return n ? this.timeToBeat(n.t) : this.cursor;
    }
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
      const ac = audioContext(); // resume during the tap (iOS)
      if (!this.buffer) {
        $('tp-play').classList.add('loading');
        try { await this.bufferP; } catch { /* below */ }
        $('tp-play').classList.remove('loading');
        if (token !== this.token) return;
        if (!this.buffer) { this.toast(t('Could not play this recording.')); this.halt(); return; }
      }
      // A backing track's count-in plays when you start from the top.
      const countIn = from === 0 && this.score.jam && this.score.jam.lead;
      const seg = this.schedule(countIn ? 0 : this.beatToTime(from), this.beatToTime(this.nextStop.beat), ac.currentTime + 0.05);
      seg.stop = this.nextStop;
    } else {
      const mix = this.getMix();
      if (!mix.melody && !mix.chords) { this.toast(t('Turn on Melody or Chords to hear the transcription.')); this.halt(); return; }
      $('tp-play').classList.add('loading');
      const h = await playScore(this.score, {
        ...mix, from, to: this.nextStop.beat,
        onFallback: () => this.toast(t('Could not load instrument sounds, using the simple synth.')),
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
    this.unschedule();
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
    } else if (this.playing) {
      this.restartAt(b); // re-schedule to the new loop end
    }
    this.ui();
  }

  // --- display
  frame() {
    if (this.source === 'audio') {
      this.scheduleAhead();
      const n = this.nowSeg();
      if (n && n.seg.final && n.now >= n.seg.when + (n.seg.to - n.seg.from)) { this.finished(); return; }
    }
    const b = this.currentBeat();
    if (this.source === 'synth' && this.nextStop && b >= this.nextStop.beat) {
      this.ended();
      return; // play() starts a fresh frame loop
    }
    this.follower.update(b);
    this.showTime(b);
    this.raf = requestAnimationFrame(() => this.frame());
  }

  /** Played to the end: back to the start. */
  finished() {
    this.halt();
    this.cursor = 0;
    this.passes.clear();
    this.follower.clear();
    this.showTime(0);
  }

  showTime(b) {
    if (!this.score) return;
    const audio = this.source === 'audio';
    const time = audio ? this.beatToTime(b) - this.beatToTime(0) : b * (60 / this.score.tempo);
    const total = audio ? this.beatToTime(this.total) - this.beatToTime(0) : this.total * (60 / this.score.tempo);
    $('tp-time').textContent = fmt(time);
    $('tp-total').textContent = fmt(total);
    if (!this.dragging) $('tp-seek').value = b;
    const M = this.M, inScore = b >= 0 && b < this.total;
    let pos = inScore ? t('Bar {bar} · beat {beat}', { bar: Math.floor(b / M) + 1, beat: Math.floor(b % M) + 1 }) : b < 0 && this.playing && this.score.jam ? t('Count-in…') : '';
    const bar = Math.floor(b / M);
    const rep = inScore && !this.loop.on && (this.score.repeats || []).find((r) => bar >= r.start && bar <= r.end);
    if (rep) pos += ` · ${t('time {n} of {times}', { n: Math.min(rep.times, (this.passes.get(rep.end) || 0) + 1), times: rep.times })}`;
    $('tp-pos').textContent = pos;
    const chord = inScore ? this.score.chords.find((c) => b >= c.start && b < c.start + c.dur && c.root >= 0) : null;
    const key = (chord ? `${chord.root}:${chord.quality}` : '') + this.showDiagrams() + diagramTuningKey();
    if (key === this.chordKey) return;
    this.chordKey = key;
    $('tp-chord').textContent = chord ? chordLabel(chord, this.score.key.fifths) : '–';
    const shape = chord && this.showDiagrams() ? chordShape(chord.root, chord.quality) : null;
    $('tp-diagram').innerHTML = shape
      ? `<svg viewBox="-1 -1 36 48" width="34" height="46" class="score-svg">${diagramSvg(shape, 0, 0)}</svg>` : '';
  }

  ui() {
    stayAwake('play', this.playing); // keep the screen on while playing along
    const btn = $('tp-play');
    btn.textContent = this.playing ? '❚❚' : '▶';
    btn.setAttribute('aria-label', this.playing ? t('Pause') : t('Play'));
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
      info = this.loop.awaitEnd ? t('Tap the last bar to loop') : t('Tap bars on the score to change the loop');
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
