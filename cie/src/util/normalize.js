// Normalization helpers. These power the "One Contractor. One Record." rule:
// dedup keys are derived here so the same business never becomes two records.

const BUSINESS_STOPWORDS = new Set([
  'llc', 'inc', 'incorporated', 'co', 'company', 'corp', 'corporation',
  'ltd', 'lp', 'llp', 'pc', 'the', 'and', '&', 'services', 'service',
]);

/** Lowercase, strip punctuation/suffixes — used for fuzzy name dedup. */
export function normalizeBusinessName(name) {
  if (!name) return '';
  const tokens = String(name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s&]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t && !BUSINESS_STOPWORDS.has(t));
  return tokens.join(' ').trim();
}

/** Digits only. US numbers are reduced to their 10-digit core for matching. */
export function normalizePhone(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length >= 7 ? digits : null;
}

/** Bare registrable domain from a URL: https://www.Foo.com/x -> foo.com */
export function extractDomain(url) {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Title-cased trade key, e.g. 'PLUMBER' -> 'Plumber'. */
export function normalizeTrade(trade) {
  if (!trade) return null;
  return String(trade).trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
