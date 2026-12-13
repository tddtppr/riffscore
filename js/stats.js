// Anonymous usage statistics. Sends only an event name ('open', 'transcribe',
// 'export'): no ID, no cookie, nothing stored on the device except the user's
// own opt-out choice. Totals are public (stats.html). See privacy.html §5.
import { STATS_URL } from './config.js';

const OPT_KEY = 'riffscore.stats';

export const statsEnabled = () => !!STATS_URL;

/** The browser asked not to be tracked (Global Privacy Control / Do Not Track). */
export const browserOptOut = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';

export function optedOut() {
  try { return localStorage.getItem(OPT_KEY) === 'off'; } catch { return false; }
}

export function setOptOut(off) {
  try { if (off) localStorage.setItem(OPT_KEY, 'off'); else localStorage.removeItem(OPT_KEY); } catch { /* private mode */ }
}

export function ping(event) {
  if (!STATS_URL || browserOptOut() || optedOut()) return;
  try {
    // text/plain keeps it a "simple" request (no CORS preflight).
    fetch(`${STATS_URL}/ping`, { method: 'POST', body: JSON.stringify({ e: event }), headers: { 'Content-Type': 'text/plain' }, keepalive: true, mode: 'cors', credentials: 'omit' }).catch(() => {});
  } catch { /* never let statistics break the app */ }
}

export async function fetchStats() {
  if (!STATS_URL) return null;
  try {
    const res = await fetch(`${STATS_URL}/stats`, { credentials: 'omit' });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

const fmt = (n) => n.toLocaleString();

/** "This week: 214 visits · 630 riffs transcribed · 95 exports" */
export function weekLine(s) {
  const w = s.week;
  return `This week: ${fmt(w.visitors)} ${w.visitors === 1 ? 'visit' : 'visits'} · ${fmt(w.transcribe)} ${w.transcribe === 1 ? 'riff' : 'riffs'} transcribed · ${fmt(w.export)} ${w.export === 1 ? 'export' : 'exports'}`;
}
