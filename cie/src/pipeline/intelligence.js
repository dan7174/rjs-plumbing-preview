// Stage 4 — Intelligence.
//
// Turns collected data into the marketplace signals HomeBidPros consumes:
// website score, AI visibility, marketplace readiness (1-5 stars), outreach
// priority, and the AI Contractor Summary. Writes everything back to the one
// permanent record.

import { update, getFullProfile } from '../db/repository.js';
import { scoreWebsite } from '../scoring/websiteScore.js';
import { scoreAiVisibility } from '../scoring/aiVisibility.js';
import { scoreMarketplaceReadiness } from '../scoring/marketplaceReadiness.js';
import { scoreOutreachPriority } from '../scoring/outreachPriority.js';
import { generateAiSummary } from '../intelligence/aiSummary.js';
import { getEnrichment } from './enrichment.js';

export function runIntelligence({ db, runId, contractors, log }) {
  const stats = { scored: 0, skipped: 0, byTier: {} };

  for (const c of contractors) {
    // Score enriched & qualified records. Disqualified/closed get a floor score.
    if (c.status === 'disqualified' || c.status === 'closed') {
      update(c.id, {
        marketplace_readiness: 0, marketplace_stars: 1,
        marketplace_tier: 'Do Not Invite', outreach_priority: 5,
        website_score: 0, ai_visibility_score: 0,
        status: c.status, stage: Math.max(c.stage ?? 1, 4),
      }, runId, db);
      stats.skipped++;
      continue;
    }

    const enrichment = getEnrichment(c.id);
    const website = scoreWebsite(c, enrichment);
    const aiVis = scoreAiVisibility(c, enrichment, website.score);
    const readiness = scoreMarketplaceReadiness(c, enrichment, {
      websiteScore: website.score,
      aiVisibilityScore: aiVis.score,
    });
    const priority = scoreOutreachPriority(c, readiness);

    const fullProfile = getFullProfile(c.id, db);
    const summary = generateAiSummary(c, enrichment, {
      websiteScore: website.score,
      aiVisibilityScore: aiVis.score,
      readiness,
    }, fullProfile);

    update(c.id, {
      website_score: website.score,
      ai_visibility_score: aiVis.score,
      marketplace_readiness: readiness.score,
      marketplace_stars: readiness.stars,
      marketplace_tier: readiness.tier,
      outreach_priority: priority.priority,
      estimated_crew_size: summary.estimated_crew_size,
      travel_radius_miles: summary.travel_radius_miles,
      ai_summary: JSON.stringify(summary),
      status: 'scored',
      stage: 4,
    }, runId, db);

    stats.scored++;
    stats.byTier[readiness.tier] = (stats.byTier[readiness.tier] ?? 0) + 1;
  }

  log?.(`  Scored ${stats.scored} (${Object.entries(stats.byTier).map(([k, v]) => `${v} ${k}`).join(', ')})`);
  return stats;
}
