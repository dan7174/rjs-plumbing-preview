// Unit tests for the pure helpers and scoring functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeBusinessName, normalizePhone, extractDomain } from '../src/util/normalize.js';
import { distanceMiles, withinMarket } from '../src/util/geo.js';
import { scoreMarketplaceReadiness } from '../src/scoring/marketplaceReadiness.js';
import { scoreOutreachPriority } from '../src/scoring/outreachPriority.js';

test('normalizeBusinessName strips suffixes/punctuation for dedup', () => {
  assert.equal(normalizeBusinessName('RJS Plumbing LLC'), 'rjs plumbing');
  assert.equal(normalizeBusinessName('RJS Plumbing'), 'rjs plumbing');
  assert.equal(normalizeBusinessName('Cascade Plumbing & Mechanical, Inc.'), 'cascade plumbing mechanical');
});

test('normalizePhone reduces US numbers to 10-digit core', () => {
  assert.equal(normalizePhone('(503) 990-0070'), '5039900070');
  assert.equal(normalizePhone('503-990-0070'), '5039900070');
  assert.equal(normalizePhone('+1 503 990 0070'), '5039900070');
  assert.equal(normalizePhone('123'), null);
});

test('extractDomain normalizes hosts', () => {
  assert.equal(extractDomain('https://www.RJSPlumbing.com/contact'), 'rjsplumbing.com');
  assert.equal(extractDomain('rjsplumbing.com'), 'rjsplumbing.com');
  assert.equal(extractDomain(null), null);
});

test('distanceMiles is ~0 for same point and sane between cities', () => {
  const albany = { latitude: 44.6365, longitude: -123.1059 };
  const portland = { latitude: 45.5152, longitude: -122.6784 };
  assert.ok(distanceMiles(albany, albany) < 0.001);
  const d = distanceMiles(albany, portland);
  assert.ok(d > 55 && d < 75, `expected ~64mi, got ${d}`);
});

test('withinMarket respects radius', () => {
  const anchors = [{ latitude: 44.6365, longitude: -123.1059 }]; // Albany
  assert.equal(withinMarket({ latitude: 44.5646, longitude: -123.262 }, anchors, 35), true); // Corvallis
  assert.equal(withinMarket({ latitude: 45.5152, longitude: -122.6784 }, anchors, 35), false); // Portland
});

test('marketplace readiness maps to correct star tiers', () => {
  const strong = scoreMarketplaceReadiness(
    { rating: 4.6, review_count: 184, is_legitimate: 1, phone: 'x' },
    { license_status: 'Active', serves_residential: true, serves_commercial: true, offers_financing: true },
    { websiteScore: 90, aiVisibilityScore: 85 },
  );
  assert.ok(strong.stars >= 4, `expected >=4 stars, got ${strong.stars}`);
  assert.ok(strong.score >= 70);

  const weak = scoreMarketplaceReadiness(
    { rating: 0, review_count: 0, is_legitimate: 0 },
    null,
    { websiteScore: 0, aiVisibilityScore: 0 },
  );
  assert.equal(weak.stars, 1);
  assert.equal(weak.tier, 'Do Not Invite');
});

test('outreach priority favors fresh, ready leads and deprioritizes onboarded', () => {
  const ready = { crm_status: 'new' };
  assert.equal(scoreOutreachPriority(ready, { stars: 5 }).priority, 1);
  const onboarded = { crm_status: 'onboarded' };
  assert.equal(scoreOutreachPriority(onboarded, { stars: 5 }).priority, 5);
});
