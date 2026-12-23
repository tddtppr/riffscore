// MusicXML 4.0 (partwise) export. Opens in MuseScore, Finale, Sibelius, Dorico, etc.

import { DIV, layoutMeasures } from './score.js';
import { QUALITY_BY_ID, qualityName, spell, pcName, INSTRUMENTS, hasBass } from './theory.js';
import { scoreTab } from './tab.js';

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

function harmonyXml(chord, fifths, offset) {
  const name = pcName(chord.root, chord.flat ? -1 : fifths);
  const q = QUALITY_BY_ID[chord.quality] || QUALITY_BY_ID[''];
  let x = '<harmony><root><root-step>' + name[0] + '</root-step>';
  if (name.length > 1) x += `<root-alter>${name[1] === '#' ? 1 : -1}</root-alter>`;
  x += `</root><kind text="${esc(qualityName(chord.quality))}">${q.xml}</kind>`;
  if (hasBass(chord)) {
    const b = pcName(chord.bass, fifths);
    x += `<bass><bass-step>${b[0]}</bass-step>` + (b.length > 1 ? `<bass-alter>${b[1] === '#' ? 1 : -1}</bass-alter>` : '') + '</bass>';
  }
  for (const [value, alter, type] of q.degrees || []) {
    x += `<degree><degree-value>${value}</degree-value><degree-alter>${alter}</degree-alter><degree-type>${type}</degree-type></degree>`;
  }
  if (offset) x += `<offset>${offset}</offset>`;
  return x + '</harmony>';
}

/** A part's notes and rests in one measure (no chords, no tab). */
function eventsXml(events, transpose, fifths) {
  return events.map((ev) => {
    if (ev.kind === 'rest') {
      return `<note><rest${ev.measureRest ? ' measure="yes"' : ''}/><duration>${ev.dur}</duration><voice>1</voice>` +
        (ev.measureRest ? '' : `<type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`) + '</note>';
    }
    const p = spell(ev.midi + (transpose || 0), fifths);
    let x = `<note><pitch><step>${p.step}</step>` + (p.alter ? `<alter>${p.alter}</alter>` : '') +
      `<octave>${p.octave}</octave></pitch><duration>${ev.dur}</duration>`;
    if (ev.tieStop) x += '<tie type="stop"/>';
    if (ev.tieStart) x += '<tie type="start"/>';
    x += `<voice>1</voice><type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`;
    if (ev.tieStop || ev.tieStart) {
      x += '<notations>' + (ev.tieStop ? '<tied type="stop"/>' : '') + (ev.tieStart ? '<tied type="start"/>' : '') + '</notations>';
    }
    return x + '</note>';
  }).join('\n');
}

const scorePart = (id, name, program, channel) => `<score-part id="${id}"><part-name>${esc(name)}</part-name>` +
  `<score-instrument id="${id}-I1"><instrument-name>${esc(name)}</instrument-name></score-instrument>` +
  `<midi-instrument id="${id}-I1"><midi-channel>${channel}</midi-channel><midi-program>${program + 1}</midi-program></midi-instrument></score-part>`;

/**
 * `tab` (optional): {strings, names} to add a tablature staff under the melody.
 * Added parts (`score.parts`) follow as parts of their own.
 */
export function toMusicXML(score, title = 'Untitled riff', { tab = null } = {}) {
  const measures = layoutMeasures(score);
  const frets = tab && score.notes.length ? scoreTab(score, tab.strings, tab.short) : null;
  const mu = score.beatsPerBar * DIV;
  const pitchXml = (midi) => {
    const p = spell(midi + (score.transpose || 0), fifths);
    return `<pitch><step>${p.step}</step>` + (p.alter ? `<alter>${p.alter}</alter>` : '') + `<octave>${p.octave}</octave></pitch>`;
  };
  const fifths = score.key.fifths;
  const inst = INSTRUMENTS[score.instrument] || INSTRUMENTS.piano;
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  out.push('<score-partwise version="4.0">');
  out.push(`<work><work-title>${esc(title)}</work-title></work>`);
  out.push('<identification><encoding><software>Riff Score</software>' +
    `<encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date></encoding></identification>`);
  const added = (score.parts || []).slice(0, 14);
  out.push('<part-list>' + scorePart('P1', inst.label, inst.program, 1) +
    added.map((p, k) => {
      const pi = INSTRUMENTS[p.instrument] || INSTRUMENTS.piano;
      return scorePart(`P${k + 2}`, p.label || pi.label, pi.program, k + 3); // channel 2: chords on playback
    }).join('') + '</part-list>');
  out.push('<part id="P1">');

  for (const m of measures) {
    out.push(`<measure number="${m.index + 1}">`);
    if (m.index === 0) {
      const clef = score.clef === 'bass' ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>';
      const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
      const tabAttrs = frets
        ? `<clef number="2"><sign>TAB</sign><line>5</line></clef><staff-details number="2"><staff-lines>${tab.strings.length}</staff-lines>` +
          tab.strings.slice().reverse().map((m, k) => `<staff-tuning line="${tab.strings.length - k}"><tuning-step>${STEPS[m % 12]}</tuning-step>` +
            ([1, 3, 6, 8, 10].includes(m % 12) ? '<tuning-alter>1</tuning-alter>' : '') + `<tuning-octave>${Math.floor(m / 12) - 1}</tuning-octave></staff-tuning>`).join('') +
          '</staff-details>'
        : '';
      out.push(`<attributes><divisions>${DIV}</divisions>` +
        `<key><fifths>${fifths}</fifths><mode>${score.key.mode}</mode></key>` +
        `<time><beats>${score.beatsPerBar}</beats><beat-type>4</beat-type></time>` +
        (frets ? '<staves>2</staves>' : '') +
        `<clef${frets ? ' number="1"' : ''}>${clef}</clef>${tabAttrs}` +
        (score.transpose ? `<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>${-Math.round(score.transpose / 12)}</octave-change></transpose>` : '') +
        '</attributes>');
      out.push('<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
        `<per-minute>${score.tempo}</per-minute></metronome></direction-type><sound tempo="${score.tempo}"/></direction>`);
    }
    const rep = score.repeats || [];
    if (rep.some((r) => r.start === m.index)) {
      out.push('<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
    }
    const pending = m.chords.filter((c) => c.root >= 0).slice();
    for (const ev of m.events) {
      // Place chord symbols that start within this event.
      while (pending.length && pending[0].pos < ev.start + ev.dur) {
        const c = pending.shift();
        out.push(harmonyXml(c, fifths, Math.max(0, c.pos - ev.start)));
      }
      if (ev.kind === 'rest') {
        out.push(`<note><rest${ev.measureRest ? ' measure="yes"' : ''}/><duration>${ev.dur}</duration><voice>1</voice>` +
          (ev.measureRest ? '' : `<type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`) + (frets ? '<staff>1</staff>' : '') + '</note>');
      } else {
        const p = spell(ev.midi + (score.transpose || 0), fifths);
        let x = `<note><pitch><step>${p.step}</step>` + (p.alter ? `<alter>${p.alter}</alter>` : '') +
          `<octave>${p.octave}</octave></pitch><duration>${ev.dur}</duration>`;
        if (ev.tieStop) x += '<tie type="stop"/>';
        if (ev.tieStart) x += '<tie type="start"/>';
        x += `<voice>1</voice><type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`;
        if (frets) x += '<staff>1</staff>';
        if (ev.tieStop || ev.tieStart) {
          x += '<notations>' + (ev.tieStop ? '<tied type="stop"/>' : '') + (ev.tieStart ? '<tied type="start"/>' : '') + '</notations>';
        }
        out.push(x + '</note>');
      }
    }
    if (frets) {
      // The same rhythm again on the tab staff, with string and fret for each note.
      out.push(`<backup><duration>${mu}</duration></backup>`);
      for (const ev of m.events) {
        if (ev.kind === 'rest') {
          out.push(`<note print-object="no"><rest${ev.measureRest ? ' measure="yes"' : ''}/><duration>${ev.dur}</duration><voice>2</voice>` +
            (ev.measureRest ? '' : `<type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`) + '<staff>2</staff></note>');
          continue;
        }
        const f = frets.get(ev.i);
        let x = `<note>${pitchXml(ev.midi)}<duration>${ev.dur}</duration>`;
        if (ev.tieStop) x += '<tie type="stop"/>';
        if (ev.tieStart) x += '<tie type="start"/>';
        x += `<voice>2</voice><type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}<staff>2</staff><notations>`;
        if (ev.tieStop) x += '<tied type="stop"/>';
        if (ev.tieStart) x += '<tied type="start"/>';
        x += `<technical><string>${tab.strings.length - f.string}</string><fret>${f.fret}</fret></technical></notations></note>`;
        out.push(x);
      }
    }
    const repEnd = rep.find((r) => r.end === m.index);
    if (repEnd) {
      out.push(`<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"${repEnd.times > 2 ? ` times="${repEnd.times}"` : ''}/></barline>`);
    } else if (m.index === measures.length - 1) {
      out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
    }
    out.push('</measure>');
  }
  out.push('</part>');

  const rep = score.repeats || [];
  added.forEach((p, k) => {
    out.push(`<part id="P${k + 2}">`);
    for (const m of layoutMeasures({ ...score, notes: p.notes || [] })) {
      out.push(`<measure number="${m.index + 1}">`);
      if (m.index === 0) {
        out.push(`<attributes><divisions>${DIV}</divisions>` +
          `<key><fifths>${fifths}</fifths><mode>${score.key.mode}</mode></key>` +
          `<time><beats>${score.beatsPerBar}</beats><beat-type>4</beat-type></time>` +
          `<clef>${p.clef === 'bass' ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>'}</clef>` +
          (p.transpose ? `<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>${-Math.round(p.transpose / 12)}</octave-change></transpose>` : '') +
          '</attributes>');
      }
      if (rep.some((r) => r.start === m.index)) out.push('<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
      out.push(eventsXml(m.events, p.transpose, fifths));
      const repEnd = rep.find((r) => r.end === m.index);
      if (repEnd) out.push(`<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"${repEnd.times > 2 ? ` times="${repEnd.times}"` : ''}/></barline>`);
      else if (m.index === measures.length - 1) out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      out.push('</measure>');
    }
    out.push('</part>');
  });
  out.push('</score-partwise>');
  return out.join('\n');
}
