# Contractor Intelligence Engine (CIE) v5

**The data engine behind HomeBidPros.**

CIE continuously **builds, maintains, and enriches** the contractor database
that powers HomeBidPros' onboarding, matching, CRM, and analytics. It thinks
like a marketplace owner, not a one-time scraper:

> **One Contractor. One Record.** Every search *adds, updates, merges, or
> archives* — it never rebuilds the database from scratch.

This is a runnable MVP of that engine. It ships with a built-in mock data
source so the **entire pipeline runs with zero setup and no API keys**, and a
live Google Places adapter that activates automatically when a key is present.

---

## Quick start

Requires **Node.js ≥ 22.5** (uses the built-in `node:sqlite` — no `npm install`).

```bash
cd cie

# Run the full pipeline for the example market (mock data)
node src/cli.js run

# Inspect the resulting database
node src/cli.js stats
node src/cli.js list --status scored
node src/cli.js show ChIJ-rjs-plumbing-albany

# Tests
npm test
```

To run against **live Google Places**, set a key — nothing else changes:

```bash
export GOOGLE_PLACES_API_KEY=...   # Places API (v1)
node src/cli.js run willamette-valley-plumbing
```

---

## How it works — the four-stage pipeline

Each market sweep (`cie run <market>`) walks the market as
**Metro → Zones → Anchor Cities → Nearby Communities**, searching each
`(trade, place)` pair exactly once (a `searched_zones` ledger prevents
duplicate searches), then runs every touched record through four stages:

| Stage | Module | What it does |
|-------|--------|--------------|
| **1 — Discovery** | `pipeline/discovery.js` | Collect name, Place ID, website, phone, rating, reviews, address. Upsert into the permanent DB (add new / refresh known). |
| **2 — Qualification** | `pipeline/qualification.js` | Decide: legitimate? in-market (geo radius)? correct trade? active? Disqualified records are kept and flagged — never deleted. |
| **3 — Enrichment** | `pipeline/enrichment.js` | For qualified records: license, social profiles, service areas, residential/commercial, financing, website signals. |
| **4 — Intelligence** | `pipeline/intelligence.js` | Generate Website Score, AI Visibility Score, **Marketplace Readiness (1–5★)**, Outreach Priority, and the AI Contractor Summary. |

A final **maintenance sweep** (`pipeline/maintenance.js`) delivers the
"Living Database" behaviors: it flags in-market contractors that stopped
appearing, auto-closes them after repeated misses, reactivates ones that
reappear, and counts rating/review churn — all journaled, never destructive.

---

## "One Contractor. One Record." — how dedup works

`db/repository.js` is the **only** module that writes contractors. On every
discovery it looks for an existing match, in priority order:

1. **Google Place ID** (the permanent external key)
2. **Phone number** (normalized to its 10-digit core)
3. **Fuzzy name + city** (business name normalized: suffixes/punctuation stripped)

A match is **updated** (every tracked field change is journaled in
`contractor_history`); only a genuinely new business is **inserted**. The
canonical Place ID is never overwritten by a differently-keyed duplicate, and
`merge()` can fold one record into another while preserving full audit history.

> The mock fixtures include a deliberate near-duplicate of RJS Plumbing (same
> phone, different Place ID). The test suite asserts it collapses into a single
> record — see `test/engine.test.js`.

---

## Scoring

| Score | Range | Drives |
|-------|-------|--------|
| **Website Score** | 0–100 | SSL, mobile, booking, depth |
| **AI Visibility Score** | 0–100 | Review depth + web presence + social + licensing |
| **Marketplace Readiness** | 0–100 → **1–5★** | Reputation · Legitimacy · Visibility · Fit |
| **Outreach Priority** | P1–P5 | Readiness **×** CRM status (fresh, ready leads first) |

Star tiers: ★★★★★ Marketplace Ready · ★★★★ Strong Candidate ·
★★★ Needs Review · ★★ Limited Fit · ★ Do Not Invite.

The **AI Contractor Summary** (`intelligence/aiSummary.js`) produces the
human-readable profile: ideal jobs, likely customer, strengths, weaknesses,
recommended lead types, travel radius, estimated crew size, and marketplace
fit. It's deterministic today; the module is the single seam to swap in an LLM.

---

## Data model

A permanent profile per business in `contractors`, with satellite tables for
trades, service areas, locations, social profiles, an append-only
`contractor_history` journal (Historical Updates), and `runs` / `searched_zones`
ledgers. Full schema: [`src/db/schema.sql`](src/db/schema.sql).

```
contractors ─┬─ contractor_trades
             ├─ contractor_service_areas
             ├─ contractor_locations
             ├─ contractor_social
             └─ contractor_history   (every change, every run)
```

---

## Defining a market

Markets are JSON — see
[`src/markets/willamette-valley-plumbing.json`](src/markets/willamette-valley-plumbing.json):

```jsonc
{
  "key": "willamette-valley-plumbing",
  "trades": ["Plumber"],
  "qualification": { "marketRadiusMiles": 35 },
  "zones": [
    { "key": "mid-valley",
      "anchorCities": [ { "name": "Albany", "region": "OR", "latitude": 44.6365, "longitude": -123.1059 } ],
      "nearbyCommunities": [ { "name": "Lebanon", "region": "OR", "latitude": 44.5365, "longitude": -122.9078 } ] }
  ]
}
```

Drop a new file in `src/markets/` and run `cie run <key>` to onboard a market.

---

## CLI reference

```
cie run [market]        Run the full pipeline (default: willamette-valley-plumbing)
cie list [--status s] [--trade t] [--limit n]
cie show <id|placeId>   Full contractor profile + change history
cie stats               Database summary & outreach queue
cie runs                Recent run history
```

---

## Status & roadmap

This MVP implements the full discover → qualify → enrich → score → maintain
loop on a real (SQLite) database with dedup, journaling, and an idempotent
re-run. Natural next steps: a live website crawler for richer Stage-3 signals,
CCB/state-license API verification, an LLM-backed AI summary, and a scheduler
to run sweeps on a cadence.
