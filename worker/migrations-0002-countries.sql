-- Adds the per-country table to an existing statistics database:
--   npx wrangler d1 execute riffscore-stats --remote --file=migrations-0002-countries.sql
CREATE TABLE IF NOT EXISTS countries (
  day     TEXT NOT NULL,
  country TEXT NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, country)
);
