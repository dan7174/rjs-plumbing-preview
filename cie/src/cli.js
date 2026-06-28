#!/usr/bin/env node
// Contractor Intelligence Engine — command-line interface.
//
//   cie run <market>      Run the full pipeline for a market (default: willamette-valley-plumbing)
//   cie list [opts]       List contractors (--status, --trade, --limit)
//   cie show <id|place>   Show one contractor's full profile + history
//   cie stats             Database-wide summary
//   cie runs              Recent run history
//
// Runs with zero config on mock data. Set GOOGLE_PLACES_API_KEY to go live.

import { getDb, closeDb } from './db/database.js';
import { runMarket } from './pipeline/runMarket.js';
import {
  getFullProfile, getById, getByPlaceId, listContractors,
} from './db/repository.js';

const args = process.argv.slice(2);
const cmd = args[0] ?? 'help';

function flag(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const stars = (n) => '★'.repeat(n || 0) + '☆'.repeat(5 - (n || 0));

async function main() {
  const db = getDb();

  switch (cmd) {
    case 'run': {
      const market = args[1] && !args[1].startsWith('--') ? args[1] : 'willamette-valley-plumbing';
      const result = await runMarket(market, { db, log: (m) => console.log(m) });
      console.log('\n──────────────────────────────────────────────');
      console.log(`✓ Run complete: ${result.runId}`);
      console.log(JSON.stringify(result.stats, null, 2));
      console.log('\nTop marketplace-ready contractors:');
      printTable(listContractors({ status: 'scored', limit: 5 }, db));
      break;
    }

    case 'list': {
      const rows = listContractors({
        status: flag('status'),
        trade: flag('trade'),
        limit: Number(flag('limit', 50)),
      }, db);
      printTable(rows);
      console.log(`\n${rows.length} contractor(s).`);
      break;
    }

    case 'show': {
      const idArg = args[1];
      if (!idArg) return fail('Usage: cie show <contractorId|placeId>');
      const base = getById(idArg, db) ?? getByPlaceId(idArg, db);
      if (!base) return fail(`Not found: ${idArg}`);
      printProfile(getFullProfile(base.id, db));
      break;
    }

    case 'stats': {
      printStats(db);
      break;
    }

    case 'runs': {
      const rows = db.prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 10').all();
      for (const r of rows) {
        console.log(`${r.id}  ${r.market}  ${r.status}  ${r.started_at}`);
      }
      break;
    }

    default:
      printHelp();
  }
}

function printTable(rows) {
  if (!rows.length) { console.log('  (none)'); return; }
  console.log(
    '  ' +
    pad('READINESS', 11) + pad('STARS', 7) + pad('PRIO', 6) +
    pad('NAME', 34) + pad('CITY', 12) + 'TIER',
  );
  for (const c of rows) {
    console.log(
      '  ' +
      pad(c.marketplace_readiness != null ? String(c.marketplace_readiness) : '-', 11) +
      pad(stars(c.marketplace_stars), 7) +
      pad(c.outreach_priority != null ? `P${c.outreach_priority}` : '-', 6) +
      pad(truncate(c.business_name, 32), 34) +
      pad(c.city ?? '-', 12) +
      (c.marketplace_tier ?? c.status),
    );
  }
}

function printProfile(p) {
  if (!p) return;
  const line = (label, val) => console.log(`  ${pad(label + ':', 22)}${val ?? '—'}`);
  console.log(`\n${p.business_name}  [${p.id}]`);
  console.log('─'.repeat(60));
  line('Place ID', p.place_id);
  line('Status / Stage', `${p.status} / stage ${p.stage}`);
  line('CRM', p.crm_status);
  line('Phone', p.phone);
  line('Website', p.website);
  line('Address', [p.street, p.city, p.region, p.postal_code].filter(Boolean).join(', '));
  line('Trade', p.primary_trade);
  line('Trades', p.trades.map((t) => t.trade + (t.is_primary ? '*' : '')).join(', '));
  line('Service areas', p.service_areas.map((a) => a.area_name).join(', '));
  line('Social', p.social.map((s) => s.platform).join(', '));
  line('Rating', p.rating != null ? `${p.rating}★ (${p.review_count} reviews)` : null);
  line('License', p.license_number ? `${p.license_number} (${p.license_status})` : null);
  line('Res / Comm', `${p.serves_residential ? 'Residential' : ''} ${p.serves_commercial ? 'Commercial' : ''}`.trim());
  line('Financing', p.offers_financing ? 'Yes' : 'No');
  console.log('─'.repeat(60));
  line('Website score', p.website_score);
  line('AI visibility', p.ai_visibility_score);
  line('Readiness', p.marketplace_readiness != null ? `${p.marketplace_readiness}/100  ${stars(p.marketplace_stars)}  ${p.marketplace_tier}` : null);
  line('Outreach priority', p.outreach_priority ? `P${p.outreach_priority}` : null);
  line('Est. crew', p.estimated_crew_size);
  line('Travel radius', p.travel_radius_miles ? `${p.travel_radius_miles} mi` : null);

  if (p.ai_summary) {
    console.log('\n  AI Contractor Summary');
    console.log('  ' + '─'.repeat(40));
    console.log('  ' + wrap(p.ai_summary.summary, 70).join('\n  '));
    console.log(`\n  Ideal jobs: ${p.ai_summary.ideal_jobs?.join(', ')}`);
    console.log(`  Likely customer: ${p.ai_summary.likely_customer}`);
    console.log(`  Strengths: ${p.ai_summary.strengths?.join('; ')}`);
    console.log(`  Weaknesses: ${p.ai_summary.weaknesses?.join('; ') || 'none noted'}`);
    console.log(`  Recommended leads: ${p.ai_summary.recommended_lead_types?.join(', ')}`);
  }

  if (p.qualification_notes) {
    console.log(`\n  Qualification: ${p.qualification_notes}`);
  }
  console.log(`\n  History (most recent ${Math.min(p.history.length, 8)}):`);
  for (const h of p.history.slice(0, 8)) {
    const what = h.field ? `${h.field}: ${h.old_value ?? '∅'} → ${h.new_value ?? '∅'}` : (h.note ?? '');
    console.log(`    ${h.changed_at.slice(0, 19)}  ${pad(h.change_type, 12)} ${what}`);
  }
}

function printStats(db) {
  const total = db.prepare('SELECT COUNT(*) n FROM contractors WHERE merged_into IS NULL').get().n;
  console.log(`\nContractor Intelligence Database`);
  console.log('─'.repeat(40));
  console.log(`Total live records: ${total}`);
  console.log('\nBy status:');
  for (const r of db.prepare("SELECT status, COUNT(*) n FROM contractors WHERE merged_into IS NULL GROUP BY status ORDER BY n DESC").all()) {
    console.log(`  ${pad(r.status, 16)} ${r.n}`);
  }
  console.log('\nBy marketplace tier:');
  for (const r of db.prepare("SELECT marketplace_tier t, COUNT(*) n FROM contractors WHERE merged_into IS NULL AND marketplace_tier IS NOT NULL GROUP BY marketplace_tier ORDER BY n DESC").all()) {
    console.log(`  ${pad(r.t, 20)} ${r.n}`);
  }
  console.log('\nOutreach queue (priority 1-2, fresh leads):');
  const queue = db.prepare("SELECT business_name, city, outreach_priority, marketplace_stars FROM contractors WHERE merged_into IS NULL AND outreach_priority <= 2 AND crm_status = 'new' ORDER BY outreach_priority, marketplace_readiness DESC LIMIT 10").all();
  for (const c of queue) {
    console.log(`  P${c.outreach_priority}  ${stars(c.marketplace_stars)}  ${c.business_name} (${c.city})`);
  }
  const merged = db.prepare('SELECT COUNT(*) n FROM contractors WHERE merged_into IS NOT NULL').get().n;
  console.log(`\nMerged duplicates: ${merged}`);
}

// --- formatting helpers ----------------------------------------------------
function pad(s, n) { s = String(s ?? ''); return s.length >= n ? s.slice(0, n - 1) + ' ' : s + ' '.repeat(n - s.length); }
function truncate(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function wrap(s, n) {
  const words = String(s ?? '').split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > n) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w; }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}
function fail(msg) { console.error(msg); process.exitCode = 1; }

function printHelp() { printHelpText(); }
function printHelpText() {
  console.log(`Contractor Intelligence Engine (CIE) v5

Usage:
  cie run [market]        Run the full pipeline (default: willamette-valley-plumbing)
  cie list [--status s] [--trade t] [--limit n]
  cie show <id|placeId>   Full contractor profile + change history
  cie stats               Database summary & outreach queue
  cie runs                Recent run history

Data source: mock (set GOOGLE_PLACES_API_KEY to use live Google Places).`);
}

main()
  .then(() => closeDb())
  .catch((err) => { console.error(err); closeDb(); process.exit(1); });
