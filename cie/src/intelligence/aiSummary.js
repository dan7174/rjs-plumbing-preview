// AI Contractor Summary generator.
//
// Produces the human-readable profile the spec calls for. If an LLM is wired
// up later (ANTHROPIC_API_KEY + a generate() implementation), this module is
// the single seam to swap deterministic synthesis for model-written prose.
// Today it deterministically synthesizes a structured summary from the data
// already collected, so the field is always populated.

export function generateAiSummary(contractor, enrichment, scores, fullProfile) {
  const trade = contractor.primary_trade ?? 'Contractor';
  const city = contractor.city ?? 'the area';
  const reviews = contractor.review_count ?? 0;
  const rating = contractor.rating ?? null;

  const serves = [];
  if (enrichment?.serves_residential) serves.push('residential');
  if (enrichment?.serves_commercial) serves.push('commercial');
  const segment = serves.length ? serves.join(' & ') : 'residential';

  const crew = estimateCrewSize(contractor, enrichment);
  const radius = estimateTravelRadius(contractor, enrichment, fullProfile);

  const strengths = [];
  const weaknesses = [];

  if (rating >= 4.7 && reviews >= 25) strengths.push(`Excellent reputation (${rating}★ across ${reviews} reviews)`);
  else if (rating >= 4.3) strengths.push(`Solid reputation (${rating}★, ${reviews} reviews)`);
  if (reviews < 15) weaknesses.push('Thin review history — limited public proof');

  if (enrichment?.license_status === 'Active') strengths.push(`Licensed (${enrichment.license_number})`);
  else weaknesses.push('License not verified');

  if (scores.websiteScore >= 70) strengths.push('Strong website presence');
  else if (scores.websiteScore === 0) weaknesses.push('No website — low digital footprint');
  else weaknesses.push('Website needs improvement');

  if (enrichment?.offers_financing) strengths.push('Offers customer financing');
  if ((enrichment?.social?.length ?? 0) >= 2) strengths.push('Active on social media');

  const idealJobs = idealJobsFor(trade, segment, crew);
  const recommendedLeads = recommendedLeadTypes(trade, segment, crew);

  const summaryText =
    `${contractor.business_name} is a ${segment} ${trade.toLowerCase()} based in ${city}, OR` +
    `${rating ? `, holding a ${rating}★ rating across ${reviews} reviews` : ''}. ` +
    `Estimated crew of ~${crew}, working within roughly a ${radius}-mile radius. ` +
    `${scores.readiness.tier === 'Marketplace Ready'
      ? 'This is a marketplace-ready business and a top onboarding target.'
      : scores.readiness.tier === 'Strong Candidate'
        ? 'A strong candidate worth prioritizing for outreach.'
        : 'Reviewable fit — verify details before inviting.'}`;

  return {
    summary: summaryText,
    ideal_jobs: idealJobs,
    likely_customer: likelyCustomer(segment, scores.readiness),
    strengths,
    weaknesses,
    recommended_lead_types: recommendedLeads,
    travel_radius_miles: radius,
    estimated_crew_size: crew,
    marketplace_fit: scores.readiness.tier,
    generated_by: 'deterministic-v1',
  };
}

function estimateCrewSize(contractor, enrichment) {
  const reviews = contractor.review_count ?? 0;
  let crew = 2;
  if (reviews >= 300) crew = 12;
  else if (reviews >= 150) crew = 8;
  else if (reviews >= 50) crew = 5;
  else if (reviews >= 15) crew = 3;
  if (enrichment?.serves_commercial) crew += 2;
  return crew;
}

function estimateTravelRadius(contractor, enrichment, fullProfile) {
  const areas = fullProfile?.service_areas ?? [];
  if (areas.length >= 4) return 35;
  if (areas.length >= 2) return 25;
  if (enrichment?.serves_commercial) return 30;
  return 20;
}

function idealJobsFor(trade, segment, crew) {
  const base = [
    'Water heater replacement',
    'Repipes & remodels',
    'Drain cleaning & sewer',
    'Fixture installs',
  ];
  if (segment.includes('commercial') || crew >= 8) {
    base.push('Light commercial tenant improvements', 'Backflow & code work');
  }
  return base;
}

function recommendedLeadTypes(trade, segment, crew) {
  const leads = ['Emergency repair', 'Water heater', 'Remodel / renovation'];
  if (crew >= 8) leads.push('Multi-unit / property management');
  if (segment.includes('commercial')) leads.push('Commercial service contracts');
  return leads;
}

function likelyCustomer(segment, readiness) {
  if (segment.includes('commercial')) {
    return 'Property managers, GCs, and homeowners seeking a licensed, established crew.';
  }
  return readiness.stars >= 4
    ? 'Quality-focused homeowners willing to pay for licensed, well-reviewed work.'
    : 'Price-sensitive homeowners needing routine repairs and installs.';
}
