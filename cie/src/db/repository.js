// Repository — the only module that mutates contractors.
//
// Enforces "One Contractor. One Record.":
//   * upsertDiscovery() matches on Place ID first, then phone, then fuzzy name.
//   * Existing records are UPDATED (and changes journaled), never duplicated.
//   * merge() folds a duplicate into a survivor.
//   * archive()/markClosed() retire records without deleting history.

import { getDb, transaction } from './database.js';
import { contractorId, now, shortId } from '../util/ids.js';
import {
  normalizeBusinessName,
  normalizePhone,
  extractDomain,
} from '../util/normalize.js';

// Fields that, when changed, are worth journaling in contractor_history.
const TRACKED_FIELDS = [
  'business_name', 'phone', 'website', 'website_domain', 'email',
  'street', 'city', 'region', 'postal_code', 'latitude', 'longitude',
  'rating', 'review_count', 'is_legitimate', 'in_market', 'primary_trade',
  'is_active', 'license_number', 'license_status', 'serves_residential',
  'serves_commercial', 'offers_financing', 'estimated_crew_size',
  'travel_radius_miles', 'marketplace_readiness', 'marketplace_stars',
  'website_score', 'ai_visibility_score', 'outreach_priority', 'status',
  'stage', 'crm_status',
];

function journal(db, contractorId_, runId, changeType, field, oldVal, newVal, note) {
  db.prepare(
    `INSERT INTO contractor_history
       (contractor_id, run_id, change_type, field, old_value, new_value, note, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    contractorId_, runId ?? null, changeType, field ?? null,
    oldVal == null ? null : String(oldVal),
    newVal == null ? null : String(newVal),
    note ?? null, now(),
  );
}

/** Find an existing contractor that matches the candidate (dedup). */
export function findMatch(db, candidate) {
  // 1. Strongest signal: Google Place ID.
  if (candidate.place_id) {
    const byPlace = db
      .prepare('SELECT * FROM contractors WHERE place_id = ? AND merged_into IS NULL')
      .get(candidate.place_id);
    if (byPlace) return byPlace;
  }
  // 2. Phone number.
  const phone = normalizePhone(candidate.phone);
  if (phone) {
    const byPhone = db
      .prepare('SELECT * FROM contractors WHERE phone_normalized = ? AND merged_into IS NULL')
      .get(phone);
    if (byPhone) return byPhone;
  }
  // 3. Fuzzy: same normalized name in the same city.
  const normName = normalizeBusinessName(candidate.business_name);
  if (normName && candidate.city) {
    const byName = db
      .prepare(
        `SELECT * FROM contractors
         WHERE normalized_name = ? AND lower(city) = lower(?) AND merged_into IS NULL`,
      )
      .get(normName, candidate.city);
    if (byName) return byName;
  }
  return null;
}

/**
 * Add a freshly discovered business or update the existing record.
 * Returns { contractor, created } where `created` is true for new records.
 */
export function upsertDiscovery(candidate, runId, db = getDb()) {
  return transaction(db, () => {
    const existing = findMatch(db, candidate);
    const ts = now();

    const fields = {
      business_name: candidate.business_name,
      normalized_name: normalizeBusinessName(candidate.business_name),
      phone: candidate.phone ?? null,
      phone_normalized: normalizePhone(candidate.phone),
      website: candidate.website ?? null,
      website_domain: extractDomain(candidate.website),
      email: candidate.email ?? null,
      street: candidate.street ?? null,
      city: candidate.city ?? null,
      region: candidate.region ?? null,
      postal_code: candidate.postal_code ?? null,
      country: candidate.country ?? 'US',
      latitude: candidate.latitude ?? null,
      longitude: candidate.longitude ?? null,
      rating: candidate.rating ?? null,
      review_count: candidate.review_count ?? 0,
      place_id: candidate.place_id ?? null,
      source: candidate.source ?? 'google_places',
    };

    if (!existing) {
      const id = contractorId();
      const cols = Object.keys(fields);
      db.prepare(
        `INSERT INTO contractors
           (id, ${cols.join(', ')}, stage, status, crm_status,
            first_run_id, last_run_id, created_at, updated_at, last_seen_at)
         VALUES
           (?, ${cols.map(() => '?').join(', ')}, 1, 'discovered', 'new',
            ?, ?, ?, ?, ?)`,
      ).run(id, ...cols.map((c) => fields[c]), runId, runId, ts, ts, ts);

      journal(db, id, runId, 'created', null, null, candidate.business_name, 'Discovered');
      return { contractor: getById(id, db), created: true };
    }

    // Update existing — only overwrite with non-null values, journal real diffs.
    const updates = [];
    const params = [];
    for (const [k, v] of Object.entries(fields)) {
      if (v == null) continue;
      // The Place ID is a permanent identity key. Once a record has one, a
      // differently-keyed duplicate (matched by phone/name) must NOT clobber
      // it — that would orphan enrichment that keys off the canonical Place ID.
      if (k === 'place_id' && existing.place_id) continue;
      if (existing[k] !== v) {
        if (TRACKED_FIELDS.includes(k)) {
          journal(db, existing.id, runId, 'updated', k, existing[k], v, null);
        }
        updates.push(`${k} = ?`);
        params.push(v);
      }
    }
    // Always refresh provenance.
    updates.push('last_run_id = ?', 'last_seen_at = ?', 'updated_at = ?');
    params.push(runId, ts, ts);
    // A previously-archived/closed business that reappears is reactivated.
    if (existing.status === 'archived' || existing.status === 'closed') {
      updates.push("status = 'discovered'", 'archived_at = NULL');
      journal(db, existing.id, runId, 'reactivated', 'status', existing.status, 'discovered', 'Reappeared in search');
    }
    params.push(existing.id);
    db.prepare(`UPDATE contractors SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    return { contractor: getById(existing.id, db), created: false };
  });
}

/** Patch arbitrary fields on a contractor, journaling tracked changes. */
export function update(id, patch, runId, db = getDb()) {
  return transaction(db, () => {
    const existing = getById(id, db);
    if (!existing) throw new Error(`Contractor not found: ${id}`);
    const updates = [];
    const params = [];
    for (const [k, v] of Object.entries(patch)) {
      if (existing[k] === v) continue;
      if (TRACKED_FIELDS.includes(k)) {
        journal(db, id, runId, 'updated', k, existing[k], v, null);
      }
      updates.push(`${k} = ?`);
      params.push(v);
    }
    if (!updates.length) return existing;
    updates.push('updated_at = ?', 'last_run_id = ?');
    params.push(now(), runId ?? existing.last_run_id);
    params.push(id);
    db.prepare(`UPDATE contractors SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    return getById(id, db);
  });
}

export function setTrades(id, trades, db = getDb()) {
  db.prepare('DELETE FROM contractor_trades WHERE contractor_id = ?').run(id);
  for (const t of trades) {
    db.prepare(
      'INSERT OR REPLACE INTO contractor_trades (contractor_id, trade, is_primary) VALUES (?, ?, ?)',
    ).run(id, t.trade, t.is_primary ? 1 : 0);
  }
}

export function setServiceAreas(id, areas, db = getDb()) {
  for (const a of areas) {
    db.prepare(
      'INSERT OR REPLACE INTO contractor_service_areas (contractor_id, area_name, source) VALUES (?, ?, ?)',
    ).run(id, a.area_name, a.source ?? 'inferred');
  }
}

export function setSocialProfiles(id, profiles, db = getDb()) {
  for (const p of profiles) {
    db.prepare(
      'INSERT OR REPLACE INTO contractor_social (contractor_id, platform, url) VALUES (?, ?, ?)',
    ).run(id, p.platform, p.url);
  }
}

export function addLocation(id, loc, db = getDb()) {
  db.prepare(
    `INSERT INTO contractor_locations
       (id, contractor_id, label, street, city, region, postal_code, latitude, longitude, is_primary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    shortId('loc'), id, loc.label ?? null, loc.street ?? null, loc.city ?? null,
    loc.region ?? null, loc.postal_code ?? null, loc.latitude ?? null,
    loc.longitude ?? null, loc.is_primary ? 1 : 0,
  );
}

/** Merge a duplicate into a survivor. The loser keeps a pointer for audit. */
export function merge(survivorId, duplicateId, runId, db = getDb()) {
  return transaction(db, () => {
    if (survivorId === duplicateId) return;
    for (const table of ['contractor_trades', 'contractor_service_areas', 'contractor_social', 'contractor_locations']) {
      db.prepare(`UPDATE OR IGNORE ${table} SET contractor_id = ? WHERE contractor_id = ?`)
        .run(survivorId, duplicateId);
      db.prepare(`DELETE FROM ${table} WHERE contractor_id = ?`).run(duplicateId);
    }
    db.prepare("UPDATE contractors SET merged_into = ?, status = 'archived', archived_at = ?, updated_at = ? WHERE id = ?")
      .run(survivorId, now(), now(), duplicateId);
    journal(db, survivorId, runId, 'merged', null, duplicateId, survivorId, `Merged duplicate ${duplicateId}`);
  });
}

export function archive(id, reason, runId, db = getDb()) {
  const existing = getById(id, db);
  if (!existing) return;
  db.prepare("UPDATE contractors SET status = 'archived', archived_at = ?, updated_at = ? WHERE id = ?")
    .run(now(), now(), id);
  journal(db, id, runId, 'archived', 'status', existing.status, 'archived', reason ?? null);
}

export function markClosed(id, runId, db = getDb()) {
  const existing = getById(id, db);
  if (!existing) return;
  db.prepare("UPDATE contractors SET status = 'closed', is_active = 0, archived_at = ?, updated_at = ? WHERE id = ?")
    .run(now(), now(), id);
  journal(db, id, runId, 'closed', 'status', existing.status, 'closed', 'Detected as closed');
}

// --- Reads -----------------------------------------------------------------

export function getById(id, db = getDb()) {
  return db.prepare('SELECT * FROM contractors WHERE id = ?').get(id) ?? null;
}

export function getByPlaceId(placeId, db = getDb()) {
  return db.prepare('SELECT * FROM contractors WHERE place_id = ?').get(placeId) ?? null;
}

export function getFullProfile(id, db = getDb()) {
  const contractor = getById(id, db);
  if (!contractor) return null;
  return {
    ...contractor,
    ai_summary: contractor.ai_summary ? JSON.parse(contractor.ai_summary) : null,
    trades: db.prepare('SELECT trade, is_primary FROM contractor_trades WHERE contractor_id = ?').all(id),
    service_areas: db.prepare('SELECT area_name, source FROM contractor_service_areas WHERE contractor_id = ?').all(id),
    locations: db.prepare('SELECT * FROM contractor_locations WHERE contractor_id = ?').all(id),
    social: db.prepare('SELECT platform, url FROM contractor_social WHERE contractor_id = ?').all(id),
    history: db.prepare('SELECT * FROM contractor_history WHERE contractor_id = ? ORDER BY id DESC LIMIT 50').all(id),
  };
}

export function listContractors({ status, trade, limit = 100, orderBy = 'marketplace_readiness DESC' } = {}, db = getDb()) {
  const where = ['merged_into IS NULL'];
  const params = [];
  if (status) { where.push('status = ?'); params.push(status); }
  if (trade) { where.push('primary_trade = ?'); params.push(trade); }
  const safeOrder = /^[a-z_]+ (ASC|DESC)$/i.test(orderBy) ? orderBy : 'updated_at DESC';
  return db
    .prepare(`SELECT * FROM contractors WHERE ${where.join(' AND ')} ORDER BY ${safeOrder} NULLS LAST LIMIT ?`)
    .all(...params, limit);
}

/** All live (non-merged, non-closed) contractors — used by maintenance sweeps. */
export function allLive(db = getDb()) {
  return db.prepare("SELECT * FROM contractors WHERE merged_into IS NULL AND status != 'closed'").all();
}
