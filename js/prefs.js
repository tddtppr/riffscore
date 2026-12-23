// Preferences kept on this device (localStorage): the Settings dialog's choices.
// Other remembered choices (metronome, countdown, playback mix) stay next to
// their controls in app.js; they use the same riffscore.* keys.

import { tuningOf } from './tunings.js';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch { /* storage blocked */ }
};

// ---------- Reference pitch ----------

export const A4_MIN = 415, A4_MAX = 466;
/** The pitch A4 is tuned to, in Hz (440 unless changed). */
export function a4() {
  const v = Number(get('riffscore.a4'));
  return Number.isFinite(v) && v >= A4_MIN && v <= A4_MAX ? v : 440;
}
export function setA4(v) {
  const n = Math.round(Number(v) * 10) / 10;
  put('riffscore.a4', Number.isFinite(n) && n >= A4_MIN && n <= A4_MAX && n !== 440 ? n : null);
}

// ---------- Tunings ----------

/** The chosen tuning of an instrument (an entry of TUNINGS), or null for instruments without strings. */
export const tuning = (instrument) => tuningOf(instrument, get(`riffscore.tuning.${instrument}`));
export function setTuning(instrument, id) {
  const std = tuningOf(instrument, null);
  put(`riffscore.tuning.${instrument}`, !std || id === std.id ? null : id);
}

// ---------- Display ----------

export const THEMES = ['system', 'light', 'dark'];
export const theme = () => (THEMES.includes(get('riffscore.theme')) ? get('riffscore.theme') : 'system');
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
/**
 * Show the page in a theme: <html data-theme="dark"> when dark is chosen, or when
 * the device is dark and the choice is to follow it (the page's first script does the same).
 */
export function applyTheme(v = theme()) {
  const dark = v === 'dark' || (v === 'system' && !!darkQuery?.matches);
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
}
darkQuery?.addEventListener?.('change', () => applyTheme());
export function setTheme(v) {
  put('riffscore.theme', v === 'system' ? null : v);
  applyTheme(v);
}

/** Which instrument chord diagrams are drawn for: 'auto' (the take's, else guitar) or an instrument. */
export const DIAGRAM_FOR = ['auto', 'guitar', 'ukulele', 'mandolin', 'banjo'];
export const diagramFor = () => (DIAGRAM_FOR.includes(get('riffscore.diagramFor')) ? get('riffscore.diagramFor') : 'auto');
export const setDiagramFor = (v) => put('riffscore.diagramFor', v === 'auto' ? null : v);

// ---------- Reset ----------

/** Put the Settings dialog's choices back to their defaults (language and statistics choices are kept). */
export function resetPrefs() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (/^riffscore\.(tuning\.|a4$|theme$|diagramFor$|instrument$|sound$)/.test(k)) keys.push(k);
    }
  } catch { return; }
  keys.forEach((k) => put(k, null));
  applyTheme('system');
}
