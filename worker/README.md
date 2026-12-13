# Feedback relay (Cloudflare Worker)

Receives the app's feedback form and files it as a GitHub issue on
[tddtppr/riffscore](https://github.com/tddtppr/riffscore/issues).

- **Public:** the message and technical details (app version, browser, recent errors) become the issue.
- **Private, in Cloudflare:** the reply email (KV, deleted after 12 months) and any recording the person chose to attach (R2, deleted after 90 days by a lifecycle rule).
- **Not stored:** IP addresses. A salted hash is used for a one-hour rate limit (5 messages per hour) and then expires. There's also a daily cap (`DAILY_LIMIT`).
- **Spam protection:** [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/).

It also serves **anonymous usage statistics** (`POST /ping`, public `GET /stats`), stored in D1:

- The app sends only an event name: `open`, `transcribe` or `export`.
- A visitor is someone who transcribed a recording that day; they're counted once per day, with their country (Cloudflare's `request.cf.country`), using `hash(today's random salt + IP + User-Agent)`. The salt and hashes are deleted on the first ping of the next day and by a daily cron (00:05 UTC). Only daily totals are kept, and they're public.
- One visitor adds at most 20 opens and 50 transcriptions/exports per day.

This matches what the [privacy notice](../privacy.html) says. If you change what's collected or how long it's kept, update the notice too.

## Setup (once)

You need Node.js and a Cloudflare account with `riffscore.app` on it.

**Run every command below from this `worker` folder** (`cd worker` from the repo root). Wrangler reads `wrangler.toml` from the current folder; elsewhere it fails with *"Required Worker name missing"*.

1. **Log in:** `npx wrangler login`
2. **Storage:**
   ```sh
   npx wrangler kv namespace create FEEDBACK_KV      # put the printed id in wrangler.toml
   npx wrangler r2 bucket create riffscore-feedback
   npx wrangler r2 bucket lifecycle add riffscore-feedback delete-after-90-days --expire-days 90
   npx wrangler d1 create riffscore-stats            # put the printed database_id in wrangler.toml
   npx wrangler d1 execute riffscore-stats --remote --file=schema.sql
   ```
   Upgrading an existing database (added countries, December 2026): `npx wrangler d1 execute riffscore-stats --remote --file=migrations-0002-countries.sql`
3. **Turnstile:** Cloudflare dashboard → Turnstile → Add widget. Domains: `riffscore.app`, `www.riffscore.app` (and `localhost` for testing). Mode: *Managed*. Note the site key and the secret key.
4. **GitHub token:** GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: only `tddtppr/riffscore`. Permissions: **Issues: Read and write** (nothing else). Pick an expiry and set a reminder to renew it.
5. **Secrets:**
   ```sh
   npx wrangler secret put GITHUB_TOKEN       # the fine-grained token
   npx wrangler secret put TURNSTILE_SECRET   # the Turnstile secret key
   npx wrangler secret put IP_SALT            # any long random string, e.g. from: openssl rand -hex 32
   ```
6. **Deploy:** `npx wrangler deploy` (from this folder).
7. **Point the app at it:** in `js/config.js` set
   ```js
   export const FEEDBACK_URL = 'https://feedback.riffscore.app/feedback';
   export const TURNSTILE_SITEKEY = '<the Turnstile site key>';
   export const STATS_URL = 'https://feedback.riffscore.app';
   ```
   then commit and push.

## Finding an email or a recording

Each issue shows a *Feedback ID*.

- **Email:** `npx wrangler kv key get --binding FEEDBACK_KV "contact:<id>"`
- **Recording:** Cloudflare dashboard → R2 → `riffscore-feedback` → folder `<id>/`.

## Deletion requests

If someone asks for their data to be deleted, do all three:
1. Delete the issue: on GitHub, open the issue → *Delete issue*.
2. Delete the email: `npx wrangler kv key delete --binding FEEDBACK_KV "contact:<id>"`.
3. Delete the recording: in R2, delete the `<id>/` folder.

## Statistics

- Public numbers: <https://feedback.riffscore.app/stats> (shown in the app's footer and on `stats.html`).
- Raw totals: `npx wrangler d1 execute riffscore-stats --remote --command "SELECT * FROM counts ORDER BY day DESC LIMIT 40"`
- To turn statistics off, set `STATS_URL = ''` in `js/config.js`; the app then sends nothing.
