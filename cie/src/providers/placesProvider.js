// Provider factory. Returns a live Google Places provider when an API key is
// configured, otherwise the deterministic mock provider so the whole engine
// runs end-to-end with no keys and no network.

import { MockPlacesProvider } from './mockPlaces.js';
import { GooglePlacesProvider } from './googlePlaces.js';

/**
 * @returns {{ name: string, searchText: (q: { query: string, location?: object, radiusMiles?: number }) => Promise<object[]>, getDetails: (placeId: string) => Promise<object|null> }}
 */
export function createPlacesProvider() {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (key) return new GooglePlacesProvider(key);
  return new MockPlacesProvider();
}
