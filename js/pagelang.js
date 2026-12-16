// Language for the privacy notice and statistics page. They follow the app's
// choice (the same localStorage key), or ?lang=xx in the address for one visit,
// so a translated notice can link to the English original.

import { pickLang, loadLanguage, translatePage, t, LANG_KEY } from './i18n.js';

/** Translate this page; returns the language used. */
export async function translateThisPage() {
  const asked = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage blocked */ }
  const lang = await loadLanguage(pickLang(navigator.languages || [], asked || saved), 'pages');
  document.documentElement.lang = lang;
  document.title = t(document.title);
  const note = document.getElementById('tr-note');
  if (note) note.hidden = lang === 'en';
  translatePage(document.body);
  document.documentElement.classList.remove('i18n-wait');
  return lang;
}
