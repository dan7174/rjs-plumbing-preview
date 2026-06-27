#!/usr/bin/env python3
"""Eugene metro prospect builder — filter, flag, websites, CSVs, master,
shortlist, and one Excel workbook. Reuses cached search results; no API calls.
"""
import json, os, csv, glob, re, collections
from urllib.parse import urlsplit, parse_qsl, urlencode, urlunsplit

HERE = os.path.dirname(os.path.abspath(__file__))
INPUTS = os.path.join(HERE, "inputs")
OUT = os.path.join(HERE, "outputs")
os.makedirs(OUT, exist_ok=True)
PREFIX = "EUG"
MARKET = "eugene"
MIN_RATING = 4.0

TIERS = {"roofing": 1, "HVAC": 1, "kitchen and bath": 1,
         "plumbing": 2, "electrical": 2, "gutters": 2}
TRADE_ORDER = list(TIERS)

def slug(t): return t.lower().replace(" ", "_")

# ---- in-market boundary: Lane County, OR ----
LANE = {c.lower() for c in [
    "Eugene","Springfield","Cottage Grove","Creswell","Veneta","Junction City",
    "Coburg","Oakridge","Florence","Lowell","Westfir","Dunes City","Pleasant Hill",
    "Dexter","Marcola","Walterville","Leaburg","Vida","Blue River","McKenzie Bridge",
    "Fall Creek","Jasper","Elmira","Noti","Cheshire","Alvadore","Crow","Lorane",
    "Mapleton","Swisshome","Deadwood","Blachly","Westlake"]}
# observed / common out-of-county strays (drop, name the big ones)
OUT_COUNTY = {c.lower() for c in [
    "Roseburg","Salem","Waldport","Lebanon","Bend","Coquille","Harrisburg",
    "Brownsville","Monroe","Corvallis","Albany","Philomath","Newport","Reedsport",
    "Sutherlin","Drain","Yoncalla","Winston","Portland","Beaverton","Medford",
    "Sweet Home","Coos Bay","North Bend","Halsey","Tangent","Shedd","Redmond"]}

IN_STATE_AC = {"541", "458"}            # Lane County / Oregon mobile
TOLLFREE = {"800","833","844","855","866","877","888"}

# ---- wrong-type / keep heuristics per trade ----
NAME_KW = {
    "roofing": ["roof"],
    "HVAC": ["hvac","heating","heat"," air","cooling","air condition","furnace",
             "heat pump","mechanical","comfort","climate","refrigerat"],
    "kitchen and bath": ["kitchen","bath","remodel","cabinet","countertop",
                          "renovat","design build","tile","interior","construction"],
    "plumbing": ["plumb","rooter","repipe","drain","sewer","water heater","septic"],
    "electrical": ["electric","electrical"],
    "gutters": ["gutter","gttr","seamless","downspout","continuous"],
}
TYPE_KEEP = {
    "roofing": {"roofing_contractor"},
    "HVAC": {"hvac_contractor"},
    "kitchen and bath": {"general_contractor"},
    "plumbing": {"plumber"},
    "electrical": {"electrician"},
    "gutters": {"roofing_contractor","general_contractor"},
}
SUPPLY_KW = ["supply","supplies","wholesale","distribut","ready-mix","ready mix",
             "products"]
BIGBOX = ["home depot","lowe's","lowes","jerry's home","bi-mart","bimart",
          "menards","ace hardware"]
UTILITY_KW = ["water & electric","eweb","people's utility","peoples utility",
              " pud","electric cooperative","co-op","cooperative","utility board"]

def clean_url(u):
    if not u: return None
    try:
        s = urlsplit(u)
        q = [(k,v) for k,v in parse_qsl(s.query, keep_blank_values=True)
             if not (k.lower().startswith("utm_") or k.lower() in ("gclid","fbclid"))]
        return urlunsplit((s.scheme, s.netloc, s.path, urlencode(q), ""))
    except Exception:
        return u

def website_cell(u):
    c = clean_url(u)
    if not c: return "NO WEBSITE FOUND"
    host = urlsplit(c).netloc.lower()
    if "facebook.com" in host or "instagram.com" in host:
        return "SOCIAL ONLY " + c
    return c

def parse_addr(addr):
    parts = [p.strip() for p in addr.split(", ") if p.strip()]
    if parts and parts[-1].upper() == "USA":
        parts = parts[:-1]
    state = zipc = city = ""
    street = addr
    if parts:
        m = re.match(r"([A-Z]{2})\s+(\d{5})(?:-\d{4})?$", parts[-1])
        if m:
            state, zipc = m.group(1), m.group(2)
            city = parts[-2] if len(parts) >= 2 else ""
            street = ", ".join(parts[:-2])
    return street, city, state, zipc

def kept_for_trade(p, trade):
    """Return (keep:bool, reason_if_dropped:str)."""
    rating = p.get("rating")
    if rating is None:
        return False, "no rating"
    if rating < MIN_RATING:
        return False, f"below {MIN_RATING}"
    name = (p.get("displayName", {}) or {}).get("text", "")
    nl = name.lower()
    _, city, state, _ = parse_addr(p.get("formattedAddress", ""))
    cl = city.lower()
    if cl in OUT_COUNTY or (state and state != "OR"):
        return False, f"out of market ({city}, {state})"
    if cl and cl not in LANE:
        return False, f"out of market ({city})"
    if any(b in nl for b in BIGBOX):
        return False, "big-box / retail"
    if any(u in nl for u in UTILITY_KW):
        return False, "utility / co-op"
    types = set(p.get("types", []))
    has_type = bool(types & TYPE_KEEP[trade])
    has_kw = any(k in nl for k in NAME_KW[trade])
    # pure supplier with no contractor signal
    if any(s in nl for s in SUPPLY_KW) and not has_type:
        return False, "supplier / wholesaler"
    if not has_type and not has_kw:
        return False, "wrong type for trade"
    return True, ""

def flags_for(p, addr_counts, phone_counts):
    f = []
    name = (p.get("displayName", {}) or {}).get("text", "")
    rating = p.get("rating") or 0
    rc = p.get("userRatingCount") or 0
    phone = p.get("nationalPhoneNumber", "")
    ac = re.match(r"\((\d{3})\)", phone)
    ac = ac.group(1) if ac else ""
    street, city, state, zipc = parse_addr(p.get("formattedAddress", ""))
    if ac in TOLLFREE:
        f.append("toll-free number (lead-gen signal)")
    elif ac and ac not in IN_STATE_AC:
        f.append(f"out-of-state area code {ac}")
    if rc <= 2:
        f.append(f"thin reviews ({rc}) — low confidence")
    elif rating >= 5.0 and rc <= 5:
        f.append(f"perfect rating on only {rc} reviews")
    if street and addr_counts.get(street.lower(), 0) > 1:
        f.append("shares address with another listing (possible cluster)")
    if phone and phone_counts.get(phone, 0) > 1:
        f.append("shares phone with another listing (possible duplicate)")
    wc = website_cell(p.get("websiteUri"))
    if wc.startswith("SOCIAL ONLY"):
        f.append("social-only web presence (site gap)")
    elif wc == "NO WEBSITE FOUND":
        f.append("no website (site gap)")
    if len(name.split()) >= 7:
        f.append("long/keyword-stuffed name")
    return f

def row_of(p):
    name = (p.get("displayName", {}) or {}).get("text", "")
    street, city, state, zipc = parse_addr(p.get("formattedAddress", ""))
    return {
        "Business Name": name,
        "Rating": p.get("rating"),
        "Review Count": p.get("userRatingCount") or 0,
        "Phone": p.get("nationalPhoneNumber", ""),
        "Website": website_cell(p.get("websiteUri")),
        "Street Address": street,
        "City": city, "State": state, "ZIP": zipc,
        "Google Maps Link": f"https://www.google.com/maps/place/?q=place_id:{p.get('id')}",
        "Google Place ID": p.get("id"),
    }

COLS = ["Business Name","Rating","Review Count","Phone","Website",
        "Street Address","City","State","ZIP","Google Maps Link","Google Place ID"]

def main():
    collected = {}
    for t in TRADE_ORDER:
        f = os.path.join(INPUTS, f"collected_{slug(t)}.json")
        collected[t] = json.load(open(f))

    # global clusters across everything collected
    addr_counts = collections.Counter()
    phone_counts = collections.Counter()
    seen_global = set()
    for t in TRADE_ORDER:
        for p in collected[t]:
            if p["id"] in seen_global: continue
            seen_global.add(p["id"])
            street, *_ = parse_addr(p.get("formattedAddress",""))
            if street: addr_counts[street.lower()] += 1
            if p.get("nationalPhoneNumber"): phone_counts[p["nationalPhoneNumber"]] += 1

    summaries = {}
    per_trade_rows = {}
    for t in TRADE_ORDER:
        kept, dropped, flagged = [], [], []
        for p in collected[t]:
            ok, reason = kept_for_trade(p, t)
            name = (p.get("displayName",{}) or {}).get("text","")
            if not ok:
                dropped.append((name, reason))
                continue
            fl = flags_for(p, addr_counts, phone_counts)
            kept.append(p)
            if fl:
                flagged.append((name, fl))
        # write resumable input of kept places
        json.dump(kept, open(os.path.join(INPUTS, f"inputs_{slug(t)}.json"),"w"), indent=1)
        rows = [row_of(p) for p in kept]
        rows.sort(key=lambda r: (-(r["Rating"] or 0), -(r["Review Count"] or 0)))
        per_trade_rows[t] = rows
        path = os.path.join(OUT, f"{PREFIX}_{slug(t)}_4star_plus.csv")
        with open(path, "w", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=COLS, quoting=csv.QUOTE_MINIMAL)
            w.writeheader(); w.writerows(rows)
        summaries[t] = {"kept": len(kept), "dropped": dropped, "flagged": flagged,
                        "no_site": [r["Business Name"] for r in rows
                                    if r["Website"] in ("NO WEBSITE FOUND",) or r["Website"].startswith("SOCIAL ONLY")]}
    json.dump(summaries, open(os.path.join(OUT,"_summaries.json"),"w"), indent=1)
    return per_trade_rows, summaries

if __name__ == "__main__":
    rows, summ = main()
    for t in TRADE_ORDER:
        s = summ[t]
        print(f"\n=== {t} (Tier {TIERS[t]}) — kept {s['kept']}, dropped {len(s['dropped'])}, flagged {len(s['flagged'])} ===")
        print("  no-site:", ", ".join(s["no_site"]) or "none")
