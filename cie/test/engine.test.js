// Integration test for the full pipeline against the mock provider.
// Uses an isolated temp database so it never touches the real data/ dir.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';

const DB_PATH = join(tmpdir(), `cie-test-${process.pid}.db`);
process.env.CIE_DB_PATH = DB_PATH;
delete process.env.GOOGLE_PLACES_API_KEY; // force mock provider

const { getDb, closeDb } = await import('../src/db/database.js');
const { runMarket } = await import('../src/pipeline/runMarket.js');
const { listContractors, getByPlaceId, getFullProfile } = await import('../src/db/repository.js');

let db;
before(() => { db = getDb(DB_PATH); });
after(() => {
  closeDb();
  for (const ext of ['', '-wal', '-shm']) { try { rmSync(DB_PATH + ext); } catch {} }
});

test('first run discovers, qualifies, enriches, and scores', async () => {
  const { stats } = await runMarket('willamette-valley-plumbing', { db });
  assert.ok(stats.discovery.created >= 7, 'should create the discovered businesses');
  assert.ok(stats.qualification.qualified >= 5, 'should qualify the real plumbers');
  assert.ok(stats.qualification.disqualified >= 1, 'hardware store should be disqualified');
  assert.ok(stats.qualification.closed >= 1, 'closed business should be flagged closed');
  assert.ok(stats.intelligence.scored >= 5);
});

test('dedup: near-duplicate RJS listing does not create a second record', () => {
  // Both fixtures share the same phone; only one canonical record should exist
  // and it must retain its canonical Place ID (not the duplicate's).
  const rjs = getByPlaceId('ChIJ-rjs-plumbing-albany', db);
  assert.ok(rjs, 'canonical RJS record exists by its Place ID');
  const dupe = getByPlaceId('ChIJ-rjs-plumbing-dupe', db);
  assert.equal(dupe, null, 'duplicate Place ID should not have its own record');
});

test('RJS Plumbing qualifies as a strong marketplace candidate', () => {
  const rjs = getByPlaceId('ChIJ-rjs-plumbing-albany', db);
  const profile = getFullProfile(rjs.id, db);
  assert.equal(profile.status, 'scored');
  assert.equal(profile.primary_trade, 'Plumber');
  assert.ok(profile.marketplace_stars >= 4, `expected >=4 stars, got ${profile.marketplace_stars}`);
  assert.ok(profile.ai_summary && profile.ai_summary.summary.length > 0, 'AI summary populated');
  assert.ok(profile.service_areas.length > 0, 'enrichment added service areas');
});

test('out-of-market and wrong-trade businesses are rejected', () => {
  const hardware = getByPlaceId('ChIJ-albany-hardware', db);
  assert.equal(hardware.status, 'disqualified');
  // Portland is outside every searched zone, so it is never even discovered.
  assert.equal(getByPlaceId('ChIJ-portland-plumber', db), null);
});

test('second run is idempotent — updates, never duplicates', async () => {
  const before = listContractors({ limit: 1000 }, db).length;
  const { stats } = await runMarket('willamette-valley-plumbing', { db });
  const after = listContractors({ limit: 1000 }, db).length;
  assert.equal(after, before, 'record count must be stable across runs');
  assert.equal(stats.discovery.created, 0, 'no new records on a repeat sweep');
  assert.ok(stats.discovery.updated > 0, 'existing records are refreshed');
});
