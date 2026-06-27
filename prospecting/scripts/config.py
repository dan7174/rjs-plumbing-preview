# Config for the Medford / Rogue Valley trade prospect run.
# Boundary = Jackson + Josephine counties (whole Rogue Valley).
# No secrets in this file: the API key is read from the PLACES_KEY env var by search.py.

PREFIX = "MED"
STATE = "OR"
MARKET = "Rogue Valley"
MIN_RATING = 4.0

# Anchor cities (one query each), spread across both counties.
ANCHOR_CITIES = [
    "Medford", "Ashland", "Central Point", "Eagle Point", "Phoenix",
    "Talent", "Jacksonville", "Grants Pass", "Cave Junction",
]

# Small adjacent in-county towns paired into queries to save budget.
PAIRED_QUERIES = [
    "Shady Cove Gold Hill", "Rogue River Merlin", "White City Butte Falls",
]

# ---- County allowlist (built once, up front) ----
# Lowercased city / community names confidently inside Jackson or Josephine county.
IN_COUNTY = {
    # Jackson County
    "medford", "ashland", "central point", "eagle point", "phoenix",
    "talent", "jacksonville", "gold hill", "rogue river", "shady cove",
    "butte falls", "white city", "prospect", "sams valley", "trail",
    "ruch", "applegate", "wimer", "eagle pt",
    # Josephine County
    "grants pass", "cave junction", "merlin", "williams", "wolf creek",
    "selma", "kerby", "murphy", "wilderville", "o'brien", "obrien",
    "sunny valley",
}

# ZIPs confidently inside the two counties.
IN_ZIPS = {
    # Jackson
    "97501", "97502", "97503", "97504", "97520", "97522", "97524", "97525",
    "97530", "97535", "97536", "97537", "97539", "97540", "97541",
    # Josephine
    "97523", "97526", "97527", "97528", "97531", "97532", "97534", "97538",
    "97543", "97544", "97497",
}

# Nearby towns in neighboring counties that rank into the metro but are out of market.
ADJACENT_OUT = {
    # Klamath County
    "klamath falls", "chiloquin", "bonanza", "malin", "merrill", "keno",
    # Douglas County
    "roseburg", "myrtle creek", "canyonville", "riddle", "winston", "sutherlin",
    "glendale", "azalea", "days creek", "tri city", "tri-city",
    # Curry County
    "brookings", "gold beach", "port orford", "harbor",
    # Coos County
    "coos bay", "north bend", "myrtle point", "powers", "bandon",
    # California (Siskiyou / Del Norte) just over the border
    "yreka", "montague", "weed", "mount shasta", "hornbrook", "crescent city",
    "fort jones", "etna", "happy camp",
}

# Trades whose display name should not be lowercased in the master.
DISPLAY_MAP = {"hvac": "HVAC"}

# Supplier / wholesaler / utility name signals (dropped when we want installers).
SUPPLIER_KEYWORDS = [
    "supply", "supplies", "wholesale", "distribut", "warehouse", "mfg",
    "manufactur", "materials", "lumber", "ready mix", "ready-mix", "quarry",
    "aggregate", "ferguson", "hd supply", "white cap", "home depot", "lowe's",
    "lowes", "menards", "build.com", "winsupply", "winnelson", "platt electric",
    "rexel", "graybar", "sunbelt",
]
UTILITY_KEYWORDS = [
    "cooperative", "co-op", "electric co", "public utility", "pud",
    "pacific power", "pacificorp", "avista", "water district", "irrigation district",
    "rural electric", "people's utility", "peoples utility",
]

# ---- Trades, in order, each with tier, service-term queries, keep category types,
#      keep name keywords, and trade-specific wrong-type drops. ----
TRADES = [
    {
        "name": "roofing", "tier": 1, "display": "Roofing",
        "service_terms": ["roof replacement", "roof repair", "metal roofing"],
        "keep_types": {"roofing_contractor"},
        "name_keywords": ["roof", "roofing", "shingle"],
        "wrong_type_keywords": ["floor", "flooring"],
    },
    {
        "name": "hvac", "tier": 1, "display": "HVAC",
        "service_terms": ["furnace repair", "heat pump installation", "air conditioning repair"],
        "keep_types": {"hvac_contractor"},
        "name_keywords": ["hvac", "heating", "air condition", "air-condition", "cooling",
                          "furnace", "heat pump", "comfort", "climate", "mechanical",
                          "refrigeration", "heat &", "heat and", " air", "a/c", "a c "],
        "wrong_type_keywords": [],
    },
    {
        "name": "kitchen and bath", "tier": 1, "display": "Kitchen and Bath",
        "service_terms": ["kitchen remodeling", "bathroom remodeling", "cabinets"],
        "keep_types": {"general_contractor", "home_improvement_store"},
        "name_keywords": ["kitchen", "bath", "remodel", "cabinet", "design",
                          "renovation", "countertop", "interior"],
        "wrong_type_keywords": [],
    },
    {
        "name": "plumbing", "tier": 2, "display": "Plumbing",
        "service_terms": ["water heater installation", "repipe", "drain cleaning"],
        "keep_types": {"plumber"},
        "name_keywords": ["plumb", "plumbing", "repipe", "drain", "rooter",
                          "sewer", "water heater", "leak"],
        "wrong_type_keywords": [],
    },
    {
        "name": "electrical", "tier": 2, "display": "Electrical",
        "service_terms": ["panel upgrade", "electrician", "ev charger installation"],
        "keep_types": {"electrician"},
        "name_keywords": ["electric", "electrical", "electrician", "wiring", "voltage"],
        "wrong_type_keywords": [],
    },
    {
        "name": "gutters", "tier": 2, "display": "Gutters",
        "service_terms": ["gutter installation", "seamless gutters", "gutter guards"],
        "keep_types": {"roofing_contractor", "general_contractor"},
        "name_keywords": ["gutter", "gttr", "seamless", "rain ", "leafguard", "leaf guard"],
        "wrong_type_keywords": [],
    },
]


def slug_for(trade_name):
    return trade_name.lower().replace(" ", "_")
