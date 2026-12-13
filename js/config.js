// Deployment settings. Keep secrets out of here: this file is public.

export const APP_VERSION = '0.11.0';
export const REPO_URL = 'https://github.com/tddtppr/riffscore';

// Feedback relay (Cloudflare Worker in worker/). If FEEDBACK_URL is empty, the
// feedback form falls back to opening a pre-filled GitHub issue.
export const FEEDBACK_URL = 'https://feedback.riffscore.app/feedback';
export const TURNSTILE_SITEKEY = '0x4AAAAAAGtVqLSCs8aqQRY0'; // public Cloudflare Turnstile site key

// Anonymous usage statistics: the same Worker's base URL (it serves /ping and
// /stats). Empty = no pings are sent and no numbers are shown.
export const STATS_URL = 'https://feedback.riffscore.app';

export const CONTACT_EMAIL = 'privacy@riffscore.app';
