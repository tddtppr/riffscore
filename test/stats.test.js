import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/src/index.js';
import { recordEvent, readStats, forgetOld, CAPS } from '../worker/src/stats.js';

/** A small D1 look-alike on top of Node's built-in SQLite. */
function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

const env = (db) => ({ STATS_DB: db, ALLOWED_ORIGINS: 'https://riffscore.app' });
const ping = (e, { origin = 'https://riffscore.app', ip = '1.2.3.4', ua = 'Firefox' } = {}) =>
  new Request('https://feedback.riffscore.app/ping', { method: 'POST', body: JSON.stringify({ e }), headers: { Origin: origin, 'CF-Connecting-IP': ip, 'User-Agent': ua, 'Content-Type': 'text/plain' } });

test('stats: counts events and visitors once per day', async () => {
  const db = makeD1();
  for (let i = 0; i < 3; i++) assert.equal((await worker.fetch(ping('open'), env(db))).status, 204);
  await worker.fetch(ping('open', { ip: '5.6.7.8' }), env(db));
  await worker.fetch(ping('transcribe'), env(db));
  await worker.fetch(ping('export'), env(db));
  const res = await worker.fetch(new Request('https://feedback.riffscore.app/stats'), env(db));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(res.headers.get('Cache-Control'), 'no-cache'); // browsers revalidate; only the edge caches
  const s = await res.json();
  assert.equal(s.days.length, 30);
  // Only the person who transcribed something is a visitor.
  assert.deepEqual(s.week, { visitors: 1, open: 4, transcribe: 1, export: 1 });
});

test('stats: visitors per country, counted once per day, small groups hidden', async () => {
  const db = makeD1();
  for (let i = 0; i < 4; i++) await recordEvent(db, 'transcribe', `10.0.0.${i}`, 'x', new Date(), 'DE');
  await recordEvent(db, 'transcribe', '10.0.0.0', 'x', new Date(), 'DE'); // same person again: not a new visitor
  await recordEvent(db, 'open', '10.0.0.9', 'x', new Date(), 'DE'); // only opened the app: not a visitor
  for (let i = 0; i < 3; i++) await recordEvent(db, 'transcribe', `10.1.0.${i}`, 'x', new Date(), 'FR');
  await recordEvent(db, 'transcribe', '10.2.0.1', 'x', new Date(), 'IS'); // a single visitor: only in "other"
  await recordEvent(db, 'transcribe', '10.3.0.1', 'x', new Date(), 'T1'); // Tor/unknown
  const s = await readStats(db);
  assert.deepEqual(s.countries, [{ country: 'DE', visitors: 4 }, { country: 'FR', visitors: 3 }]);
  assert.equal(s.otherCountries, 2);
  assert.equal(s.week.visitors, 9);
  assert.ok(!JSON.stringify(s).includes('IS'), 'small groups never leave the server');
});

test('stats: one visitor cannot inflate the numbers', async () => {
  const db = makeD1();
  for (let i = 0; i < CAPS.transcribe + 10; i++) await recordEvent(db, 'transcribe', '1.1.1.1', 'x');
  assert.equal((await readStats(db)).week.transcribe, CAPS.transcribe);
});

test('stats: no IP stored, and yesterday\'s hashes are deleted', async () => {
  const db = makeD1();
  const yesterday = new Date(Date.now() - 86400000);
  await recordEvent(db, 'transcribe', '203.0.113.9', 'Safari', yesterday, 'NL');
  await recordEvent(db, 'transcribe', '203.0.113.9', 'Safari', new Date(), 'NL');
  const dump = JSON.stringify(['counts', 'salt', 'seen', 'countries'].map((t) => db.raw.prepare(`SELECT * FROM ${t}`).all()));
  assert.ok(!dump.includes('203.0.113.9') && !dump.includes('Safari'), 'no raw IP or browser stored');
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(db.raw.prepare('SELECT day FROM seen').all().every((r) => r.day === today), 'old hashes gone');
  assert.ok(db.raw.prepare('SELECT day FROM salt').all().every((r) => r.day === today), 'old salt gone');
  const s = await readStats(db);
  assert.equal(s.week.visitors, 2, 'counted on both days (totals are kept)');
});

test('stats: rejects other origins and unknown events', async () => {
  const db = makeD1();
  assert.equal((await worker.fetch(ping('open', { origin: 'https://evil.example' }), env(db))).status, 403);
  assert.equal((await worker.fetch(ping('hack'), env(db))).status, 400);
  assert.equal((await worker.fetch(new Request('https://feedback.riffscore.app/ping', { method: 'POST', body: 'x'.repeat(500), headers: { Origin: 'https://riffscore.app' } }), env(db))).status, 400);
  assert.equal((await readStats(db)).week.open, 0);
});

test('stats: the daily cron forgets old hashes even with no visitors', async () => {
  const db = makeD1();
  await recordEvent(db, 'transcribe', '1.1.1.1', 'x', new Date(Date.now() - 86400000));
  await worker.scheduled({}, { STATS_DB: db });
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS c FROM seen').get().c, 0);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS c FROM salt').get().c, 0);
  assert.equal((await readStats(db)).week.visitors, 1, 'totals are kept');
});
