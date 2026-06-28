// Stage 1 — Discovery.
//
// Walks the market as zones -> anchor cities -> nearby communities, searching
// each (trade, place) combination exactly once per run (searched_zones ledger
// prevents duplicate searches). Every result is upserted into the permanent
// database — new businesses are added, known ones are refreshed.

import { now } from '../util/ids.js';
import { upsertDiscovery } from '../db/repository.js';

function zoneKey(trade, place) {
  return `${trade}::${(place.name || '').toLowerCase().replace(/\s+/g, '-')}-${(place.region || '').toLowerCase()}`;
}

export async function runDiscovery({ db, market, provider, runId, log }) {
  const stats = { searched: 0, skippedDuplicateSearch: 0, found: 0, created: 0, updated: 0 };

  const places = [];
  for (const zone of market.zones) {
    for (const city of zone.anchorCities ?? []) places.push({ ...city, zone: zone.key, kind: 'anchor' });
    for (const c of zone.nearbyCommunities ?? []) places.push({ ...c, zone: zone.key, kind: 'community' });
  }

  for (const trade of market.trades) {
    for (const place of places) {
      const key = zoneKey(trade, place);
      const already = db.prepare('SELECT 1 FROM searched_zones WHERE run_id = ? AND zone_key = ?').get(runId, key);
      if (already) { stats.skippedDuplicateSearch++; continue; }

      const results = await provider.searchText({
        query: `${trade} in ${place.name}, ${place.region}`,
        location: place,
        radiusMiles: market.qualification?.marketRadiusMiles ?? 25,
      });

      db.prepare('INSERT OR REPLACE INTO searched_zones (run_id, zone_key, searched_at, result_count) VALUES (?, ?, ?, ?)')
        .run(runId, key, now(), results.length);
      stats.searched++;
      stats.found += results.length;

      for (const r of results) {
        const candidate = {
          ...r,
          source: provider.name,
          _types: r.types,
          _business_status: r.business_status,
        };
        const { contractor, created } = upsertDiscovery(candidate, runId, db);
        if (created) stats.created++; else stats.updated++;

        // Stash raw discovery signals for the qualification stage to read,
        // without polluting the contractors table.
        stashSignals(db, contractor.id, r);
      }
      log?.(`  ${trade} @ ${place.name}: ${results.length} found`);
    }
  }
  return stats;
}

// Lightweight in-memory-per-run signal cache (types & business_status from the
// provider) so qualification can judge trade/active without another API call.
const SIGNALS = new Map();
function stashSignals(db, contractorId, raw) {
  SIGNALS.set(contractorId, {
    types: raw.types ?? [],
    business_status: raw.business_status ?? 'OPERATIONAL',
  });
}
export function getDiscoverySignals(contractorId) {
  return SIGNALS.get(contractorId) ?? null;
}
