// Technical details attached to feedback so bugs can be fixed without a
// back-and-forth. Nothing here identifies a person; the feedback form shows
// all of it before anything is sent.

import { APP_VERSION } from './config.js';

const errors = [];
const keep = (e) => {
  errors.push({ at: new Date().toISOString(), ...e });
  if (errors.length > 10) errors.shift();
};
// Strip the page's own address so only file names and line numbers remain.
const tidy = (s) => String(s || '').replace(location.origin, '').slice(0, 500);

window.addEventListener('error', (e) => keep({ message: tidy(e.message), where: `${tidy(e.filename)}:${e.lineno}:${e.colno}`, stack: tidy(e.error && e.error.stack) }));
window.addEventListener('unhandledrejection', (e) => keep({ message: tidy(e.reason && (e.reason.message || e.reason)), stack: tidy(e.reason && e.reason.stack) }));

/** Record an error the app caught and showed to the user (e.g. "Could not start recording"). */
export function noteError(where, err) {
  keep({ message: tidy(err && (err.message || err)), name: err && err.name, where, stack: tidy(err && err.stack) });
}

/** Snapshot of the app's state for a bug report. `extra` adds app context (view, score summary…). */
export function collectDiagnostics(extra = {}) {
  return {
    version: APP_VERSION,
    browser: navigator.userAgent,
    language: navigator.language,
    screen: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    window: `${innerWidth}×${innerHeight}`,
    installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    online: navigator.onLine,
    features: {
      microphone: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      mediaRecorder: typeof MediaRecorder !== 'undefined',
      audioWorklet: typeof AudioWorkletNode !== 'undefined',
      serviceWorker: 'serviceWorker' in navigator,
    },
    errors: errors.slice(),
    ...extra,
  };
}
