// Anonymous, public usage statistics (D1 binding STATS_DB).
//
// The app sends only an event name: open, transcribe or export. A "visitor" is
// someone who transcribed a recording that day; they're counted once per day,
// with their country (from Cloudflare, per request), using a hash of (today's
// random salt + IP + browser);
// the salt and the hashes are deleted on the first ping of the next day, so
// nobody can be followed from one day to the next. Raw IPs are never stored.
// What's kept long-term is only the daily totals, which anyone can read at /stats.

export const EVENTS = ['open', 'transcribe', 'export'];
// One visitor can add at most this many of each event per day.
export const CAPS = { open: 20, transcribe: 50, export: 50 };
const DAYS = 30;
const CACHE_SECONDS = 300;
// Countries with fewer visitors than this over the 30 days are shown as "other",
// so small numbers can't point at anyone.
export const MIN_COUNTRY = 3;

/** Cloudflare's two-letter country code, or 'XX' when unknown (also Tor: T1). */
const countryCode = (c) => (/^[A-Z]{2}$/.test(c || '') && c !== 'T1' ? c : 'XX');

const day = (d = new Date()) => d.toISOString().slice(0, 10);

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes = 32) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function todaysSalt(db, today) {
  const ins = await db.prepare('INSERT OR IGNORE INTO salt (day, salt) VALUES (?, ?)').bind(today, randomHex()).run();
  if (ins.meta && ins.meta.changes) {
    // First ping of the day: forget everything that could link visitors.
    await db.batch([
      db.prepare('DELETE FROM salt WHERE day < ?').bind(today),
      db.prepare('DELETE FROM seen WHERE day < ?').bind(today),
    ]);
  }
  return (await db.prepare('SELECT salt FROM salt WHERE day = ?').bind(today).first()).salt;
}

/** Daily cron: delete old salts and hashes even on a day with no visitors. */
export async function forgetOld(db, now = new Date()) {
  const today = day(now);
  await db.batch([
    db.prepare('DELETE FROM salt WHERE day < ?').bind(today),
    db.prepare('DELETE FROM seen WHERE day < ?').bind(today),
  ]);
}

const bump = (db, today, event) =>
  db.prepare('INSERT INTO counts (day, event, n) VALUES (?, ?, 1) ON CONFLICT (day, event) DO UPDATE SET n = n + 1').bind(today, event);

/** Record one event. Returns true if it was counted. */
export async function recordEvent(db, event, ip, userAgent, now = new Date(), country = '') {
  if (!EVENTS.includes(event)) return false;
  const today = day(now);
  const salt = await todaysSalt(db, today);
  const hash = (await sha256(`${salt}|${ip}|${userAgent}`)).slice(0, 32);
  await db.prepare('INSERT OR IGNORE INTO seen (day, hash) VALUES (?, ?)').bind(today, hash).run();
  // `event` is one of EVENTS, so it's safe as a column name.
  const row = await db.prepare(`UPDATE seen SET ${event} = ${event} + 1 WHERE day = ? AND hash = ? AND ${event} < ? RETURNING ${event} AS n`)
    .bind(today, hash, CAPS[event]).first();
  if (!row) return false;
  const writes = [bump(db, today, event)];
  // Visitors are people who actually recorded something: count them (and their
  // country) on their first transcription of the day.
  const firstRecording = event === 'transcribe' && row.n === 1;
  if (firstRecording) writes.push(bump(db, today, 'visitors'));
  await db.batch(writes);
  if (firstRecording) {
    try {
      await db.prepare('INSERT INTO countries (day, country, n) VALUES (?, ?, 1) ON CONFLICT (day, country) DO UPDATE SET n = n + 1')
        .bind(today, countryCode(country)).run();
    } catch { /* table not created yet: counts still work */ }
  }
  return true;
}

/** Public totals: the last 30 days, and the last 7 days added up. */
export async function readStats(db, now = new Date()) {
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(day(new Date(now.getTime() - i * 86400000)));
  const { results } = await db.prepare('SELECT day, event, n FROM counts WHERE day >= ? ORDER BY day').bind(days[0]).all();
  const byDay = Object.fromEntries(days.map((d) => [d, { day: d, visitors: 0, open: 0, transcribe: 0, export: 0 }]));
  for (const r of results || []) if (byDay[r.day] && r.event in byDay[r.day]) byDay[r.day][r.event] = r.n;
  const list = days.map((d) => byDay[d]);
  const week = { visitors: 0, open: 0, transcribe: 0, export: 0 };
  for (const d of list.slice(-7)) for (const k of Object.keys(week)) week[k] += d[k];
  // Visitors per country over the 30 days; small groups only as a total.
  let countries = [], otherCountries = 0;
  try {
    const rows = (await db.prepare('SELECT country, SUM(n) AS n FROM countries WHERE day >= ? GROUP BY country ORDER BY n DESC, country').bind(days[0]).all()).results || [];
    for (const r of rows) {
      if (r.country !== 'XX' && r.n >= MIN_COUNTRY) countries.push({ country: r.country, visitors: r.n });
      else otherCountries += r.n;
    }
  } catch { countries = []; otherCountries = 0; }
  return { days: list, week, countries, otherCountries, minCountry: MIN_COUNTRY, updated: now.toISOString() };
}

const publicJson = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, ...extra },
  });

/** GET /stats: public. Cached for a few minutes in Cloudflare's edge cache only:
 * browsers are told to revalidate, because the zone's "Browser Cache TTL" setting
 * would otherwise stretch any max-age we send to hours. */
export async function handleStats(request, env, ctx) {
  const cache = typeof caches !== 'undefined' && caches.default;
  const key = new Request(new URL('/stats', request.url).href);
  let res = cache ? await cache.match(key) : null;
  if (!res) {
    res = publicJson(await readStats(env.STATS_DB));
    if (cache) {
      const put = cache.put(key, res.clone());
      if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put;
    }
  }
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-cache');
  return out;
}

/** POST /ping {"e": "open" | "transcribe" | "export"}. Sent as text/plain to avoid a preflight. */
export async function handlePing(request, env, cors) {
  let event = '';
  try {
    const text = await request.text();
    if (text.length > 200) throw new Error('too big');
    event = JSON.parse(text).e;
  } catch { /* fall through */ }
  if (!EVENTS.includes(event)) return new Response(JSON.stringify({ ok: false, error: 'unknown event' }), { status: 400, headers: { 'Content-Type': 'application/json', ...cors } });
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ua = request.headers.get('User-Agent') || '';
  const counted = await recordEvent(env.STATS_DB, event, ip, ua, new Date(), request.cf && request.cf.country);
  return new Response(null, { status: 204, headers: { ...cors, 'X-Counted': counted ? '1' : '0' } });
}
