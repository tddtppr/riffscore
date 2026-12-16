// Feedback form. With the Cloudflare relay configured (config.js), feedback is
// posted to it and becomes a GitHub issue; the email and any attached take stay
// private. Without it, the form opens a pre-filled GitHub issue instead.

import { FEEDBACK_URL, TURNSTILE_SITEKEY, REPO_URL } from './config.js';
import { collectDiagnostics } from './diagnostics.js';
import { t, N_ } from './i18n.js';

const $ = (id) => document.getElementById(id);
const PROMPTS = {
  bug: N_('What happened? What did you expect?'),
  transcription: N_('What came out wrong? (e.g. wrong chords in bar 3, tempo doubled)'),
  idea: N_('What would you like Riff Score to do?'),
};
const TITLES = { bug: 'Bug', transcription: 'Transcription', idea: 'Idea' };

let type = 'bug';
let ctx = null; // {getContext, getTake, toast}
let turnstileToken = '';
let turnstileWidget = null;
let busy = false;

const relay = () => !!FEEDBACK_URL;

function setType(kind) {
  type = t;
  document.querySelectorAll('.fb-types button').forEach((b) => {
    const on = b.dataset.type === t;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on);
  });
  $('fb-prompt').textContent = t(PROMPTS[kind]);
  if (t === 'transcription' && !$('fb-attach').disabled) $('fb-attach').checked = true;
}

function diagnostics() {
  return collectDiagnostics(ctx.getContext());
}

/** Cloudflare Turnstile (spam protection), loaded only when the form opens with the relay on. */
function loadTurnstile() {
  if (!relay() || !TURNSTILE_SITEKEY) return;
  const render = () => {
    if (turnstileWidget !== null) { window.turnstile.reset(turnstileWidget); return; }
    turnstileWidget = window.turnstile.render('#fb-turnstile', {
      sitekey: TURNSTILE_SITEKEY,
      size: 'flexible',
      callback: (t) => { turnstileToken = t; },
      'expired-callback': () => { turnstileToken = ''; },
    });
  };
  if (window.turnstile) { render(); return; }
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = render;
  s.onerror = () => status(t('Could not load the spam check. Check your connection and try again.'), true);
  document.head.append(s);
}

function status(msg, error = false) {
  $('fb-status').textContent = msg;
  $('fb-status').classList.toggle('error', error);
}

export function initFeedback(o) {
  ctx = o;
  document.querySelectorAll('.fb-types button').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));
  $('fb-cancel').addEventListener('click', () => $('feedback-dlg').close());
  $('fb-form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('fb-attach').addEventListener('change', () => { $('fb-diag').textContent = JSON.stringify(diagnostics(), null, 2); });
}

export function openFeedback(initialType) {
  const take = ctx.getTake();
  document.querySelectorAll('.fb-relay').forEach((el) => (el.hidden = !relay()));
  $('feedback-dlg').querySelector('.fb-github').hidden = relay();
  $('fb-attach').disabled = !take;
  $('fb-attach').checked = false;
  $('fb-attach').parentElement.title = take ? '' : t('Open a riff first to attach it');
  $('fb-send').textContent = relay() ? t('Send') : t('Continue on GitHub');
  status('');
  setType(initialType || (take ? 'transcription' : 'bug'));
  $('fb-diag').textContent = JSON.stringify(diagnostics(), null, 2);
  $('feedback-dlg').showModal();
  loadTurnstile();
  $('fb-message').focus();
}

async function send() {
  if (busy) return;
  const message = $('fb-message').value.trim();
  if (message.length < 5) { status(t('Please describe it in a few words.'), true); $('fb-message').focus(); return; }
  const diag = diagnostics();

  if (!relay()) {
    // Fallback: a pre-filled GitHub issue (no email, no recording).
    const body = `${message}\n\n<details><summary>Technical details</summary>\n\n\`\`\`json\n${JSON.stringify(diag, null, 2)}\n\`\`\`\n</details>`;
    const url = `${REPO_URL}/issues/new?labels=feedback&title=${encodeURIComponent(`[${TITLES[type]}] ${message.slice(0, 60)}`)}&body=${encodeURIComponent(body.slice(0, 6000))}`;
    window.open(url, '_blank', 'noopener');
    $('feedback-dlg').close();
    $('fb-message').value = '';
    return;
  }

  const email = $('fb-email').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('That email address doesn’t look right.'), true); $('fb-email').focus(); return; }
  if (TURNSTILE_SITEKEY && !turnstileToken) { status(t('One moment: the spam check is still running.'), true); return; }

  const fd = new FormData();
  fd.set('type', type);
  fd.set('message', message);
  if (email) fd.set('email', email);
  fd.set('diagnostics', JSON.stringify(diag));
  fd.set('turnstile', turnstileToken);
  const take = $('fb-attach').checked ? ctx.getTake() : null;
  if (take) {
    fd.set('consent', 'yes'); // ticking the box is the consent to send the recording
    fd.set('settings', JSON.stringify(take.settings));
    fd.set('audio', take.blob, `take.${(take.blob.type.match(/mp4|ogg|wav/) || ['webm'])[0].replace('mp4', 'm4a')}`);
  }

  busy = true;
  $('fb-send').disabled = true;
  status(take ? t('Sending (with the recording)…') : t('Sending…'));
  try {
    const res = await fetch(FEEDBACK_URL, { method: 'POST', body: fd });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) throw new Error(out.error || `HTTP ${res.status}`);
    $('feedback-dlg').close();
    $('fb-message').value = '';
    $('fb-email').value = '';
    ctx.toast(out.issue ? t('Thanks! Your feedback is issue #{n}.', { n: out.issue }) : t('Thanks for your feedback!'), 4000);
  } catch (err) {
    status(t('Sorry, that didn’t go through ({error}). Please try again in a moment.', { error: err.message }), true);
    if (turnstileWidget !== null && window.turnstile) { window.turnstile.reset(turnstileWidget); turnstileToken = ''; }
  } finally {
    busy = false;
    $('fb-send').disabled = false;
  }
}
