# Eugene Metro — Trade Prospect Lists

SEO outreach prospecting lists for home-service contractors in the Eugene, OR
metro (Lane County), built with the Local Trade Prospect List Builder (v3).

## Deliverable

`outputs/EUG_eugene_trade_prospect_lists.xlsx` — one workbook with a Master tab,
a No-Website Shortlist tab, and one tab per trade. This is the hand-off file.

## Setup used

- Market: Eugene metro, OR — boundary is **Lane County**
- Anchor cities: Eugene, Springfield, Cottage Grove, Creswell, Veneta,
  Junction City, Coburg, Oakridge
- Trades: roofing (T1), HVAC (T1), kitchen and bath (T1), plumbing (T2),
  electrical (T2), gutters (T2)
- Minimum Google rating kept: 4.0 (inclusive)

## Files

- `outputs/EUG_<trade>_4star_plus.csv` — per-trade lists (working files)
- `outputs/EUG_all_trades_4star_plus_master.csv` — deduped master w/ Trade(s) + Tier
- `outputs/EUG_no_website_opportunity_shortlist.csv` — no-website / social-only targets
- `outputs/EUG_eugene_trade_prospect_lists.xlsx` — packaged workbook

## Rebuild / add a trade

The run is resumable; raw API responses are cached under `cache/` so reruns make
no new API calls.

```
PLACES_KEY=<places-api-key> python3 places.py   # search + collect (cached)
python3 build.py                                 # filter, flag, websites, per-trade CSVs
python3 master.py                                # master + shortlist + workbook
```

To add a trade later, add it to `TRADES` in `places.py` (and `TIERS` in
`build.py`/`master.py`), rerun the three scripts. Existing trades hit the cache.

Note: this build pulls each business's website inline from the Places Text Search
(New) `websiteUri` field, which returns it directly — so no separate Place Details
call per business is needed.
