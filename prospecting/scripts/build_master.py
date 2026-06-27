#!/usr/bin/env python3
"""Build the master and the no-website opportunity shortlist from per-trade CSVs.

No API calls: websites are reused from the per-trade CSVs. Master dedups by
Google Place ID, lists every trade a business appears on, and tiers by the
highest tier among those trades.
"""
import os, sys, csv, glob, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "outputs")
sys.path.insert(0, HERE)
import config  # noqa

SLUG_META = {config.slug_for(t["name"]): (t["display"], t["tier"]) for t in config.TRADES}
MASTER = os.path.join(OUT, f"{config.PREFIX}_all_trades_4star_plus_master.csv")
SHORTLIST = os.path.join(OUT, f"{config.PREFIX}_no_website_opportunity_shortlist.csv")


def trade_csvs():
    files = []
    for fp in sorted(glob.glob(os.path.join(OUT, f"{config.PREFIX}_*_4star_plus.csv"))):
        base = os.path.basename(fp)
        m = re.match(rf"{config.PREFIX}_(.+)_4star_plus\.csv$", base)
        if not m:
            continue
        slug = m.group(1)
        if slug in SLUG_META:
            files.append((slug, fp))
    return files


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def main():
    by_pid = {}
    per_trade_counts = {}
    for slug, fp in trade_csvs():
        display, tier = SLUG_META[slug]
        n = 0
        for row in csv.DictReader(open(fp)):
            n += 1
            pid = row["Google Place ID"]
            rec = by_pid.get(pid)
            if rec is None:
                rec = dict(row)
                rec["_trades"] = []
                rec["_tier"] = 2
                by_pid[pid] = rec
            if display not in rec["_trades"]:
                rec["_trades"].append(display)
            rec["_tier"] = min(rec["_tier"], tier)  # 1 beats 2
        per_trade_counts[display] = n

    records = list(by_pid.values())

    def sort_key(r):
        rating = r["Rating"]
        unrated = rating == "UNRATED"
        rv = num(r["Review Count"]) or 0
        rt = num(rating) or 0
        return (r["_tier"], unrated, -rt, -rv)
    records.sort(key=sort_key)

    cols = ["Business Name", "Trade(s)", "Tier", "Rating", "Review Count", "Phone",
            "Website", "Street Address", "City", "State", "ZIP",
            "Google Maps Link", "Google Place ID"]
    with open(MASTER, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for r in records:
            w.writerow([
                r["Business Name"], "; ".join(r["_trades"]), f"Tier {r['_tier']}",
                r["Rating"], r["Review Count"], r["Phone"], r["Website"],
                r["Street Address"], r["City"], r["State"], r["ZIP"],
                r["Google Maps Link"], r["Google Place ID"],
            ])

    # shortlist: no real website (NO WEBSITE FOUND or SOCIAL ONLY)
    short = [r for r in records if r["Website"].startswith(("NO WEBSITE", "SOCIAL ONLY"))]

    def short_key(r):
        unrated = r["Rating"] == "UNRATED"
        return (unrated, -(num(r["Rating"]) or 0), -(num(r["Review Count"]) or 0))
    short.sort(key=short_key)
    with open(SHORTLIST, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for r in short:
            w.writerow([
                r["Business Name"], "; ".join(r["_trades"]), f"Tier {r['_tier']}",
                r["Rating"], r["Review Count"], r["Phone"], r["Website"],
                r["Street Address"], r["City"], r["State"], r["ZIP"],
                r["Google Maps Link"], r["Google Place ID"],
            ])

    # stats
    multi = sum(1 for r in records if len(r["_trades"]) > 1)
    t1 = sum(1 for r in records if r["_tier"] == 1)
    unrated = sum(1 for r in records if r["Rating"] == "UNRATED")
    print(f"Unique businesses (by Place ID): {len(records)}")
    print(f"Per-trade kept counts: {per_trade_counts}")
    print(f"On more than one trade list: {multi}")
    print(f"Tier split: Tier 1 = {t1}, Tier 2 = {len(records) - t1}")
    print(f"Unrated: {unrated}")
    print(f"No-website shortlist: {len(short)}")
    print(f"Wrote {os.path.basename(MASTER)} and {os.path.basename(SHORTLIST)}")


if __name__ == "__main__":
    main()
