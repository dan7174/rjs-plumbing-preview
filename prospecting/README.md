# Medford / Rogue Valley Trade Prospect Lists

Generated with the Local Trade Prospect List Builder (v4) method. Market boundary
is **Jackson + Josephine counties** (the whole Rogue Valley). Rating floor 4.0,
prefix `MED`. Six trades: roofing, HVAC, kitchen & bath (Tier 1), plumbing,
electrical, gutters (Tier 2).

## Layout
- `scripts/config.py` — market setup + the county allowlist (in-county cities/ZIPs,
  adjacent out-of-county towns) and per-trade keep rules. No secrets.
- `scripts/search.py` — runs Google Places Text Search (New), caches each query's
  raw response to `cache/`. Reads the key from the `PLACES_KEY` env var.
- `scripts/build_trades.py` — builds each `outputs/MED_<trade>_4star_plus.csv` from
  the cache. Filters on name + Google category types only (no review-text calls).
- `scripts/build_master.py` — dedups by Place ID into the master + no-website shortlist.
- `scripts/build_workbook.py` — packages the Excel workbook and prints the saturation read.

## Deliverable
`outputs/MED_rogue_valley_trade_prospect_lists.xlsx` — tab 1 master, tab 2 no-website
shortlist, then one tab per trade.

## Re-run / add a trade (no duplicate API calls)
```
export PLACES_KEY=...            # key restricted to Places API (New)
cd prospecting/scripts
python3 search.py                # only uncached queries hit the API
python3 build_trades.py
python3 build_master.py
python3 build_workbook.py
```
To add a trade, append it to `TRADES` in `config.py` and run the four scripts; the
cached responses for existing trades are reused.

## Note on the API key
The key is never written into any file here — it is read from `PLACES_KEY` at runtime.
Rotate the key if it was ever pasted into a chat transcript.
