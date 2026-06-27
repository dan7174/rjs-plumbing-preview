#!/usr/bin/env python3
"""Package everything into one Excel workbook and print the saturation read.

Tabs: master, no-website shortlist, then one tab per trade. Header row frozen,
filter dropdowns on, rating/review written as numbers (UNRATED left as text).
"""
import os, sys, csv, glob, re
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "outputs")
sys.path.insert(0, HERE)
import config  # noqa

SLUG_META = {config.slug_for(t["name"]): (t["display"], t["tier"]) for t in config.TRADES}
WB = os.path.join(OUT, f"{config.PREFIX}_{config.MARKET.lower().replace(' ', '_')}_trade_prospect_lists.xlsx")
HEAD_FONT = Font(name="Calibri", bold=True, color="FFFFFF")
HEAD_FILL_KEYS = {}


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def write_sheet(ws, rows):
    header = rows[0]
    ws.append(header)
    rating_idx = header.index("Rating") + 1 if "Rating" in header else None
    review_idx = header.index("Review Count") + 1 if "Review Count" in header else None
    for r in rows[1:]:
        ws.append(r)
    # convert numeric cells
    for row in ws.iter_rows(min_row=2):
        if rating_idx:
            c = row[rating_idx - 1]
            if isinstance(c.value, str) and c.value not in ("", "UNRATED"):
                n = num(c.value)
                if n is not None:
                    c.value = n
        if review_idx:
            c = row[review_idx - 1]
            if isinstance(c.value, str) and c.value not in ("",):
                n = num(c.value)
                if n is not None:
                    c.value = int(n)
    # style header
    from openpyxl.styles import PatternFill
    fill = PatternFill("solid", fgColor="1F4E78")
    for cell in ws[1]:
        cell.font = HEAD_FONT
        cell.fill = fill
        cell.alignment = Alignment(vertical="center")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{ws.max_row}"
    # column widths
    for i, col in enumerate(header, 1):
        width = {"Business Name": 34, "Website": 40, "Google Maps Link": 30,
                 "Google Place ID": 30, "Street Address": 26, "Trade(s)": 22}.get(col, 14)
        ws.column_dimensions[get_column_letter(i)].width = width
    # default body font
    body = Font(name="Calibri")
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.font = body


def read_csv(fp):
    with open(fp) as f:
        return [list(r) for r in csv.reader(f)]


def main():
    wb = Workbook()
    wb.remove(wb.active)

    master = os.path.join(OUT, f"{config.PREFIX}_all_trades_4star_plus_master.csv")
    short = os.path.join(OUT, f"{config.PREFIX}_no_website_opportunity_shortlist.csv")
    write_sheet(wb.create_sheet("Master"), read_csv(master))
    write_sheet(wb.create_sheet("No-Website Shortlist"), read_csv(short))

    for slug, (display, tier) in SLUG_META.items():
        fp = os.path.join(OUT, f"{config.PREFIX}_{slug}_4star_plus.csv")
        if os.path.exists(fp):
            title = display[:31]
            write_sheet(wb.create_sheet(title), read_csv(fp))

    wb.save(WB)
    print(f"Wrote {os.path.basename(WB)}  ({len(wb.sheetnames)} tabs: {wb.sheetnames})")

    # ---- saturation read ----
    print("\nSATURATION READ (no-website share | top incumbent reviews | bucket):")
    for slug, (display, tier) in SLUG_META.items():
        fp = os.path.join(OUT, f"{config.PREFIX}_{slug}_4star_plus.csv")
        rows = list(csv.DictReader(open(fp)))
        total = len(rows)
        nosite = sum(1 for r in rows if r["Website"].startswith(("NO WEBSITE", "SOCIAL ONLY")))
        share = nosite / total if total else 0
        top = max((int(num(r["Review Count"])) for r in rows
                   if num(r["Review Count"]) is not None), default=0)
        if share < 0.15 and top >= 300:
            bucket = "SATURATED"
        elif share >= 0.30:
            bucket = "OPPORTUNITY-RICH"
        else:
            bucket = "MIXED"
        print(f"  Tier {tier}  {display:16}  {nosite}/{total} = {share:5.0%}  "
              f"top={top:>4}  -> {bucket}")


if __name__ == "__main__":
    main()
