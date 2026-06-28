// Outreach Priority (1 = call first .. 5 = deprioritize).
//
// Priority is NOT the same as readiness. The best outreach targets are strong,
// marketplace-ready contractors who are NOT yet in the CRM pipeline. A 5-star
// contractor we've already onboarded is low priority; a strong candidate who's
// never been contacted is priority 1.

export function scoreOutreachPriority(contractor, readiness) {
  const crm = contractor.crm_status ?? 'new';

  // Already engaged/onboarded/declined -> low priority.
  if (crm === 'onboarded') return { priority: 5, reason: 'Already onboarded' };
  if (crm === 'declined') return { priority: 5, reason: 'Previously declined' };
  if (crm === 'invited' || crm === 'engaged') return { priority: 3, reason: 'Already in pipeline' };

  // Fresh leads: prioritize by readiness tier.
  const stars = readiness?.stars ?? 1;
  if (stars >= 5) return { priority: 1, reason: 'Marketplace ready & uncontacted' };
  if (stars === 4) return { priority: 1, reason: 'Strong candidate & uncontacted' };
  if (stars === 3) return { priority: 2, reason: 'Needs review, worth a touch' };
  if (stars === 2) return { priority: 4, reason: 'Limited fit' };
  return { priority: 5, reason: 'Do not invite' };
}
