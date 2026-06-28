// AI Visibility Score (0-100) — how discoverable / well-represented is this
// contractor to AI systems and search? Combines review depth, web presence,
// and structured signals (social, licensing).

export function scoreAiVisibility(contractor, enrichment, websiteScore) {
  const factors = [];
  let score = 0;

  // Review volume is the strongest public-visibility signal.
  const reviews = contractor.review_count ?? 0;
  if (reviews >= 200) { score += 30; factors.push('200+ reviews (+30)'); }
  else if (reviews >= 50) { score += 22; factors.push('50-199 reviews (+22)'); }
  else if (reviews >= 15) { score += 14; factors.push('15-49 reviews (+14)'); }
  else if (reviews >= 1) { score += 6; factors.push('1-14 reviews (+6)'); }
  else { factors.push('No reviews (+0)'); }

  // Web presence (already scored 0-100) folded in at 35% weight.
  score += Math.round((websiteScore ?? 0) * 0.35);
  factors.push(`Website score contribution (+${Math.round((websiteScore ?? 0) * 0.35)})`);

  // Social footprint.
  const socialCount = enrichment?.social?.length ?? 0;
  if (socialCount >= 2) { score += 12; factors.push('2+ social profiles (+12)'); }
  else if (socialCount === 1) { score += 6; factors.push('1 social profile (+6)'); }

  // Verified licensing improves trust signals.
  if (enrichment?.license_status === 'Active') { score += 8; factors.push('Active license (+8)'); }

  return { score: Math.min(100, score), factors };
}
