#!/usr/bin/env python3
"""Master, shortlist, saturation read, and Excel workbook.
Globs the per-trade CSVs in outputs/, reuses their websites, no API calls.
"""
import csv, glob, os, re
import openpyxl
from openpyxl.styles import Font, Alignment
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "outputs")
PREFIX = "EUG"
MARKET = "eugene"

TIERS = {"roofing": 1, "HVAC": 1, "kitchen and bath": 1,
         "plumbing": 2, "electrical": 2, "gutters": 2}
TRADE_ORDER = list(TIERS)
def slug(t): return t.lower().replace(" ", "_")
SLUG2TRADE = {slug(t): t for t in TIERS}

BASE_COLS = ["Business Name","Rating","Review Count","Phone","Website",
             "Street Address","City","State","ZIP","Google Maps Link","Google Place ID"]
MASTER_COLS = ["Business Name","Trade(s)","Tier","Rating","Review Count","Phone",
               "Website","Street Address","City","State","ZIP",
               "Google Maps Link","Google Place ID"]

def trade_csvs():
    out = {}
    for f in sorted(glob.glob(os.path.join(OUT, f"{PREFIX}_*_4star_plus.csv"))):
        base = os.path.basename(f)
        m = re.match(rf"{PREFIX}_(.+)_4star_plus\.csv$", base)
        sl = m.group(1)
        if sl in SLUG2TRADE:
            out[SLUG2TRADE[sl]] = f
    return out

def read_rows(path):
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))

def num(v):
    try: return float(v) if v not in (None,"") else None
    except ValueError: return None

def build_master(csvs):
    by_id = {}
    per_trade_count = {}
    for t in TRADE_ORDER:
        if t not in csvs: continue
        rows = read_rows(csvs[t])
        per_trade_count[t] = len(rows)
        for r in rows:
            pid = r["Google Place ID"]
            if pid not in by_id:
                by_id[pid] = dict(r); by_id[pid]["_trades"] = []
            by_id[pid]["_trades"].append(t)
    master = []
    for pid, r in by_id.items():
        trades = [t for t in TRADE_ORDER if t in r["_trades"]]
        tier = 1 if any(TIERS[t] == 1 for t in trades) else 2
        row = {"Business Name": r["Business Name"],
               "Trade(s)": "; ".join(trades), "Tier": tier,
               "Rating": num(r["Rating"]), "Review Count": int(r["Review Count"] or 0),
               "Phone": r["Phone"], "Website": r["Website"],
               "Street Address": r["Street Address"], "City": r["City"],
               "State": r["State"], "ZIP": r["ZIP"],
               "Google Maps Link": r["Google Maps Link"],
               "Google Place ID": pid, "_ntrades": len(trades)}
        master.append(row)
    master.sort(key=lambda r: (r["Tier"], -(r["Rating"] or 0), -r["Review Count"]))
    return master, per_trade_count

def write_csv(path, cols, rows):
    with open(path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction="ignore")
        w.writeheader(); w.writerows(rows)

def style_sheet(ws, headers, numeric_cols):
    for ci, h in enumerate(headers, 1):
        c = ws.cell(1, ci, h); c.font = Font(name="Calibri", bold=True)
        c.alignment = Alignment(vertical="center")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{ws.max_row}"
    widths = {}
    for col in ws.iter_cols(min_row=1, max_row=ws.max_row):
        ml = max((len(str(c.value)) for c in col if c.value is not None), default=10)
        widths[col[0].column] = min(max(ml + 2, 10), 55)
    for ci, w in widths.items():
        ws.column_dimensions[get_column_letter(ci)].width = w
    for c in ws[1]: pass

def add_sheet(wb, title, cols, rows, numeric=("Rating","Review Count","Tier")):
    ws = wb.create_sheet(title[:31])
    ws.append(cols)
    for r in rows:
        out = []
        for c in cols:
            v = r.get(c)
            if c in numeric and v not in (None, ""):
                v = float(v) if c == "Rating" else int(v)
            out.append(v)
        ws.append(out)
    for ci, h in enumerate(cols, 1):
        c = ws.cell(1, ci, h); c.font = Font(name="Calibri", bold=True)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{ws.max_row}"
    for col in ws.iter_cols(min_row=1, max_row=ws.max_row):
        ml = max((len(str(c.value)) for c in col if c.value is not None), default=10)
        ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(ml+2,10),55)
    for row in ws.iter_rows(min_row=2):
        for c in row:
            if c.value is not None: c.font = Font(name="Calibri")
    return ws

def main():
    csvs = trade_csvs()
    master, ptc = build_master(csvs)
    write_csv(os.path.join(OUT, f"{PREFIX}_all_trades_4star_plus_master.csv"),
              MASTER_COLS, master)

    no_site = [r for r in master
               if r["Website"] == "NO WEBSITE FOUND" or r["Website"].startswith("SOCIAL ONLY")]
    no_site.sort(key=lambda r: (-(r["Rating"] or 0), -r["Review Count"]))
    short_cols = ["Business Name","Trade(s)","Tier","Rating","Review Count","Phone",
                  "Website","City","Google Maps Link"]
    write_csv(os.path.join(OUT, f"{PREFIX}_no_website_opportunity_shortlist.csv"),
              short_cols, no_site)

    # workbook
    wb = openpyxl.Workbook(); wb.remove(wb.active)
    add_sheet(wb, "Master", MASTER_COLS, master)
    add_sheet(wb, "No-Website Shortlist", short_cols, no_site)
    for t in TRADE_ORDER:
        if t not in csvs: continue
        rows = read_rows(csvs[t])
        for r in rows:
            r["Rating"] = num(r["Rating"]); r["Review Count"] = int(r["Review Count"] or 0)
        add_sheet(wb, t if t != "kitchen and bath" else "Kitchen and Bath",
                  BASE_COLS, rows, numeric=("Rating","Review Count"))
    wb.save(os.path.join(OUT, f"{PREFIX}_{MARKET}_trade_prospect_lists.xlsx"))

    # ---- reporting ----
    multi = [r for r in master if r["_ntrades"] > 1]
    t1 = sum(1 for r in master if r["Tier"] == 1)
    t2 = len(master) - t1
    print(f"MASTER: {len(master)} unique businesses")
    print("Per-trade kept:", ", ".join(f"{t} {ptc.get(t,0)}" for t in TRADE_ORDER))
    print(f"On >1 list: {len(multi)}")
    if multi:
        for r in multi: print(f"   - {r['Business Name']}: {r['Trade(s)']}")
    print(f"Tier split: Tier 1 = {t1}, Tier 2 = {t2}")
    print(f"No-website / social-only shortlist: {len(no_site)}")
    print("\nSATURATION READ:")
    for t in TRADE_ORDER:
        if t not in csvs: continue
        rows = read_rows(csvs[t])
        top = max((int(r["Review Count"] or 0) for r in rows), default=0)
        ns = sum(1 for r in rows if r["Website"]=="NO WEBSITE FOUND" or r["Website"].startswith("SOCIAL ONLY"))
        bucket = "saturated" if ns == 0 else "opportunity-rich"
        print(f"   {t} (Tier {TIERS[t]}): top incumbent {top} reviews, {ns} no-site -> {bucket}")

if __name__ == "__main__":
    main()
