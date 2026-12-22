---
name: dbl-metrics-ads
description: Analyze Amazon PPC advertising performance metrics including impressions, clicks, orders, spend, sales, CTR, CR, CPC, ACOS, and ROAS. Use when the user asks about ad performance, PPC metrics, advertising efficiency, campaign analysis, ACOS/ROAS, spend by ad type (SP/SB/SBV/SD), search-term harvesting or negative keywords. Do not use for Search Query Performance or market share on keywords.
metadata:
    type: metric
    audience: client
    tool: loadAds, loadSearchTerms
---

# Ad performance (PPC)

Fetch advertising metrics from the **`core`** MCP server's
**`loadAds`** tool. Do not write SQL for this — call the tool. For the customer
search terms behind the ads, call `loadSearchTerms` (see "Search terms").

## Call

On user- and organization-scoped connectors, call `listWorkspaces` and pass the
selected `wsid`. A workspace-scoped connector supplies it in the URL. Never
infer a target from `stores` or a `listWorkspaces` result with one entry. Query
workspaces separately and keep currencies separate.

`loadAds` parameters:

- **`stores`** (required) — country code (e.g. `US`, `DE`), region (`na`, `eu`,
  `fe`), a marketplaceId, `*`, or `{merchantId}-{scope}`.
- **`when`** (required) — ISO 8601 interval or duration:
  `2026-04-13/2026-04-19`, `P7D`, `P4W/2026-04-19`.
- **`groupBy`** (required) — comma-separated:
  `asin, family, parentAsin, campaign,
  adType, placement, target, adgroup, country, store, merchant, marketplaceId`.
  Use `store` if no breakdown is needed.
- `timeUnit` — `DAY|WEEK|MONTH|QUARTER|YEAR` (optional).
- `products` — family names, parent ASINs (auto-expanded), or child ASINs
  (optional).
- `filter` — e.g. `campaignName:=:value` (optional).
- `derived` — include `ctr, cr, cpc, acos, roas` (default false).
- `nested` — nest halo metrics into `adStats*` objects (default false).

Example: "how did SBV do in the US last 4 weeks" →
`loadAds({ stores: "US", when: "P4W", groupBy: "adType", derived: true })`.
If that breakdown returns one row, the store runs one ad format — say so
explicitly rather than reporting an empty-looking result.

Group by `family` (or `parentAsin`) whenever the question is about a product:
a single variant may sell too few units to conclude anything while its family
sells enough to. See
`${CLAUDE_PLUGIN_ROOT}/docs/product-hierarchy.md`.

## Read the output

`data[]` rows carry
`impressions, clicks, addToCart, purchases, units, spend,
revenue`, halo
(`*HaloOut`, `*HaloIn`), and — with `derived` — `ctr, cr, cpc, acos,
roas`.
A row with `haloInOnly: true` exists only because of halo-in sales (another
product's ads were credited with selling this one): its advertised and halo-out
metrics are zero, so leave it out of spend, ACOS and CTR comparisons and do not
read it as an advertised product. `groupBy: "placement"` reports all halo-in on
such a row, with a null placement. `meta.dateDataLatest` is the latest date with
ad data for the selected stores (Amazon's ad reports lag 1–2 days); it is null
when those stores have no ad data at all.

State each metric with its value, and name the ASIN or family beside any product
you mention. ACOS = spend/sales (lower is better); ROAS = sales/spend.
`revenue` is total attributed sales and already includes halo out; the
`*HaloOut` / `*HaloIn` fields break it down, so never add them on top.

## Search terms

Call `loadSearchTerms` for keyword harvesting and negative-keyword work. Start
from the product. Example: "which search terms waste money on the garlic press" →
`loadSearchTerms({ stores: "US", when: "P30D", products: "Garlic_Press", groupBy: "campaign,adGroup,target", clicksMin: 10 })`,
because a negative keyword is set in a campaign or an ad group. The same call with
`groupBy: "family"` gives each term's total for the family, and with `"asin"` its
split by child ASIN.

- **`stores`** (required) — as for `loadAds`.
- **`when`** (required) — as for `loadAds`, up to 90 inclusive dates.
- **`groupBy`** (required) — comma-separated:
  `campaign, adGroup, target, adProduct, asin, parentAsin, family`. It sets the
  level of detail; `products` alone does not split the rows.
- `products` — family names, parent ASINs or child ASINs (optional).
- `clicksMin` — keep rows with at least this many clicks over the window
  (optional).
- `campaignId`, `adGroupId`, `searchTerm`, `adProduct` — exact filters (optional).
- `rowLimit` (1–1000, default 100) and `offset` (0–10000, default 0).

Every row has the original `searchTerm`, which may be a query or a product
identifier, with `merchantId`, `marketplaceId`, `currency`, the fields `groupBy`
names and `impressions, clicks, spend, purchases, units, sales`. `target` and
`targetMatchType` are the bid target, not the term. Keep merchants, marketplaces
and currencies separate. Consider terms that spent money without purchases
alongside converting terms, and verify a term's meaning before proposing a
negative keyword.

Impressions are incomplete, so never calculate CTR from this tool. Each Sponsored
Brands figure counts once; one reported without an ASIN is assigned to the first
ASIN of its ad's creative, so read a split by ASIN with that in mind. Rows without
a known ASIN have `asin` `B0000000000` and match no `products` filter. Formats
without reported terms are absent, recent conversions can change and historical
ingestion duplicates can affect totals. `meta.stores` and `meta.dateDataLatest`
give the latest source dates.

A page's totals cover its rows only: say which pages you analyzed. When
`meta.hasMore` is true, continue with `meta.nextOffset`, the explicit
`meta.dateFirst` and `meta.dateLast`, and the same `groupBy` and filters. If
`meta.narrowingRequired` is true, narrow the dates, products, campaign, ad group or
term, or raise `clicksMin`. If a call times out, use fewer stores, a shorter window
or one `campaignId`.

## Diagnose, don't restate

Read `${CLAUDE_PLUGIN_ROOT}/docs/diagnosis-methods.md` before answering "ACOS is
too high" or "why did efficiency drop". The short form:

1. **Check stock first.** A stockout wrecks every ad metric with a cause that
   has nothing to do with ads. Check `inventoryPacing` for the family's runway,
   or `fulfillableQuantity` in `amzfact_fnsku_fbaInventory_latest` (see
   `dbl-metrics-amazon-inventory`), and `buy_box_percentage`; for a past
   period, check the days at zero with `dbl-metrics-amazon-inventory-history`.
   If stock is at or near zero, say so and hand off to `dbl-ask-inventory-pacing`.
2. **Never report a ratio alone.** Fetch the store-wide figure for the same
   period (`groupBy: "store"`) and the same product in a prior period. A
   product's ACOS only means something against its store's average and its own
   earlier value — which also gives a defensible target.
3. **Decompose a move.** `ACOS = CPC ÷ (CR × AOV)`. Measure all three across
   both periods; the culprit names itself instead of being guessed.
4. **Then test allocation.** If conversion or AOV is the culprit, hold each
   campaign's current performance fixed and restore the old budget split. If
   that closes most of the gap it is a budget-mix problem, not a performance
   problem — a completely different fix.

With one ad format, break down by campaign _type_ (auto / broad / product
targeting / manual keyword), which an account may encode in its campaign names.

## SQL fallback (only for things the tool can't express)

Read `${CLAUDE_PLUGIN_ROOT}/docs/sql-reference.md` first — it has the date/store
column table, quoting and `::numeric` rules, and which ad relation holds which
numbers. For the declared columns and types of any Amazon table, read
`${CLAUDE_PLUGIN_ROOT}/docs/schema/amazon/index.tsv` and then that table's
`.yaml` beside it.

- `amzadapi_reports_v1__search_asin_placement__byDay` — adds `adProduct`,
  `campaignId`, `target`, `searchTerm`, `placementClassification`, `totalCost`;
  use `loadSearchTerms` for term totals and `loadAds` for supported breakdowns;
  aggregate the source rows for other report grains.
- `amzadapi_exports_v1__campaign` — campaign names, states, budgets.
- `amzadapi_reports_v1__product01__byDay` — **has no impressions, clicks or
  cost**, despite the name. It carries the ad-format and halo breakdown only;
  advertising efficiency cannot be computed from it.

Always double-quote identifiers.
