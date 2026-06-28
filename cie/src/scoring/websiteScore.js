// Website Score (0-100) — how strong is the contractor's web presence?
// Drives the AI Visibility score and the marketplace readiness rollup.

export function scoreWebsite(contractor, enrichment) {
  if (!contractor.website) {
    return { score: 0, factors: ['No website found'] };
  }
  const signals = enrichment?.website_signals;
  const factors = [];
  let score = 40; // baseline for simply having a site
  factors.push('Has a website (+40)');

  if (signals) {
    if (signals.has_ssl) { score += 12; factors.push('HTTPS / SSL (+12)'); }
    if (signals.mobile_friendly) { score += 18; factors.push('Mobile friendly (+18)'); }
    else { factors.push('Not mobile friendly (+0)'); }
    if (signals.has_booking) { score += 15; factors.push('Online booking (+15)'); }
    if (signals.page_count >= 10) { score += 15; factors.push('Deep site, 10+ pages (+15)'); }
    else if (signals.page_count >= 5) { score += 8; factors.push('Moderate site, 5-9 pages (+8)'); }
    else { factors.push('Thin site, <5 pages (+0)'); }
  } else {
    factors.push('Site present but not yet crawled (+0)');
  }
  return { score: Math.min(100, score), factors };
}
