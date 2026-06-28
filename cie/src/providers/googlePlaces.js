// Live Google Places provider (Places API v1). Activated automatically when
// GOOGLE_PLACES_API_KEY is set. Maps Google's response shape to the same
// candidate objects the mock provider emits, so the pipeline is identical.
//
// This adapter is intentionally thin: discovery uses Text Search, enrichment
// uses Place Details. Field masks keep billing to Stage-1 fields during
// discovery and richer fields only during enrichment.

const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const DETAILS_URL = 'https://places.googleapis.com/v1/places';

const DISCOVERY_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.types',
  'places.businessStatus',
  'places.addressComponents',
].join(',');

const DETAIL_FIELDS = [
  'id', 'displayName', 'formattedAddress', 'location', 'rating',
  'userRatingCount', 'nationalPhoneNumber', 'websiteUri', 'types',
  'businessStatus', 'addressComponents', 'regularOpeningHours',
].join(',');

export class GooglePlacesProvider {
  constructor(apiKey) {
    this.name = 'google_places';
    this.apiKey = apiKey;
  }

  async searchText({ query, location, radiusMiles = 25 } = {}) {
    const body = { textQuery: query };
    if (location?.latitude != null) {
      body.locationBias = {
        circle: {
          center: { latitude: location.latitude, longitude: location.longitude },
          radius: Math.min(radiusMiles * 1609.34, 50000),
        },
      };
    }
    const res = await fetch(TEXT_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': DISCOVERY_FIELDS,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Google Places searchText failed: ${res.status} ${await res.text()}`);
    }
    const data = await res.json();
    return (data.places ?? []).map(mapPlace);
  }

  async getDetails(placeId) {
    const res = await fetch(`${DETAILS_URL}/${encodeURIComponent(placeId)}`, {
      headers: {
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': DETAIL_FIELDS,
      },
    });
    if (!res.ok) {
      if (res.status === 404) return null;
      throw new Error(`Google Places details failed: ${res.status} ${await res.text()}`);
    }
    return mapPlace(await res.json());
  }
}

function component(components, type) {
  const c = (components ?? []).find((x) => (x.types ?? []).includes(type));
  return c?.shortText ?? c?.longText ?? null;
}

function mapPlace(p) {
  if (!p) return null;
  const components = p.addressComponents;
  return {
    place_id: p.id,
    business_name: p.displayName?.text ?? null,
    phone: p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    email: null, // Places does not expose email; enrichment fills this in.
    street: [
      component(components, 'street_number'),
      component(components, 'route'),
    ].filter(Boolean).join(' ') || null,
    city: component(components, 'locality')
      ?? component(components, 'postal_town') ?? null,
    region: component(components, 'administrative_area_level_1'),
    postal_code: component(components, 'postal_code'),
    country: component(components, 'country') ?? 'US',
    latitude: p.location?.latitude ?? null,
    longitude: p.location?.longitude ?? null,
    rating: p.rating ?? null,
    review_count: p.userRatingCount ?? 0,
    types: p.types ?? [],
    business_status: p.businessStatus ?? 'OPERATIONAL',
  };
}
