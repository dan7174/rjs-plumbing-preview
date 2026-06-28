// Stage 3 — Enrichment.
//
// Only qualified contractors are enriched (spend effort where it pays off).
// Pulls Place Details + provider-side signals: license, social profiles,
// service areas, residential/commercial, financing, website signals.

import { update, setServiceAreas, setSocialProfiles } from '../db/repository.js';

const enrichmentCache = new Map();

export async function runEnrichment({ db, provider, runId, contractors, log }) {
  const stats = { enriched: 0, skipped: 0 };

  for (const c of contractors) {
    if (c.status !== 'qualified') { stats.skipped++; continue; }

    const details = await provider.getDetails(c.place_id);
    const e = details?.details ?? null;
    enrichmentCache.set(c.id, e);

    if (!e) {
      update(c.id, { status: 'enriched', stage: Math.max(c.stage ?? 2, 3) }, runId, db);
      stats.enriched++;
      continue;
    }

    update(c.id, {
      license_number: e.license_number ?? c.license_number ?? null,
      license_status: e.license_status ?? c.license_status ?? null,
      serves_residential: e.serves_residential ? 1 : 0,
      serves_commercial: e.serves_commercial ? 1 : 0,
      offers_financing: e.offers_financing ? 1 : 0,
      status: 'enriched',
      stage: Math.max(c.stage ?? 2, 3),
    }, runId, db);

    if (Array.isArray(e.service_areas)) {
      setServiceAreas(c.id, e.service_areas.map((a) => ({ area_name: a, source: 'declared' })), db);
    }
    if (Array.isArray(e.social)) {
      setSocialProfiles(c.id, e.social, db);
    }
    stats.enriched++;
  }

  log?.(`  Enriched ${stats.enriched}, skipped ${stats.skipped}`);
  return stats;
}

export function getEnrichment(contractorId) {
  return enrichmentCache.get(contractorId) ?? null;
}
