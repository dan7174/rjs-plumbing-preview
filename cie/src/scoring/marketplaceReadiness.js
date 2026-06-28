// Marketplace Readiness Score — the headline number HomeBidPros uses to decide
// who to invite. 0-100, mapped to a 1-5 star tier.
//
//   ★★★★★  Marketplace Ready
//   ★★★★   Strong Candidate
//   ★★★    Needs Review
//   ★★     Limited Fit
//   ★      Do Not Invite

const TIERS = [
  { min: 85, stars: 5, tier: 'Marketplace Ready' },
  { min: 70, stars: 4, tier: 'Strong Candidate' },
  { min: 50, stars: 3, tier: 'Needs Review' },
  { min: 30, stars: 2, tier: 'Limited Fit' },
  { min: 0, stars: 1, tier: 'Do Not Invite' },
];

export function scoreMarketplaceReadiness(contractor, enrichment, { websiteScore, aiVisibilityScore }) {
  const factors = [];
  let score = 0;

  // 1. Reputation — rating x volume (max 35).
  const rating = contractor.rating ?? 0;
  const reviews = contractor.review_count ?? 0;
  let reputation = (rating / 5) * 20; // up to 20 for rating quality
  if (reviews >= 100) reputation += 15;
  else if (reviews >= 30) reputation += 10;
  else if (reviews >= 10) reputation += 6;
  else if (reviews >= 1) reputation += 3;
  reputation = Math.min(35, reputation);
  score += reputation;
  factors.push(`Reputation ${reputation.toFixed(0)}/35 (rating ${rating}, ${reviews} reviews)`);

  // 2. Legitimacy / licensing (max 20).
  let legit = 0;
  if (contractor.is_legitimate) legit += 8;
  if (enrichment?.license_status === 'Active') legit += 12;
  else if (enrichment?.license_number) legit += 6;
  legit = Math.min(20, legit);
  score += legit;
  factors.push(`Legitimacy ${legit}/20`);

  // 3. Web / AI visibility (max 25).
  const visibility = Math.round(((websiteScore ?? 0) * 0.5 + (aiVisibilityScore ?? 0) * 0.5) * 0.25);
  score += visibility;
  factors.push(`Visibility ${visibility}/25`);

  // 4. Marketplace fit — service breadth & contactability (max 20).
  let fit = 0;
  if (contractor.phone) fit += 5;
  if (enrichment?.serves_residential) fit += 7;
  if (enrichment?.serves_commercial) fit += 4;
  if (enrichment?.offers_financing) fit += 4;
  fit = Math.min(20, fit);
  score += fit;
  factors.push(`Marketplace fit ${fit}/20`);

  score = Math.round(Math.max(0, Math.min(100, score)));
  const tier = TIERS.find((t) => score >= t.min);

  return {
    score,
    stars: tier.stars,
    tier: tier.tier,
    starsDisplay: '★'.repeat(tier.stars) + '☆'.repeat(5 - tier.stars),
    factors,
  };
}
