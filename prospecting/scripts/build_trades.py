#!/usr/bin/env python3
"""Build per-trade CSVs from cached search responses (no API calls).

Filtering uses only the business name and Google category types from the search
response, per the method. Unrated real listings are kept in their own bucket.
Borderline/spam signals are flagged, not dropped.
"""
import os, sys, json, glob, csv, re
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(ROOT, "cache")
OUT = os.path.join(ROOT, "outputs")
sys.path.insert(0, HERE)
import config  # noqa

DEDICATED_TYPES = {"roofing_contractor", "hvac_contractor", "plumber", "electrician"}
# A real contractor-ish type. If a listing has none of these AND carries a clearly
# non-contractor type below, it's a restaurant/store/hotel that matched on a keyword.
CONTRACTOR_TYPES = {"general_contractor", "roofing_contractor", "plumber", "electrician",
                    "hvac_contractor", "painter", "carpenter", "flooring_contractor"}
NON_CONTRACTOR_TYPES = {
    "restaurant", "food", "cafe", "bar", "bistro", "fine_dining_restaurant",
    "breakfast_restaurant", "brunch_restaurant", "american_restaurant",
    "meal_takeaway", "meal_delivery", "lodging", "hotel", "motel", "inn",
    "bed_and_breakfast", "resort_hotel", "community_center", "event_venue",
    "department_store", "grocery_store", "food_store", "supermarket",
    "sporting_goods_store", "clothing_store", "discount_store", "pet_care",
    "garden_center", "hardware_store", "historical_landmark", "tourist_attraction",
    "gym", "school", "church", "park",
}
OR_AREA_CODES = {"541", "458"}
TOLLFREE = {"800", "833", "844", "855", "866", "877", "888"}
SOCIAL_HOSTS = ("facebook.com", "instagram.com", "twitter.com", "x.com",
                "linkedin.com", "yelp.com", "nextdoor.com", "tiktok.com")
DROP_PARAMS = lambda k: k.startswith("utm_") or k in ("gclid", "fbclid", "mc_eid", "mc_cid")


def clean_website(uri):
    if not uri:
        return "NO WEBSITE FOUND"
    parts = urlsplit(uri)
    host = parts.netloc.lower().lstrip("www.")
    q = urlencode([(k, v) for k, v in parse_qsl(parts.query) if not DROP_PARAMS(k)])
    clean = urlunsplit((parts.scheme, parts.netloc, parts.path, q, ""))
    if any(s in host for s in SOCIAL_HOSTS):
        return "SOCIAL ONLY " + clean
    return clean


def parse_address(formatted):
    raw = formatted or ""
    parts = [p.strip() for p in raw.split(", ") if p.strip()]
    if parts and parts[-1].upper() == "USA":
        parts = parts[:-1]
    street = city = state = zip_ = ""
    m = None
    if parts:
        m = re.match(r"^([A-Z]{2})\s+(\d{5})(?:-\d{4})?$", parts[-1])
    if m:
        state, zip_ = m.group(1), m.group(2)
        if len(parts) >= 2:
            city = parts[-2]
        if len(parts) >= 3:
            street = ", ".join(parts[:-2])
        return street, city, state, zip_, raw
    return "", "", "", "", raw  # unparseable: keep raw, leave fields blank


def county_status(city, state, zip_):
    """Decide against the allowlist. The two counties are the real boundary.
    'in'   -> kept; 'out' -> dropped (out of market); 'check' -> kept but flagged.
    """
    c = (city or "").strip().lower()
    if state and state != "OR":
        return "out"            # out-of-state first: e.g. Phoenix AZ must not match Phoenix OR
    if zip_ in config.IN_ZIPS or c in config.IN_COUNTY:
        return "in"
    if c in config.ADJACENT_OUT:
        return "out"            # known neighboring-county town
    if state == "OR" and c:
        return "out"            # an Oregon city outside the two counties (Portland/Salem/etc.)
    return "check"              # no parseable state and unknown city -> manual county check


def is_supplier_or_utility(name):
    n = name.lower()
    if any(k in n for k in config.SUPPLIER_KEYWORDS):
        return "supplier"
    if any(k in n for k in config.UTILITY_KEYWORDS):
        return "utility"
    return None


def trade_fit(trade, name, types):
    """Return ('keep', None) or ('drop', reason). Trust types over name."""
    tset = set(types or [])
    type_match = bool(trade["keep_types"] & tset)
    nl = name.lower()
    name_match = any(k in nl for k in trade["name_keywords"])
    other_dedicated = (DEDICATED_TYPES - trade["keep_types"]) & tset
    has_dedicated = bool(trade["keep_types"] & DEDICATED_TYPES)

    if type_match:
        return ("keep", None)
    if name_match:
        # name says this trade but a different dedicated type contradicts -> trust types
        if has_dedicated and other_dedicated:
            return ("drop", f"name matches but types={sorted(other_dedicated)}")
        return ("keep", None)
    return ("drop", f"no type/name match (types={sorted(tset)[:3]})")


def load_trade_places(slug):
    """Dedup raw places by Place ID across that trade's cached query files."""
    by_id = {}
    for fp in glob.glob(os.path.join(CACHE, f"{slug}__*.json")):
        with open(fp) as f:
            data = json.load(f)
        for p in data.get("places", []):
            pid = p.get("id")
            if pid and pid not in by_id:
                by_id[pid] = p
    return list(by_id.values())


def build_trade(trade):
    slug = config.slug_for(trade["name"])
    places = load_trade_places(slug)
    kept, dropped, flags_report, county_checks, out_of_market = [], [], [], [], []

    for p in places:
        name = (p.get("displayName") or {}).get("text", "").strip()
        if not name:
            continue
        types = p.get("types", [])
        rating = p.get("rating")
        reviews = p.get("userRatingCount", 0) or 0
        phone = p.get("nationalPhoneNumber", "") or ""
        street, city, state, zip_, raw = parse_address(p.get("formattedAddress", ""))

        # 1. supplier / utility
        su = is_supplier_or_utility(name)
        if su:
            dropped.append((name, su)); continue
        # 1b. wrong category: a restaurant/store/hotel that matched on a keyword
        tset = set(types or [])
        if (tset & NON_CONTRACTOR_TYPES) and not (tset & CONTRACTOR_TYPES):
            dropped.append((name, f"non-contractor ({sorted(tset & NON_CONTRACTOR_TYPES)[:2]})")); continue
        # 2. trade fit
        fit, reason = trade_fit(trade, name, types)
        if fit == "drop":
            dropped.append((name, reason)); continue
        # 3. county
        cs = county_status(city, state, zip_)
        if cs == "out":
            where = ", ".join([x for x in (city, state) if x]) or "outside metro"
            out_of_market.append((name, where, reviews))
            continue
        # 4. rating floor (unrated kept as bucket)
        if rating is not None and rating < config.MIN_RATING:
            dropped.append((name, f"below rating {rating}")); continue

        # flags
        f = []
        digits = re.sub(r"\D", "", phone)
        ac = digits[1:4] if len(digits) == 11 and digits[0] == "1" else digits[:3]
        if ac in TOLLFREE:
            f.append("toll-free number")
        elif ac and ac not in OR_AREA_CODES and len(ac) == 3:
            f.append(f"out-of-state area code {ac}")
        if rating == 5 and reviews and reviews < 5:
            f.append(f"5.0 on {reviews} reviews")
        if rating is not None and reviews and reviews <= 2:
            f.append("low confidence (very few reviews)")
        if len(re.findall(r"\w+", name)) >= 8:
            f.append("possible keyword-stuffed name")
        if cs == "check":
            f.append(f"verify county (city '{city}')")
            county_checks.append((name, city or "(no city)"))

        kept.append({
            "name": name, "rating": rating, "reviews": reviews, "phone": phone,
            "website": clean_website(p.get("websiteUri")),
            "street": street, "city": city, "state": state, "zip": zip_,
            "raw": raw, "pid": p.get("id"), "flags": f,
        })

    # cross-business flags: shared address, duplicate phone
    addr_map, phone_map = {}, {}
    for b in kept:
        if b["street"]:
            addr_map.setdefault(b["street"].lower(), []).append(b)
        d = re.sub(r"\D", "", b["phone"])
        if d:
            phone_map.setdefault(d, []).append(b)
    for addr, group in addr_map.items():
        if len(group) >= 3:
            for b in group:
                b["flags"].append("shared address (3+ businesses)")
    for d, group in phone_map.items():
        if len(group) >= 2:
            names = {b["name"] for b in group}
            if len(names) >= 2:
                for b in group:
                    b["flags"].append("duplicate phone (cluster)")

    for b in kept:
        if b["flags"]:
            flags_report.append((b["name"], "; ".join(sorted(set(b["flags"])))))

    # sort: rating desc, reviews desc, UNRATED last
    def key(b):
        unrated = b["rating"] is None
        return (unrated, -(b["rating"] or 0), -(b["reviews"] or 0))
    kept.sort(key=key)

    # write CSV
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{config.PREFIX}_{slug}_4star_plus.csv")
    cols = ["Business Name", "Rating", "Review Count", "Phone", "Website",
            "Street Address", "City", "State", "ZIP", "Google Maps Link", "Google Place ID"]
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for b in kept:
            rating = "UNRATED" if b["rating"] is None else b["rating"]
            reviews = "" if b["rating"] is None else b["reviews"]
            maps = f"https://www.google.com/maps/place/?q=place_id:{b['pid']}"
            w.writerow([b["name"], rating, reviews, b["phone"], b["website"],
                        b["street"], b["city"], b["state"], b["zip"], maps, b["pid"]])

    no_site = [b["name"] for b in kept if b["website"].startswith(("NO WEBSITE", "SOCIAL ONLY"))]
    unrated = [b["name"] for b in kept if b["rating"] is None]
    out_of_market.sort(key=lambda x: -(x[2] or 0))
    return {
        "trade": trade["display"], "slug": slug, "path": path,
        "kept": len(kept), "dropped": dropped, "flags": flags_report,
        "no_site": no_site, "unrated": unrated, "county_checks": county_checks,
        "out_of_market": out_of_market,
    }


def main():
    for trade in config.TRADES:
        r = build_trade(trade)
        print("=" * 70)
        print(f"{r['trade']}: kept {r['kept']}  ({os.path.basename(r['path'])})")
        print(f"  no website: {len(r['no_site'])}   unrated: {len(r['unrated'])}   "
              f"wrong-type/other drops: {len(r['dropped'])}   out-of-market: {len(r['out_of_market'])}   "
              f"flagged: {len(r['flags'])}")
        big = [x for x in r["out_of_market"] if (x[2] or 0) >= 150][:6]
        if big:
            ctx = "; ".join(f"{n} ({w}, {rv} rev)" for n, w, rv in big)
            print(f"  out-of-market competitive context: {ctx}")
        if r["county_checks"]:
            print(f"  COUNTY CHECK (kept, verify): {[c[0] + ' / ' + c[1] for c in r['county_checks']]}")


if __name__ == "__main__":
    main()
