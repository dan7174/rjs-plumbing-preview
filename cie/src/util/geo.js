// Geo helpers — distance math for "in market" qualification and travel radius.

const EARTH_RADIUS_MILES = 3958.8;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance between two lat/lng points, in miles. */
export function distanceMiles(a, b) {
  if (
    a?.latitude == null || a?.longitude == null ||
    b?.latitude == null || b?.longitude == null
  ) {
    return null;
  }
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_MILES * 2 * Math.asin(Math.sqrt(h));
}

/** Is point `p` within `radiusMiles` of any of the market's anchor points? */
export function withinMarket(p, anchors, radiusMiles) {
  if (!p || p.latitude == null) return false;
  return anchors.some((anchor) => {
    const d = distanceMiles(p, anchor);
    return d != null && d <= radiusMiles;
  });
}
