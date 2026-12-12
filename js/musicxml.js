// MusicXML 4.0 (partwise) export. Opens in MuseScore, Finale, Sibelius, Dorico, etc.

import { DIV, layoutMeasures } from './score.js';
import { QUALITY_BY_ID, spell, pcName, INSTRUMENTS } from './theory.js';

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

function harmonyXml(chord, fifths, offset) {
  const name = pcName(chord.root, fifths);
  const q = QUALITY_BY_ID[chord.quality] || QUALITY_BY_ID[''];
  let x = '<harmony><root><root-step>' + name[0] + '</root-step>';
  if (name.length > 1) x += `<root-alter>${name[1] === '#' ? 1 : -1}</root-alter>`;
  x += `</root><kind text="${esc(chord.quality)}">${q.xml}</kind>`;
  if (offset) x += `<offset>${offset}</offset>`;
  return x + '</harmony>';
}

export function toMusicXML(score, title = 'Untitled riff') {
  const measures = layoutMeasures(score);
  const fifths = score.key.fifths;
  const inst = INSTRUMENTS[score.instrument] || INSTRUMENTS.piano;
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  out.push('<score-partwise version="4.0">');
  out.push(`<work><work-title>${esc(title)}</work-title></work>`);
  out.push('<identification><encoding><software>Riff Score</software>' +
    `<encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date></encoding></identification>`);
  out.push(`<part-list><score-part id="P1"><part-name>${esc(inst.label)}</part-name>` +
    `<score-instrument id="P1-I1"><instrument-name>${esc(inst.label)}</instrument-name></score-instrument>` +
    `<midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>${inst.program + 1}</midi-program></midi-instrument>` +
    '</score-part></part-list>');
  out.push('<part id="P1">');

  for (const m of measures) {
    out.push(`<measure number="${m.index + 1}">`);
    if (m.index === 0) {
      const clef = score.clef === 'bass' ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>';
      out.push(`<attributes><divisions>${DIV}</divisions>` +
        `<key><fifths>${fifths}</fifths><mode>${score.key.mode}</mode></key>` +
        `<time><beats>${score.beatsPerBar}</beats><beat-type>4</beat-type></time>` +
        `<clef>${clef}</clef>` +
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
          (ev.measureRest ? '' : `<type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`) + '</note>');
      } else {
        const p = spell(ev.midi + (score.transpose || 0), fifths);
        let x = `<note><pitch><step>${p.step}</step>` + (p.alter ? `<alter>${p.alter}</alter>` : '') +
          `<octave>${p.octave}</octave></pitch><duration>${ev.dur}</duration>`;
        if (ev.tieStop) x += '<tie type="stop"/>';
        if (ev.tieStart) x += '<tie type="start"/>';
        x += `<voice>1</voice><type>${ev.type}</type>${'<dot/>'.repeat(ev.dots)}`;
        if (ev.tieStop || ev.tieStart) {
          x += '<notations>' + (ev.tieStop ? '<tied type="stop"/>' : '') + (ev.tieStart ? '<tied type="start"/>' : '') + '</notations>';
        }
        out.push(x + '</note>');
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
  out.push('</part></score-partwise>');
  return out.join('\n');
}
