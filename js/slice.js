// Choosing a section of an opened audio file: the time helpers and the
// waveform overview behind the "Choose a section" dialog. Pure functions; the
// dialog itself is in app.js.

/** Files longer than this (seconds) ask which part to use; shorter ones open whole. */
export const SLICE_FROM = 45;
/** The part picked at first: this many seconds from the start. */
export const SLICE_DEFAULT = 120;
/** The shortest section allowed (seconds). */
export const SLICE_MIN = 2;

/** Seconds as m:ss.s (1:05.3); whole seconds drop the decimal. */
export function fmtTime(t) {
  const tenths = Math.round(Math.max(0, t) * 10);
  const m = Math.floor(tenths / 600), s = (tenths % 600) / 10;
  const ss = Number.isInteger(s) ? String(s).padStart(2, '0') : s.toFixed(1).padStart(4, '0');
  return `${m}:${ss}`;
}

/** Parse "1:05.3", "1:05" or plain seconds ("65.3") into seconds, or NaN. */
export function parseTime(str) {
  const s = String(str).trim().replace(',', '.');
  const m = /^(?:(\d+):)?(\d+(?:\.\d*)?)$/.exec(s);
  if (!m) return NaN;
  const sec = Number(m[2]);
  if (m[1] === undefined) return sec;
  return sec < 60 ? Number(m[1]) * 60 + sec : NaN;
}

/**
 * A section kept inside the file and at least SLICE_MIN long. `moved` says
 * which end the user changed ('start' or 'end'): the other end gives way.
 */
export function clampSection(start, end, duration, moved = 'end') {
  const min = Math.min(SLICE_MIN, duration);
  start = Math.max(0, Math.min(start, duration));
  end = Math.max(0, Math.min(end, duration));
  if (end - start < min) {
    if (moved === 'start') {
      end = Math.min(duration, start + min);
      start = end - min;
    } else {
      start = Math.max(0, end - min);
      end = start + min;
    }
  }
  return { start, end };
}

/** The section first picked in a file of `duration` seconds. */
export const defaultSection = (duration) => ({ start: 0, end: Math.min(duration, SLICE_DEFAULT) });

/** Waveform overview: for each of `cols` columns, the peak level (0..1) over the channels. */
export function peaks(channels, cols) {
  const n = channels[0].length, out = new Float32Array(cols);
  const per = n / cols, step = Math.max(1, Math.floor(per / 64)); // ~64 samples looked at a column
  for (let c = 0; c < cols; c++) {
    const a = Math.floor(c * per), z = Math.min(n, Math.floor((c + 1) * per));
    let p = 0;
    for (const ch of channels) for (let i = a; i < z; i += step) { const v = Math.abs(ch[i]); if (v > p) p = v; }
    out[c] = p;
  }
  return out;
}

/**
 * Samples start..end (seconds) of each channel, with a short fade in and out
 * so the cut doesn't click.
 */
export function sectionChannels(channels, sampleRate, start, end, fade = 0.01) {
  const a = Math.max(0, Math.round(start * sampleRate));
  const z = Math.min(channels[0].length, Math.round(end * sampleRate));
  const f = Math.min(Math.round(fade * sampleRate), Math.floor((z - a) / 2));
  return channels.map((ch) => {
    const out = ch.slice(a, z);
    for (let i = 0; i < f; i++) {
      const g = i / f;
      out[i] *= g;
      out[out.length - 1 - i] *= g;
    }
    return out;
  });
}
