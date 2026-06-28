// Market orchestrator — runs the full pipeline for one market sweep:
//   Discovery -> Qualification -> Enrichment -> Intelligence -> Maintenance.
//
// This is the "think like a marketplace owner" loop. It never rebuilds the
// database; each run adds/updates/merges/archives and refreshes intelligence.

import { readFileSync } from 'node:fs';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getDb } from '../db/database.js';
import { runId as newRunId, now } from '../util/ids.js';
import { createPlacesProvider } from '../providers/placesProvider.js';
import { runDiscovery } from './discovery.js';
import { runQualification } from './qualification.js';
import { runEnrichment } from './enrichment.js';
import { runIntelligence } from './intelligence.js';
import { runMaintenance } from './maintenance.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MARKETS_DIR = join(__dirname, '..', 'markets');

export function loadMarket(keyOrPath) {
  const path = isAbsolute(keyOrPath)
    ? keyOrPath
    : keyOrPath.endsWith('.json')
      ? keyOrPath
      : join(MARKETS_DIR, `${keyOrPath}.json`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Contractors whose record was created or refreshed during this run. */
function touchedThisRun(db, runId) {
  return db
    .prepare('SELECT * FROM contractors WHERE last_run_id = ? AND merged_into IS NULL')
    .all(runId);
}

export async function runMarket(marketKey, { db = getDb(), provider = createPlacesProvider(), log = () => {} } = {}) {
  const market = loadMarket(marketKey);
  const runId = newRunId();
  const startedAt = now();

  db.prepare('INSERT INTO runs (id, market, started_at, status) VALUES (?, ?, ?, ?)')
    .run(runId, market.key, startedAt, 'running');

  log(`\n▶ Run ${runId} — ${market.name} (provider: ${provider.name})`);

  try {
    log('\n[1/4] Discovery');
    const discovery = await runDiscovery({ db, market, provider, runId, log });

    const touched = touchedThisRun(db, runId);

    log('\n[2/4] Qualification');
    const qualification = runQualification({ db, market, runId, contractors: touched, log });

    log('\n[3/4] Enrichment');
    const refreshed1 = touchedThisRun(db, runId);
    const enrichment = await runEnrichment({ db, provider, runId, contractors: refreshed1, log });

    log('\n[4/4] Intelligence');
    const refreshed2 = touchedThisRun(db, runId);
    const intelligence = runIntelligence({ db, runId, contractors: refreshed2, log });

    log('\n[maintenance] Living-database sweep');
    const maintenance = runMaintenance({ db, market, runId, runStartedAt: startedAt, log });

    const stats = { discovery, qualification, enrichment, intelligence, maintenance };
    db.prepare('UPDATE runs SET finished_at = ?, status = ?, stats_json = ? WHERE id = ?')
      .run(now(), 'completed', JSON.stringify(stats), runId);

    return { runId, market: market.key, stats };
  } catch (err) {
    db.prepare('UPDATE runs SET finished_at = ?, status = ?, stats_json = ? WHERE id = ?')
      .run(now(), 'failed', JSON.stringify({ error: String(err?.message ?? err) }), runId);
    throw err;
  }
}
