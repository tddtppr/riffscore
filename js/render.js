// Minimal SVG lead-sheet renderer: staff, clef, key/time signature,
// chord symbols, melody notes (or rhythm slashes), rests, ties and barlines,
// plus a staff for each added part (a melody recorded over a recording).

import { DIV, layoutMeasures } from './score.js';
import { LETTERS, keyAlter, spell } from './theory.js';
import { t } from './i18n.js';
import { chordLabel } from './names.js';
import { DIAGRAM_H, DIAGRAM_W, diagramSvg, chordShape } from './guitar.js';
import { scoreTab } from './tab.js';

const TS = 9; // tab line spacing in px

const SP = 8; // staff space in px

const SHARP_POS = [38, 35, 39, 36, 33, 37, 34]; // treble diatonic positions F C G D A E B
const FLAT_POS = [34, 37, 33, 36, 32, 35, 31]; // B E A D G C F

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

/**
 * Render a score as SVG. Notes, slashes and chords carry data-s/data-e (beat range)
 * for playback highlighting; .mbox rects carry measure geometry for the playhead.
 * `score.parts` (optional): [{notes, clef, transpose, label}] added parts, each drawn
 * on its own staff under the melody (and its tab). Their notes are highlighted
 * during playback but carry no data-i, so the note editor leaves them alone.
 */
/**
 * How many bars go on each line, given at most `max` per line. Lines come out even
 * (8 bars at 5 a line are 4 + 4, not 5 + 3), and in four-bar phrases when the
 * piece divides into them and four fit.
 */
export function lineSizes(n, max) {
  if (n <= 0) return [];
  if (n <= max) return [n];
  if (max >= 4 && n % 4 === 0) return Array(n / 4).fill(4);
  const lines = Math.ceil(n / max), base = Math.floor(n / lines), extra = n % lines;
  return Array.from({ length: lines }, (_, i) => base + (i < extra ? 1 : 0));
}

export function renderScore(score, { width = 800, measuresPerLine, diagrams = false, diagramScale, selected = null, tab = null, ringing = false } = {}) {
  const dk = diagramScale || (width >= 700 ? 1.35 : 1); // chord diagram scale
  const DH = DIAGRAM_H * dk, DW = DIAGRAM_W * dk;
  const M = score.beatsPerBar, mu = M * DIV;
  const measures = layoutMeasures(score);
  const mpl = measuresPerLine || Math.max(1, Math.min(6, Math.floor(width / 160)));
  const fifths = score.key.fifths;
  const svg = [];
  const repeats = score.repeats || [];
  const repStart = new Set(repeats.map((r) => r.start));
  const repEnd = new Map(repeats.map((r) => [r.end, r.times]));
  const frets = tab && score.notes.length ? scoreTab(score, tab.strings, tab.short) : null;
  const nStr = frets ? tab.strings.length : 0;
  const tabH = (nStr - 1) * TS;

  // Staves: the melody first, then any added parts. Each has its own clef, and its own tie in progress.
  const staff = (clef, transpose) => ({
    bass: clef === 'bass',
    refBottom: clef === 'bass' ? 18 : 30, // diatonic index of bottom staff line (G2 / E4)
    keyShift: clef === 'bass' ? -14 : 0,
    transpose: transpose || 0,
    tie: null,
  });
  const main = { ...staff(score.clef, score.transpose), main: true, measures };
  const parts = (score.parts || []).map((p) => ({ ...staff(p.clef, p.transpose), label: p.label || '', measures: layoutMeasures({ ...score, notes: p.notes || [] }) }));

  // Room each bar needs so its chord names (and diagrams) don't run into the next chord:
  // a bar with three quick changes needs more than one with a single chord.
  const nameW = (c) => [...chordLabel(c, fifths)].reduce((w, ch) => w + (/[♯♭°]/.test(ch) ? 9 : /[a-z0-9]/.test(ch) ? 8.4 : 10.5), 0);
  const need = measures.map((m) => {
    let w = 0;
    m.chords.forEach((c, k) => {
      const q = k + 1 < m.chords.length ? m.chords[k + 1].pos : mu;
      const span = Math.max(nameW(c) + 8, diagrams && c.root >= 0 ? DW + 8 : 0);
      w = Math.max(w, (span * mu) / Math.max(1, q - c.pos));
    });
    return w + 20; // padding inside the bar lines
  });
  const prefixOf = (li) => 30 + Math.abs(fifths) * 8 + (li === 0 ? 20 : 0) + 6;
  const room = (li) => width - 4 - 6 - prefixOf(li);
  // Fewer bars to a line when a line's bars need more room than there is.
  let lines = [];
  for (let per = mpl; per >= 1; per--) {
    lines = [];
    let at = 0;
    for (const k of lineSizes(measures.length, per)) { lines.push(measures.slice(at, at + k).map((m) => m.index)); at += k; }
    if (per === 1 || lines.every((idx, li) => idx.reduce((sum, i) => sum + need[i], 0) <= room(li))) break;
  }

  // Vertical extent of each note relative to its staff top (for spacing chords and systems).
  const relY = (v, d) => 4 * SP - ((d - v.refBottom) * SP) / 2;
  const noteExtent = (v, ev) => {
    const p = spell(ev.midi + v.transpose, fifths);
    const d = 7 * p.octave + LETTERS.indexOf(p.step);
    const y = relY(v, d), down = d >= v.refBottom + 4, stem = ev.type !== 'whole';
    return { top: down || !stem ? y - 5 : y - 3.4 * SP - 2, bottom: down && stem ? y + 3.4 * SP + 2 : y + 5 };
  };
  /** Highest and lowest point of a staff's notes in these bars, relative to its top. */
  const extent = (v, idx) => {
    let top = 0, bottom = 4 * SP;
    for (const i of idx) {
      for (const ev of v.measures[i].events) {
        if (ev.kind !== 'note') continue;
        const e = noteExtent(v, ev);
        top = Math.min(top, e.top); bottom = Math.max(bottom, e.bottom);
      }
    }
    return { top, bottom };
  };
  const noteCount = (v, i) => v.measures[i].events.filter((e) => e.kind === 'note').length;

  let cursorY = 6;
  lines.forEach((idx, li) => {
    const line = idx.map((i) => measures[i]);
    // Pre-pass: where each bar's chord symbol goes, and how tall this system must be.
    const chordRel = [];
    let lineTop = -34, lineBottom = 4 * SP + 20;
    for (const m of line) {
      const { top, bottom } = extent(main, [m.index]);
      const cy = Math.min(-12, top - 8);
      chordRel.push(cy);
      const hasChord = m.chords.some((c) => c.root >= 0);
      lineTop = Math.min(lineTop, cy - 16 - (diagrams && hasChord ? DH + 2 : 0));
      lineBottom = Math.max(lineBottom, bottom + 14);
    }
    const st = cursorY - lineTop;
    main.st = st;
    // The tab staff sits under the notation; string 1 (highest) is the top line.
    const tt = frets ? st + lineBottom + 4 : 0;
    if (frets) lineBottom += tabH + 18;
    const tabY = (s) => tt + (nStr - 1 - s) * TS;
    // Added parts, one staff each, below that.
    for (const v of parts) {
      const e = extent(v, idx);
      v.st = st + lineBottom + 6 - Math.min(-14, e.top);
      lineBottom = v.st - st + e.bottom + 14;
    }
    const staves = [main, ...parts];
    const lastBottom = parts.length ? parts[parts.length - 1].st + 4 * SP : frets ? tt + tabH : st + 4 * SP;
    cursorY += lineBottom - lineTop + 4;
    const ksW = Math.abs(fifths) * 8;
    const prefix = 30 + ksW + (li === 0 ? 20 : 0) + 6;
    const x0 = 4;
    // Busy measures get more room; a short last line keeps the normal measure width.
    const weights = line.map((m) => 6 + Math.max(...staves.map((v) => noteCount(v, m.index))));
    const avgW = weights.reduce((a, b) => a + b, 0) / weights.length;
    // Several lines fill the width (they hold about the same number of bars); a single short line doesn't.
    const slots = lines.length > 1 ? (li === lines.length - 1 ? line.length : Math.max(...lines.map((l) => l.length))) : Math.max(line.length, mpl);
    const totalW = (width - x0 - 6 - prefix) * (line.length / slots);
    const mws = weights.map((w) => (totalW * (line.length === slots ? w / (avgW * line.length) : 1 / line.length)));
    // Bars short of the room their chords need take it from the others.
    for (let pass = 0; pass < 4; pass++) {
      const needs = line.map((m) => Math.min(need[m.index], totalW));
      const deficit = mws.reduce((d, w, j) => d + Math.max(0, needs[j] - w), 0);
      const spare = mws.reduce((d, w, j) => d + Math.max(0, w - needs[j]), 0);
      if (deficit < 0.5 || spare < 0.5) break;
      const k = Math.min(1, deficit / spare);
      mws.forEach((w, j) => { mws[j] = w < needs[j] ? needs[j] : w - (w - needs[j]) * k; });
    }
    const mxs = mws.map((_, j) => x0 + prefix + mws.slice(0, j).reduce((a, b) => a + b, 0));
    const xEnd = x0 + prefix + totalW;

    // Staff lines, clef, key and time signature of each staff.
    for (const v of staves) {
      const s = v.st;
      for (let k = 0; k < 5; k++) svg.push(`<line class="staff" x1="${x0}" x2="${xEnd}" y1="${s + k * SP}" y2="${s + k * SP}"/>`);
      if (v.bass) svg.push(`<text class="clef" x="${x0 + 4}" y="${s + 3 * SP + 1}" font-size="${4 * SP}">𝄢</text>`);
      else svg.push(`<text class="clef" x="${x0 + 2}" y="${s + 3.5 * SP}" font-size="${5.75 * SP}">𝄞</text>`);
      if (v.transpose === 12) svg.push(`<text class="clef8" x="${x0 + 12}" y="${s + 4 * SP + 14}">8</text>`);
      const accs = fifths > 0 ? SHARP_POS.slice(0, fifths) : FLAT_POS.slice(0, -fifths);
      accs.forEach((d, i) => {
        svg.push(`<text class="acc" x="${x0 + 30 + i * 8}" y="${s + relY(v, d + v.keyShift) + 4}">${fifths > 0 ? '♯' : '♭'}</text>`);
      });
      if (li === 0) {
        const tx = x0 + 30 + ksW + 8;
        svg.push(`<text class="timesig" x="${tx}" y="${s + 2 * SP - 1}">${M}</text>`);
        svg.push(`<text class="timesig" x="${tx}" y="${s + 4 * SP - 1}">4</text>`);
        if (!v.main && v.label) svg.push(`<text class="part-name" x="${x0}" y="${s - 8}">${esc(t(v.label))}</text>`);
      }
    }
    // One line joins the staves of a system at the left.
    svg.push(`<line class="bar" x1="${x0}" x2="${x0}" y1="${st}" y2="${parts.length ? lastBottom : st + 4 * SP}"/>`);
    if (frets) {
      for (let k = 0; k < nStr; k++) svg.push(`<line class="tab-line" x1="${x0}" x2="${xEnd}" y1="${tt + k * TS}" y2="${tt + k * TS}"/>`);
      if (!parts.length) svg.push(`<line class="bar" x1="${x0}" x2="${x0}" y1="${tt}" y2="${tt + tabH}"/>`);
      const lh = nStr > 4 ? 14 : 10, ly = tt + tabH / 2 - 1.5 * lh;
      ['T', 'A', 'B'].forEach((c, k) => svg.push(`<text class="tab-clef" x="${x0 + 12}" y="${ly + k * lh + lh * 0.75}" text-anchor="middle" font-size="${lh}">${c}</text>`));
    }
    svg.push(`<text class="mnum" x="${x0}" y="${st - 26}">${line[0].index + 1}</text>`);

    /** The notes and rests of one staff in one bar. */
    const drawVoice = (v, events, { mx, mw, xAt, beat0 }) => {
      const s = v.st, yOf = (d) => s + relY(v, d);
      const accState = {};
      for (const ev of events) {
        if (ev.kind === 'rest') {
          const x = ev.measureRest ? mx + mw / 2 : xAt(ev.start);
          svg.push(drawRest(ev, x, s));
          continue;
        }
        const x = xAt(ev.start);
        const p = spell(ev.midi + v.transpose, fifths);
        const d = 7 * p.octave + LETTERS.indexOf(p.step);
        const y = yOf(d);
        const stateKey = p.step + p.octave;
        const cur = stateKey in accState ? accState[stateKey] : keyAlter(p.step, fifths);
        const accGlyph = !ev.tieStop && cur !== p.alter ? (p.alter === 1 ? '♯' : p.alter === -1 ? '♭' : '♮') : '';
        accState[stateKey] = p.alter;
        const span = `data-s="${beat0 + ev.start / DIV}" data-e="${beat0 + (ev.start + ev.dur) / DIV}"`;
        svg.push(v.main
          ? `<g class="n${ev.i === selected ? ' sel' : ''}" data-i="${ev.i}" ${span}><rect class="hit" x="${x - 11}" y="${y - 11}" width="22" height="22" rx="6"/>`
          : `<g class="n pn" ${span}>`);

        if (accGlyph) svg.push(`<text class="acc" x="${x - 14}" y="${y + 4}">${accGlyph}</text>`);
        // Ledger lines
        for (let ld = v.refBottom - 2; ld >= d; ld -= 2) svg.push(ledger(x, yOf(ld)));
        for (let ld = v.refBottom + 10; ld <= d; ld += 2) svg.push(ledger(x, yOf(ld)));

        const filled = ev.dur < 8;
        const down = d >= v.refBottom + 4;
        svg.push(`<ellipse class="${filled ? 'head' : 'head hollow'}" cx="${x}" cy="${y}" rx="4.6" ry="3.3" transform="rotate(-20 ${x} ${y})"/>`);
        if (ev.type !== 'whole') {
          const sx = down ? x - 4.1 : x + 4.1, sy2 = down ? y + 3.4 * SP : y - 3.4 * SP;
          svg.push(`<line class="stem" x1="${sx}" y1="${y}" x2="${sx}" y2="${sy2}"/>`);
          const flags = ev.type === 'eighth' ? 1 : ev.type === '16th' ? 2 : 0;
          for (let f = 0; f < flags; f++) {
            const fy = sy2 + (down ? -f * 6 : f * 6);
            svg.push(down
              ? `<path class="flag" d="M${sx} ${fy} c 1 -5 9 -6 7 -14"/>`
              : `<path class="flag" d="M${sx} ${fy} c 1 5 9 6 7 14"/>`);
          }
        }
        for (let k = 0; k < ev.dots; k++) {
          const dy = (d - v.refBottom) % 2 === 0 ? y - SP / 2 : y;
          svg.push(`<circle class="dot" cx="${x + 8 + k * 4}" cy="${dy}" r="1.5"/>`);
        }
        svg.push('</g>');
        const fp = v.main && frets && !ev.tieStop && frets.get(ev.i);
        if (fp) {
          const ty = tabY(fp.string), label = String(fp.fret), w = label.length * 6 + 3;
          svg.push(`<g class="n tab-n${ev.i === selected ? ' sel' : ''}" data-i="${ev.i}" ${span}>` +
            `<rect class="tab-bg" x="${x - w / 2}" y="${ty - 5.5}" width="${w}" height="11"/>` +
            `<text class="tab-fret" x="${x}" y="${ty + 4}" text-anchor="middle">${label}</text></g>`);
        }
        // Ties
        const tieY = down ? y - 6 : y + 6, bend = down ? -5 : 5;
        if (ev.tieStop && v.tie) {
          if (v.tie.line === li) {
            svg.push(tie(v.tie.x + 5, x - 5, v.tie.y, v.tie.bend));
          } else {
            svg.push(tie(v.tie.x + 5, v.tie.xEnd, v.tie.y, v.tie.bend));
            svg.push(tie(x0 + prefix - 4, x - 5, tieY, bend));
          }
          v.tie = null;
        }
        if (ev.tieStart) v.tie = { x, y: tieY, bend, line: li, xEnd };
      }
    };

    let diagramRight = -Infinity;
    line.forEach((m, j) => {
      const mx = mxs[j], mw = mws[j];
      // Repeat signs need a little room inside the bar.
      const padL = repStart.has(m.index) ? 18 : 12, padR = repEnd.has(m.index) ? 14 : 8;
      const xAt = (u) => mx + padL + (u / mu) * (mw - padL - padR);
      const beat0 = m.index * M;
      svg.push(`<rect class="mbox" data-m="${m.index}" data-x="${mx + padL}" data-w="${mw - padL - padR}" data-top="${st}" data-bottom="${lastBottom}" data-line="${li}" x="${mx}" y="${st - 24}" width="${mw}" height="${4 * SP + 40}"/>`);

      // Chord symbols (with optional chord diagrams)
      for (const c of m.chords) {
        const name = chordLabel(c, fifths);
        const cx = xAt(c.pos) - 4, cy = st + chordRel[j];
        let g = `<g class="ch" data-s="${c.start}" data-e="${c.start + c.dur}">`;
        if (diagrams && c.root >= 0 && cx - 6 >= diagramRight + 4) {
          const shape = chordShape(c.root, c.quality);
          if (shape) {
            g += `<g transform="translate(${cx - 6} ${cy - 16 - DH}) scale(${dk})">${diagramSvg(shape, 0, 0)}</g>`;
            diagramRight = cx - 6 + DW;
          }
        }
        g += `<text class="chord${c.edited ? ' edited' : ''}${c.pending ? ' pending' : ''}" data-start="${c.start}" x="${cx}" y="${cy}">${esc(name)}</text></g>`;
        svg.push(g);
      }

      // While chords are being edited, name the chord carried over from an earlier bar, in grey.
      if (ringing && !m.chords.some((c) => c.pos === 0)) {
        const c = score.chords.find((x) => x.start < beat0 && x.start + x.dur > beat0 && x.root >= 0);
        if (c) svg.push(`<text class="chord ringing" data-start="${beat0}" x="${xAt(0) - 4}" y="${st + chordRel[j]}">${esc(chordLabel(c, fifths))}</text>`);
      }

      if (m.empty && score.slashes) {
        for (let b = 0; b < M; b++) {
          const x = xAt(b * DIV) + 2, y = st + 2 * SP;
          const hx = xAt(b * DIV) - 6, hw = xAt((b + 1) * DIV) - xAt(b * DIV);
          svg.push(`<g class="n" data-s="${beat0 + b}" data-e="${beat0 + b + 1}"><rect class="beat-hit" x="${hx}" y="${st - 4}" width="${hw}" height="${4 * SP + 8}" rx="4"/><line class="slash" x1="${x - 4}" y1="${y + 6}" x2="${x + 4}" y2="${y - 6}"/></g>`);
        }
      } else {
        drawVoice(main, m.events, { mx, mw, xAt, beat0 });
      }
      for (const v of parts) drawVoice(v, v.measures[m.index].events, { mx, mw, xAt, beat0 });

      const last = m.index === measures.length - 1;
      const bx = mx + mw;
      if (frets) {
        svg.push(`<line class="bar" x1="${bx}" x2="${bx}" y1="${tt}" y2="${tt + tabH}"/>`);
        if (last) svg.push(`<line class="bar final" x1="${bx - 1}" x2="${bx - 1}" y1="${tt}" y2="${tt + tabH}"/>`, `<line class="bar" x1="${bx - 4}" x2="${bx - 4}" y1="${tt}" y2="${tt + tabH}"/>`);
      }
      // Bar lines and repeat signs, on every staff.
      for (const v of staves) {
        const s = v.st;
        const bar = (x, cls = 'bar') => `<line class="${cls}" x1="${x}" x2="${x}" y1="${s}" y2="${s + 4 * SP}"/>`;
        const dots = (x) => `<circle class="rep-dot" cx="${x}" cy="${s + 1.5 * SP}" r="1.7"/><circle class="rep-dot" cx="${x}" cy="${s + 2.5 * SP}" r="1.7"/>`;
        if (repStart.has(m.index)) {
          svg.push(bar(mx + 1.5, 'bar final'), bar(mx + 5.5), dots(mx + 10));
        }
        if (repEnd.has(m.index)) {
          const times = repEnd.get(m.index);
          svg.push(dots(bx - 10), bar(bx - 5.5), bar(bx - 1.5, 'bar final'));
          if (times > 2 && v.main) svg.push(`<text class="rep-times" x="${bx - 2}" y="${s - 5}" text-anchor="end">×${times}</text>`);
        } else if (last) {
          svg.push(bar(bx - 4), bar(bx - 1, 'bar final'));
        } else if (!(repStart.has(m.index + 1) && j < line.length - 1)) {
          svg.push(bar(bx));
        }
      }
    });
  });

  const h = Math.ceil(cursorY + 4);
  svg.push('<line class="playhead" x1="0" x2="0" y1="0" y2="0" visibility="hidden"/>');
  return `<svg xmlns="http://www.w3.org/2000/svg" class="score-svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}">` +
    svg.join('') + '</svg>';
}

const ledger = (x, y) => `<line class="ledger" x1="${x - 8}" x2="${x + 8}" y1="${y}" y2="${y}"/>`;
const tie = (x1, x2, y, bend) => `<path class="tie" d="M${x1} ${y} Q ${(x1 + x2) / 2} ${y + bend * 1.6} ${x2} ${y}"/>`;

function drawRest(ev, x, st) {
  const mid = st + 2 * SP;
  let s = '';
  switch (ev.type) {
    case 'whole':
      s = `<rect class="rest" x="${x - 5}" y="${st + SP}" width="10" height="4"/>`; break;
    case 'half':
      s = `<rect class="rest" x="${x - 5}" y="${mid - 4}" width="10" height="4"/>`; break;
    case 'quarter':
      s = `<path class="rest-q" d="M${x - 2} ${mid - 11} l5 6 l-5 5 l5 6 q-6 -2 -3 5"/>`; break;
    case 'eighth':
      s = `<circle class="rest-dot" cx="${x - 2}" cy="${mid - 4}" r="2.2"/><path class="rest-s" d="M${x - 2} ${mid - 3} q4 1 6 -3 L${x} ${mid + 8}"/>`; break;
    default:
      s = `<circle class="rest-dot" cx="${x - 1}" cy="${mid - 6}" r="2"/><circle class="rest-dot" cx="${x - 3}" cy="${mid}" r="2"/>` +
        `<path class="rest-s" d="M${x - 1} ${mid - 5} q4 1 6 -3 M${x - 3} ${mid + 1} q4 1 7 -3 M${x + 5} ${mid - 8} L${x - 1} ${mid + 10}"/>`;
  }
  if (ev.dots) s += `<circle class="dot" cx="${x + 9}" cy="${mid - SP / 2}" r="1.5"/>`;
  return s;
}
