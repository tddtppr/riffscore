// Follows playback on the rendered score: highlights the notes/chords sounding
// at a beat position, moves a playhead, and keeps the current line in view.

const SP = 8;

export class ScoreFollower {
  constructor(container, { topOffset = () => 0 } = {}) {
    this.container = container;
    this.topOffset = topOffset;
    this.items = [];
    this.boxes = [];
    this.M = 4;
    this.line = -1;
  }

  /** Re-read element positions after the score has been (re)rendered. */
  refresh(beatsPerBar) {
    this.M = beatsPerBar;
    this.svg = this.container.querySelector('svg');
    this.playhead = this.container.querySelector('.playhead');
    this.items = [...this.container.querySelectorAll('.n, .ch')].map((el) => ({
      el, s: Number(el.dataset.s), e: Number(el.dataset.e), on: false,
    }));
    this.boxes = [...this.container.querySelectorAll('.mbox')].map((el) => ({
      m: Number(el.dataset.m), x: Number(el.dataset.x), w: Number(el.dataset.w),
      top: Number(el.dataset.top), bottom: Number(el.dataset.bottom), line: Number(el.dataset.line),
    }));
    this.line = -1;
  }

  update(beat) {
    for (const it of this.items) {
      const on = beat >= it.s && beat < it.e;
      if (on !== it.on) { it.on = on; it.el.classList.toggle('on', on); }
    }
    const box = beat >= 0 ? this.boxes[Math.floor(beat / this.M)] : null;
    if (!box || !this.playhead) { this.playhead && this.playhead.setAttribute('visibility', 'hidden'); return; }
    const x = box.x + ((beat - box.m * this.M) / this.M) * box.w;
    const p = this.playhead;
    p.setAttribute('x1', x); p.setAttribute('x2', x);
    p.setAttribute('y1', box.top - 8); p.setAttribute('y2', (box.bottom || box.top + 4 * SP) + 8);
    p.setAttribute('visibility', 'visible');
    if (box.line !== this.line) { this.line = box.line; this.scrollIntoView(box); }
  }

  clear() {
    for (const it of this.items) if (it.on) { it.on = false; it.el.classList.remove('on'); }
    if (this.playhead) this.playhead.setAttribute('visibility', 'hidden');
    this.line = -1;
  }

  scrollIntoView(box) {
    if (!this.svg) return;
    const r = this.svg.getBoundingClientRect();
    const scale = r.height / this.svg.viewBox.baseVal.height;
    const top = r.top + (box.top - 96) * scale, bottom = r.top + ((box.bottom || box.top + 4 * SP) + 24) * scale;
    const limit = this.topOffset();
    if (top < limit || bottom > window.innerHeight) {
      window.scrollBy({ top: top - limit - 8, behavior: 'smooth' });
    }
  }

  /** Shade bars [startBar, endBar] (inclusive) as the loop region; null clears it. */
  setLoop(range) {
    if (!this.svg) return;
    this.svg.querySelectorAll('.loop-sel').forEach((el) => el.remove());
    if (!range) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (const b of this.boxes) {
      if (b.m < range[0] || b.m > range[1]) continue;
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('class', 'loop-sel');
      r.setAttribute('x', b.x - 12); r.setAttribute('width', b.w + 20);
      r.setAttribute('y', b.top - 20); r.setAttribute('height', 4 * SP + 36);
      this.svg.insertBefore(r, this.svg.firstChild);
    }
  }

  /** Outline bars [a, z] as the bar selection (Bars mode); null clears it. */
  setSelection(range) {
    if (!this.svg) return;
    this.svg.querySelectorAll('.bar-sel').forEach((el) => el.remove());
    if (!range) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (const b of this.boxes) {
      if (b.m < range[0] || b.m > range[1]) continue;
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('class', 'bar-sel');
      r.setAttribute('x', b.x - 12); r.setAttribute('width', b.w + 20);
      r.setAttribute('y', b.top - 20); r.setAttribute('height', (b.bottom || b.top + 4 * SP) - b.top + 36);
      r.setAttribute('rx', 4);
      this.svg.insertBefore(r, this.svg.firstChild);
    }
  }

  /** Nearest bar to a screen point: {box, x, y} in SVG units, or null if off the staves. */
  pointAt(clientX, clientY) {
    if (!this.svg) return null;
    const pt = this.svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const { x, y } = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    let best = null, bestD = 70;
    for (const b of this.boxes) {
      if (x < b.x - 14 || x > b.x + b.w + 10) continue;
      const d = Math.abs(y - (b.top + 2 * SP));
      if (d < bestD) { bestD = d; best = b; }
    }
    return best ? { box: best, x, y } : null;
  }

  /**
   * Beat (whole beats) in the bar column under a screen point, taking the
   * system nearest it vertically (so points above the staff, on the chord
   * symbols, count too). Null if no bar is under it horizontally.
   */
  beatNear(clientX, clientY) {
    if (!this.svg) return null;
    const pt = this.svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const { x, y } = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    let best = null, bestD = Infinity;
    for (const b of this.boxes) {
      if (x < b.x - 12 || x > b.x + b.w + 8) continue;
      const bottom = b.bottom || b.top + 4 * SP;
      const d = y < b.top - 70 ? b.top - 70 - y : y > bottom ? y - bottom : 0;
      if (d < bestD) { bestD = d; best = b; }
    }
    if (!best || bestD > 60) return null;
    const frac = Math.max(0, Math.min(0.999, (x - best.x) / best.w));
    return best.m * this.M + Math.floor(frac * this.M);
  }

  /** Bar index under a pointer event, or null. */
  barAt(evt) {
    const beat = this.beatAt(evt);
    return beat == null ? null : Math.floor(beat / this.M);
  }

  /** Beat position (whole beats) under a pointer event, or null. */
  beatAt(evt) {
    if (!this.svg) return null;
    const pt = this.svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    const { x, y } = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    const box = this.boxes.find((b) => x >= b.x - 12 && x <= b.x + b.w + 8 && y >= b.top - 30 && y <= b.top + 4 * SP + 30);
    if (!box) return null;
    const frac = Math.max(0, Math.min(0.999, (x - box.x) / box.w));
    return box.m * this.M + Math.floor(frac * this.M);
  }
}
