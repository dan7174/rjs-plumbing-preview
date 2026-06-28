// Stage 2 — Qualification.
//
// For every record touched this run, decide:
//   * Legitimate contractor?  (real business, has contactable info)
//   * Inside market?          (within radius of a market anchor)
//   * Correct trade?          (types include one of the market's trades)
//   * Active business?        (not permanently closed)
// Disqualified records are kept (One Record), flagged, and de-prioritized.

import { update, setTrades } from '../db/repository.js';
import { withinMarket } from '../util/geo.js';
import { normalizeTrade } from '../util/normalize.js';
import { getDiscoverySignals } from './discovery.js';

const TRADE_TYPE_MAP = {
  Plumber: ['plumber'],
  Electrician: ['electrician'],
  Hvac: ['hvac_contractor'],
  Roofer: ['roofing_contractor'],
  'General Contractor': ['general_contractor'],
};

export function runQualification({ db, market, runId, contractors, log }) {
  const stats = { evaluated: 0, qualified: 0, disqualified: 0, closed: 0 };

  const anchors = market.zones.flatMap((z) => z.anchorCities ?? []);
  const radius = market.qualification?.marketRadiusMiles ?? 25;
  const tradeTypes = new Set(
    market.trades.flatMap((t) => TRADE_TYPE_MAP[t] ?? [t.toLowerCase().replace(/\s+/g, '_')]),
  );

  for (const c of contractors) {
    stats.evaluated++;
    const signals = getDiscoverySignals(c.id);
    const types = signals?.types ?? [];
    const businessStatus = signals?.business_status ?? 'OPERATIONAL';

    const isActive = businessStatus === 'OPERATIONAL';
    const correctTrade = types.some((t) => tradeTypes.has(t));
    const inMarket = withinMarket(c, anchors, radius);
    // Legitimate = has a name and at least one contact path, and isn't an
    // obvious retail/store listing.
    const isStore = types.includes('hardware_store') || types.includes('store');
    const isLegit = Boolean(c.business_name && (c.phone || c.website)) && !isStore;

    const notes = [];
    if (!isActive) notes.push('Permanently closed');
    if (!correctTrade) notes.push(`Trade mismatch (types: ${types.join(', ') || 'none'})`);
    if (!inMarket) notes.push('Outside market radius');
    if (!isLegit) notes.push(isStore ? 'Retail store, not a contractor' : 'Missing contact info');

    const qualified = isActive && correctTrade && inMarket && isLegit;

    let status;
    if (!isActive) { status = 'closed'; stats.closed++; }
    else if (qualified) { status = 'qualified'; stats.qualified++; }
    else { status = 'disqualified'; stats.disqualified++; }

    // Determine primary trade from types when possible.
    let primaryTrade = c.primary_trade;
    if (correctTrade) {
      const matched = market.trades.find((t) =>
        (TRADE_TYPE_MAP[t] ?? [t.toLowerCase()]).some((tt) => types.includes(tt)));
      primaryTrade = normalizeTrade(matched ?? market.trades[0]);
    }

    update(c.id, {
      is_active: isActive ? 1 : 0,
      in_market: inMarket ? 1 : 0,
      is_legitimate: isLegit ? 1 : 0,
      primary_trade: primaryTrade ?? null,
      qualification_notes: notes.length ? notes.join('; ') : 'Passed all checks',
      status,
      stage: Math.max(c.stage ?? 1, 2),
    }, runId, db);

    if (qualified && primaryTrade) {
      setTrades(c.id, [{ trade: primaryTrade, is_primary: 1 }], db);
    }
  }

  log?.(`  Qualified ${stats.qualified}, disqualified ${stats.disqualified}, closed ${stats.closed}`);
  return stats;
}
