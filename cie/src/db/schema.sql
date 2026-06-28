-- ============================================================================
-- Contractor Intelligence Engine (CIE) v5 — Database Schema
--
-- Guiding principle: ONE CONTRACTOR. ONE RECORD.
--   * Every contractor is keyed by a permanent internal id AND a Google Place ID.
--   * Future runs ADD / UPDATE / MERGE / ARCHIVE. They never rebuild from scratch.
--   * Every meaningful change is journaled in contractor_history (living database).
-- ============================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- contractors — one permanent profile per business.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractors (
  id                       TEXT PRIMARY KEY,              -- internal Contractor ID (permanent)
  place_id                 TEXT UNIQUE,                   -- Google Place ID (permanent external key)

  -- Business Information (Stage 1 — Discovery)
  business_name            TEXT NOT NULL,
  normalized_name          TEXT NOT NULL,                 -- for dedup / fuzzy matching
  phone                    TEXT,
  phone_normalized         TEXT,                          -- digits-only, for dedup
  website                  TEXT,
  website_domain           TEXT,
  email                    TEXT,

  -- Primary location
  street                   TEXT,
  city                     TEXT,
  region                   TEXT,                          -- state / province
  postal_code              TEXT,
  country                  TEXT,
  latitude                 REAL,
  longitude                REAL,

  -- Google Metrics
  rating                   REAL,
  review_count             INTEGER DEFAULT 0,

  -- Qualification (Stage 2)
  is_legitimate            INTEGER,                       -- 0/1/NULL (NULL = not yet evaluated)
  in_market                INTEGER,
  primary_trade            TEXT,
  is_active                INTEGER,
  qualification_notes      TEXT,

  -- Enrichment (Stage 3)
  license_number           TEXT,
  license_status           TEXT,
  serves_residential       INTEGER,
  serves_commercial        INTEGER,
  offers_financing         INTEGER,
  estimated_crew_size      INTEGER,
  travel_radius_miles      INTEGER,

  -- Intelligence (Stage 4)
  ai_summary               TEXT,                          -- JSON blob (see intelligence/aiSummary.js)
  marketplace_readiness    REAL,                          -- 0-100
  marketplace_stars        INTEGER,                       -- 1-5
  marketplace_tier         TEXT,                          -- human label
  website_score            REAL,                          -- 0-100
  ai_visibility_score      REAL,                          -- 0-100
  outreach_priority        INTEGER,                       -- 1 (highest) .. 5 (lowest)

  -- Lifecycle / CRM
  stage                    INTEGER NOT NULL DEFAULT 1,    -- highest pipeline stage reached (1-4)
  status                   TEXT NOT NULL DEFAULT 'discovered',
                                                          -- discovered | qualified | disqualified
                                                          -- | enriched | scored | archived | closed
  crm_status               TEXT NOT NULL DEFAULT 'new',   -- new | contacted | engaged | invited | onboarded | declined

  -- Provenance / freshness
  source                   TEXT,                          -- e.g. 'google_places'
  first_run_id             TEXT,
  last_run_id              TEXT,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  last_seen_at             TEXT,                          -- last run that still found this business
  archived_at              TEXT,

  merged_into              TEXT REFERENCES contractors(id) -- set when a duplicate is merged away
);

CREATE INDEX IF NOT EXISTS idx_contractors_normalized_name ON contractors(normalized_name);
CREATE INDEX IF NOT EXISTS idx_contractors_phone           ON contractors(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_contractors_status          ON contractors(status);
CREATE INDEX IF NOT EXISTS idx_contractors_trade           ON contractors(primary_trade);
CREATE INDEX IF NOT EXISTS idx_contractors_city            ON contractors(city);

-- ----------------------------------------------------------------------------
-- contractor_trades — a contractor may serve multiple trades.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_trades (
  contractor_id  TEXT NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  trade          TEXT NOT NULL,
  is_primary     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (contractor_id, trade)
);

-- ----------------------------------------------------------------------------
-- contractor_service_areas — cities / zones a contractor serves.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_service_areas (
  contractor_id  TEXT NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  area_name      TEXT NOT NULL,
  source         TEXT,                                    -- 'website' | 'inferred' | 'declared'
  PRIMARY KEY (contractor_id, area_name)
);

-- ----------------------------------------------------------------------------
-- contractor_locations — multi-location businesses (yards, branches).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_locations (
  id             TEXT PRIMARY KEY,
  contractor_id  TEXT NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  label          TEXT,
  street         TEXT,
  city           TEXT,
  region         TEXT,
  postal_code    TEXT,
  latitude       REAL,
  longitude      REAL,
  is_primary     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_locations_contractor ON contractor_locations(contractor_id);

-- ----------------------------------------------------------------------------
-- contractor_social — social profiles discovered during enrichment.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_social (
  contractor_id  TEXT NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  platform       TEXT NOT NULL,                           -- facebook | instagram | linkedin | yelp | ...
  url            TEXT NOT NULL,
  PRIMARY KEY (contractor_id, platform)
);

-- ----------------------------------------------------------------------------
-- contractor_history — the living database. Every meaningful change journaled.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contractor_history (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  contractor_id  TEXT NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  run_id         TEXT,
  change_type    TEXT NOT NULL,                           -- created | updated | merged | archived
                                                          -- | reactivated | closed | relocated
  field          TEXT,
  old_value      TEXT,
  new_value      TEXT,
  note           TEXT,
  changed_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_contractor ON contractor_history(contractor_id);
CREATE INDEX IF NOT EXISTS idx_history_run        ON contractor_history(run_id);

-- ----------------------------------------------------------------------------
-- runs — every market sweep. Used to avoid duplicate searches & to report.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS runs (
  id             TEXT PRIMARY KEY,
  market         TEXT NOT NULL,
  started_at     TEXT NOT NULL,
  finished_at    TEXT,
  status         TEXT NOT NULL DEFAULT 'running',         -- running | completed | failed
  stats_json     TEXT
);

-- ----------------------------------------------------------------------------
-- searched_zones — dedup ledger so we never re-search the same zone+trade
-- inside a single run / market sweep.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS searched_zones (
  run_id         TEXT NOT NULL,
  zone_key       TEXT NOT NULL,                           -- e.g. 'plumber::albany-or'
  searched_at    TEXT NOT NULL,
  result_count   INTEGER DEFAULT 0,
  PRIMARY KEY (run_id, zone_key)
);
