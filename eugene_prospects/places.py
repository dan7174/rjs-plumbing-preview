#!/usr/bin/env python3
"""Eugene metro trade prospect list builder — search + collect stage.
Runs Google Places Text Search (New) per trade, caches raw responses so reruns
do not re-call the API, and writes a per-trade collected JSON of unique places.
"""
import json, os, sys, time, urllib.request, urllib.error

API_KEY = os.environ["PLACES_KEY"]
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
INPUTS = os.path.join(HERE, "inputs")
os.makedirs(CACHE, exist_ok=True)
os.makedirs(INPUTS, exist_ok=True)

STATE = "OR"
# Paired anchor queries to conserve budget; Eugene/Springfield carry the metro.
ANCHORS = ["Eugene", "Springfield", "Cottage Grove Creswell",
           "Veneta Junction City", "Coburg Oakridge"]

TRADES = {
    "roofing":         {"tier": 1, "extra": ["roof replacement", "roof repair", "metal roofing"]},
    "HVAC":            {"tier": 1, "extra": ["furnace repair", "heat pump installation", "air conditioning"]},
    "kitchen and bath":{"tier": 1, "extra": ["kitchen remodel", "bathroom remodel", "cabinets"]},
    "plumbing":        {"tier": 2, "extra": ["water heater installation", "drain cleaning", "repipe"]},
    "electrical":      {"tier": 2, "extra": ["electrician", "panel upgrade", "ev charger installation"]},
    "gutters":         {"tier": 2, "extra": ["gutter installation", "gutter guards", "seamless gutters"]},
}

FIELD_MASK = ",".join("places." + f for f in [
    "id", "displayName", "rating", "userRatingCount", "formattedAddress",
    "nationalPhoneNumber", "internationalPhoneNumber", "types", "websiteUri",
])

def slug(t): return t.lower().replace(" ", "_")

def search(query):
    """Text Search with on-disk cache keyed by query."""
    key = query.replace(" ", "_").replace("/", "-")
    cf = os.path.join(CACHE, f"q_{key}.json")
    if os.path.exists(cf):
        with open(cf) as f:
            return json.load(f)
    body = json.dumps({"textQuery": query, "maxResultCount": 20,
                       "regionCode": "US"}).encode()
    req = urllib.request.Request(
        "https://places.googleapis.com/v1/places:searchText", data=body,
        headers={"Content-Type": "application/json", "X-Goog-Api-Key": API_KEY,
                 "X-Goog-FieldMask": FIELD_MASK}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        print(f"  ! HTTP {e.code} on '{query}': {e.read().decode()[:200]}", file=sys.stderr)
        data = {"places": []}
    with open(cf, "w") as f:
        json.dump(data, f)
    time.sleep(0.15)
    return data

def collect(trade, info):
    queries = [f"{trade} {c} {STATE}" for c in ANCHORS] + \
              [f"{e} {trade} {STATE}" for e in info["extra"]]
    by_id = {}
    for q in queries:
        for p in search(q).get("places", []):
            pid = p.get("id")
            if pid and pid not in by_id:
                by_id[pid] = p
    out = os.path.join(INPUTS, f"collected_{slug(trade)}.json")
    with open(out, "w") as f:
        json.dump(list(by_id.values()), f, indent=1)
    print(f"{trade}: {len(queries)} queries -> {len(by_id)} unique places")
    return len(by_id)

if __name__ == "__main__":
    total = 0
    for t, info in TRADES.items():
        total += collect(t, info)
    print(f"TOTAL raw unique across trades (pre-filter, per-trade): {total}")
