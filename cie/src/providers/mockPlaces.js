// Deterministic mock of the Google Places provider.
//
// Lets the engine run the full Discovery -> Intelligence pipeline with no API
// key and no network. The fixture deliberately includes edge cases so the
// qualification stage has real work to do:
//   * a real woman-owned plumber (RJS Plumbing — ties to this repo's website)
//   * legitimate plumbers across the market
//   * a hardware store (wrong trade -> disqualified)
//   * a permanently-closed shop (inactive -> disqualified)
//   * an out-of-market plumber in Portland (outside radius -> disqualified)
//   * a near-duplicate listing of RJS (tests dedup / merge)

const FIXTURE = [
  {
    place_id: 'ChIJ-rjs-plumbing-albany',
    business_name: 'RJS Plumbing LLC',
    phone: '(503) 990-0070',
    website: 'https://www.rjsplumbing.com/',
    email: 'rjs.plumbllc@gmail.com',
    street: '2423 W Thornton Lake Dr NW',
    city: 'Albany', region: 'OR', postal_code: '97321', country: 'US',
    latitude: 44.6526, longitude: -123.1351,
    rating: 5.0, review_count: 27,
    types: ['plumber', 'point_of_interest'],
    business_status: 'OPERATIONAL',
  },
  {
    // Near-duplicate of RJS (no place_id collision, but same phone) — dedup test.
    place_id: 'ChIJ-rjs-plumbing-dupe',
    business_name: 'RJS Plumbing',
    phone: '503-990-0070',
    website: 'http://rjsplumbing.com',
    city: 'Albany', region: 'OR', postal_code: '97321', country: 'US',
    latitude: 44.6527, longitude: -123.1350,
    rating: 5.0, review_count: 25,
    types: ['plumber'],
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-valley-rooter-corvallis',
    business_name: 'Valley Rooter & Drain Co',
    phone: '(541) 555-0142',
    website: 'https://valleyrooter.example.com',
    street: '910 NW 9th St',
    city: 'Corvallis', region: 'OR', postal_code: '97330', country: 'US',
    latitude: 44.5701, longitude: -123.2789,
    rating: 4.6, review_count: 184,
    types: ['plumber', 'general_contractor'],
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-cascade-plumbing-salem',
    business_name: 'Cascade Plumbing & Mechanical, Inc.',
    phone: '(503) 555-7781',
    website: 'https://cascadeplumbingsalem.example.com',
    street: '4455 Commercial St SE',
    city: 'Salem', region: 'OR', postal_code: '97302', country: 'US',
    latitude: 44.9001, longitude: -123.0351,
    rating: 4.3, review_count: 312,
    types: ['plumber'],
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-keizer-quick-plumb',
    business_name: 'Keizer Quick Plumb',
    phone: '(503) 555-2210',
    website: null,
    street: '5120 River Rd N',
    city: 'Keizer', region: 'OR', postal_code: '97303', country: 'US',
    latitude: 44.9901, longitude: -123.0262,
    rating: 3.9, review_count: 41,
    types: ['plumber'],
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-silverton-handyman',
    business_name: 'Silverton Handyman & Plumbing',
    phone: '(503) 555-6654',
    website: 'https://silvertonhandyman.example.com',
    city: 'Silverton', region: 'OR', postal_code: '97381', country: 'US',
    latitude: 45.0046, longitude: -122.7831,
    rating: 4.8, review_count: 9,
    types: ['plumber', 'handyman'],
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-lebanon-plumbing',
    business_name: 'Lebanon Family Plumbing',
    phone: '(541) 555-3398',
    website: 'https://lebanonfamilyplumbing.example.com',
    city: 'Lebanon', region: 'OR', postal_code: '97355', country: 'US',
    latitude: 44.5365, longitude: -122.9078,
    rating: 4.9, review_count: 156,
    types: ['plumber'],
    business_status: 'OPERATIONAL',
  },
  // --- Edge cases the qualification stage must reject ----------------------
  {
    place_id: 'ChIJ-albany-hardware',
    business_name: 'Albany Ace Hardware',
    phone: '(541) 555-9001',
    website: 'https://example-hardware.example.com',
    city: 'Albany', region: 'OR', postal_code: '97321', country: 'US',
    latitude: 44.6360, longitude: -123.1060,
    rating: 4.4, review_count: 520,
    types: ['hardware_store', 'store'], // wrong trade
    business_status: 'OPERATIONAL',
  },
  {
    place_id: 'ChIJ-closed-plumber',
    business_name: 'Old Town Plumbing (Closed)',
    phone: '(541) 555-0000',
    city: 'Albany', region: 'OR', postal_code: '97321', country: 'US',
    latitude: 44.6400, longitude: -123.1000,
    rating: 4.1, review_count: 73,
    types: ['plumber'],
    business_status: 'CLOSED_PERMANENTLY', // inactive
  },
  {
    place_id: 'ChIJ-portland-plumber',
    business_name: 'Rose City Plumbing',
    phone: '(503) 555-4040',
    website: 'https://rosecityplumbing.example.com',
    city: 'Portland', region: 'OR', postal_code: '97201', country: 'US',
    latitude: 45.5152, longitude: -122.6784, // ~70mi north — out of market
    rating: 4.5, review_count: 890,
    types: ['plumber'],
    business_status: 'OPERATIONAL',
  },
];

// Enrichment fixtures keyed by place_id (what getDetails() would return).
const DETAILS = {
  'ChIJ-rjs-plumbing-albany': {
    license_number: 'CCB #243456',
    license_status: 'Active',
    serves_residential: true, serves_commercial: false,
    offers_financing: false,
    social: [
      { platform: 'facebook', url: 'https://facebook.com/rjsplumbingllc' },
      { platform: 'instagram', url: 'https://instagram.com/rjsplumbing' },
    ],
    service_areas: ['Albany', 'Salem', 'Keizer', 'Silverton', 'Corvallis'],
    website_signals: { has_ssl: true, mobile_friendly: true, has_booking: false, page_count: 6 },
  },
  'ChIJ-valley-rooter-corvallis': {
    license_number: 'CCB #198765', license_status: 'Active',
    serves_residential: true, serves_commercial: true, offers_financing: true,
    social: [{ platform: 'facebook', url: 'https://facebook.com/valleyrooter' }],
    service_areas: ['Corvallis', 'Albany', 'Philomath'],
    website_signals: { has_ssl: true, mobile_friendly: true, has_booking: true, page_count: 18 },
  },
  'ChIJ-cascade-plumbing-salem': {
    license_number: 'CCB #110022', license_status: 'Active',
    serves_residential: true, serves_commercial: true, offers_financing: true,
    social: [
      { platform: 'facebook', url: 'https://facebook.com/cascadeplumbing' },
      { platform: 'linkedin', url: 'https://linkedin.com/company/cascadeplumbing' },
    ],
    service_areas: ['Salem', 'Keizer', 'Stayton'],
    website_signals: { has_ssl: true, mobile_friendly: true, has_booking: true, page_count: 24 },
  },
  'ChIJ-keizer-quick-plumb': {
    license_number: null, license_status: 'Unknown',
    serves_residential: true, serves_commercial: false, offers_financing: false,
    social: [], service_areas: ['Keizer', 'Salem'],
    website_signals: null,
  },
  'ChIJ-silverton-handyman': {
    license_number: 'CCB #221199', license_status: 'Active',
    serves_residential: true, serves_commercial: false, offers_financing: false,
    social: [{ platform: 'facebook', url: 'https://facebook.com/silvertonhandyman' }],
    service_areas: ['Silverton', 'Mount Angel'],
    website_signals: { has_ssl: true, mobile_friendly: false, has_booking: false, page_count: 3 },
  },
  'ChIJ-lebanon-plumbing': {
    license_number: 'CCB #205511', license_status: 'Active',
    serves_residential: true, serves_commercial: true, offers_financing: false,
    social: [
      { platform: 'facebook', url: 'https://facebook.com/lebanonfamilyplumbing' },
      { platform: 'instagram', url: 'https://instagram.com/lebanonfamilyplumbing' },
    ],
    service_areas: ['Lebanon', 'Sweet Home', 'Albany'],
    website_signals: { has_ssl: true, mobile_friendly: true, has_booking: false, page_count: 12 },
  },
};

export class MockPlacesProvider {
  constructor() {
    this.name = 'mock';
  }

  // Returns fixture businesses whose city matches the query's location, as the
  // real text search would. A small jitter in returned subsets is avoided so
  // runs are deterministic and idempotent.
  async searchText({ location } = {}) {
    if (!location?.name) return structuredCloneAll(FIXTURE);
    const city = location.name.toLowerCase();
    return structuredCloneAll(
      FIXTURE.filter((b) => (b.city || '').toLowerCase() === city),
    );
  }

  async getDetails(placeId) {
    const base = FIXTURE.find((b) => b.place_id === placeId);
    if (!base) return null;
    return { ...structuredClone(base), details: DETAILS[placeId] ?? null };
  }
}

function structuredCloneAll(arr) {
  return arr.map((x) => structuredClone(x));
}
