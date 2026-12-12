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
      top: Number(el.dataset.top), line: Number(el.dataset.line),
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
    p.setAttribute('y1', box.top - 8); p.setAttribute('y2', box.top + 4 * SP + 8);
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
    const top = r.top + (box.top - 96) * scale, bottom = r.top + (box.top + 4 * SP + 24) * scale;
    const limit = this.topOffset();
    if (top < limit || bottom > window.innerHeight) {
      window.scrollBy({ top: top - limit - 8, behavior: 'smooth' });
    }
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
