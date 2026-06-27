#!/usr/bin/env python3
"""Run Google Places Text Search (New) for each trade and cache raw responses.

Resumable: a query whose cache file already exists is skipped, so reruns and
adding a trade later cost no new API calls. The API key is read from PLACES_KEY.
"""
import os, sys, json, time, hashlib, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(ROOT, "cache")
sys.path.insert(0, HERE)
import config  # noqa

KEY = os.environ.get("PLACES_KEY")
if not KEY:
    sys.exit("PLACES_KEY env var not set")

FIELD_MASK = ",".join([
    "places.id", "places.displayName", "places.rating", "places.userRatingCount",
    "places.formattedAddress", "places.nationalPhoneNumber", "places.types",
    "places.websiteUri",
])
ENDPOINT = "https://places.googleapis.com/v1/places:searchText"


def queries_for(trade):
    qs = [f"{trade['name']} {city} {config.STATE}" for city in config.ANCHOR_CITIES]
    qs += [f"{trade['name']} {pair} {config.STATE}" for pair in config.PAIRED_QUERIES]
    qs += [f"{term} {config.MARKET} {config.STATE}" for term in trade["service_terms"]]
    return qs


def cache_path(trade_slug, query):
    h = hashlib.md5(query.encode()).hexdigest()[:10]
    return os.path.join(CACHE, f"{trade_slug}__{h}.json")


def fetch(query):
    body = json.dumps({"textQuery": query, "pageSize": 20}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Goog-Api-Key", KEY)
    req.add_header("X-Goog-FieldMask", FIELD_MASK)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def main():
    os.makedirs(CACHE, exist_ok=True)
    total_calls = 0
    for trade in config.TRADES:
        slug = config.slug_for(trade["name"])
        for q in queries_for(trade):
            cp = cache_path(slug, q)
            if os.path.exists(cp):
                continue
            try:
                data = fetch(q)
            except urllib.error.HTTPError as e:
                data = {"error": e.read().decode()[:500], "query": q}
                print(f"  HTTP {e.code} on: {q}")
            except Exception as e:
                data = {"error": str(e), "query": q}
                print(f"  ERR on: {q} -> {e}")
            data["_query"] = q
            data["_trade"] = trade["name"]
            with open(cp, "w") as f:
                json.dump(data, f)
            total_calls += 1
            n = len(data.get("places", []))
            print(f"[{slug}] {q!r} -> {n} results")
            time.sleep(0.15)
    print(f"\nDone. {total_calls} new API calls this run.")


if __name__ == "__main__":
    main()
