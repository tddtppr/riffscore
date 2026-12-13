-- Riff Score anonymous usage statistics (D1). Apply with:
--   npx wrangler d1 execute riffscore-stats --remote --file=schema.sql

-- Public, aggregated daily totals. event: open | transcribe | export | visitors
-- (visitors = people who transcribed a recording that day, each counted once)
CREATE TABLE IF NOT EXISTS counts (
  day   TEXT NOT NULL,           -- YYYY-MM-DD (UTC)
  event TEXT NOT NULL,
  n     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event)
);

-- Today's random salt. Older salts are deleted on the first ping of each day,
-- so yesterday's hashes can no longer be linked to anyone.
CREATE TABLE IF NOT EXISTS salt (
  day  TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);

-- Today's visitors, as hash(salt + IP + browser). Used to count each visitor
-- once per day and to cap how much one visitor can add. Deleted with the salt.
CREATE TABLE IF NOT EXISTS seen (
  day        TEXT NOT NULL,
  hash       TEXT NOT NULL,
  open       INTEGER NOT NULL DEFAULT 0,
  transcribe INTEGER NOT NULL DEFAULT 0,
  export     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, hash)
);

-- Visitors (people who recorded something) per country per day: totals only.
-- country: Cloudflare's two-letter code for the request, XX if unknown.
CREATE TABLE IF NOT EXISTS countries (
  day     TEXT NOT NULL,
  country TEXT NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, country)
);
