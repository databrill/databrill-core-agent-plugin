# Common questions and how to answer them

Use an MCP tool when one matches the question. It applies Databrill's metric
definitions, bounds the query, and returns freshness metadata. Use a Deno or n8n
query only for data that has no matching tool or for a grain the tool cannot
express.

Before every answer, establish:

- workspace, marketplace/store, and product scope;
- complete comparison periods and the latest available source date;
- the requested grain and currency;
- whether missing rows mean zero, unavailable data, or an unconfigured source;
- whether the product was in stock — a stockout explains a sales fall, a
  conversion collapse and ruined ad efficiency at once, so rule it out before
  any other cause of the three.

Two habits change most answers from a number into a finding: report every ratio
against a baseline (the store's own average and the same product in a prior
period), and break a flat store total down by family before concluding nothing
happened. [Diagnosis methods](diagnosis-methods.md) has both, plus the
decomposition behind "why did ACOS move".

## Advertising

Question: How are ads performing, and where is spend inefficient?

Preferred path: `loadAds` with the requested stores and period, `derived: true`,
grouped first by store or ad type, then by product/campaign for the weak
segment.

Report impressions, clicks, spend, attributed revenue, CTR, conversion, CPC,
ACOS, and ROAS. State that advertising attribution and source data lag. If the
ad-type breakdown returns a single row, say that the store runs only that format
rather than presenting an empty-looking result.

Question: Why is ACOS too high / why did efficiency drop?

Preferred path: confirm stock first, then `loadAds` three times — the product,
the store average for the same period, and the product in a prior period —
before decomposing the move into CPC, conversion rate, and average order value,
and testing whether the budget mix moved rather than performance. See
[Diagnosis methods](diagnosis-methods.md).

Question: Are ads profitable?

Preferred path: `loadEconomics`. If the caller has not supplied cost inputs,
report only the ad rollup and explicitly say that net margin is not yet real.
Never invent COGS or fees.

## Sales, traffic, and conversion

Question: Why did sales drop?

Preferred path: `salesDropDiagnosis`, followed by `loadTraffic`, `loadAds`, and
`loadRank` only for the largest suspected cause. Keep the recent and baseline
windows explicit.

Question: Which listings have a conversion problem?

Preferred path: `loadTraffic`, grouped by ASIN and week. Look for falling
conversion with stable sessions. Use `loadRank` for organic visibility and
`loadAds` for paid efficiency before assigning a cause.

Question: How many orders did we receive by SKU/day/status?

Database path: query `amazon_orders_by_day_and_sku` when its grain fits, or the
`amzspapi_orders_v0__Order` and `amzspapi_orders_v0__OrderItem` tables for order
detail. First inspect the catalog of the selected database, because the exact
source coverage and status fields matter.

## Search and rank

Question: Which search terms are opportunities?

Preferred path: `loadSqp`. Rank queries by market impressions, then compare
impression, click, and purchase share. A large market with weak impression share
is an acquisition opportunity; strong clicks with weak purchases suggests a
conversion or offer problem — check our median price against the market's median
price for that term before saying so. Work at family level; per-ASIN purchase
counts are too small to interpret. If you drop to SQL, read [Search Query Performance data shape](sqp-data-shape.md) first: the market totals repeat
across our ASIN rows, and Amazon's per-search click rate is not a click-through rate.

Question: Which advertised search terms waste spend, or deserve a keyword?

Preferred path: `loadSearchTerms` for the product, grouped by campaign, ad group
and target. With `clicksMin` set, a term without purchases is a candidate for a
negative keyword and a term with purchases a candidate for a keyword of its own.

Question: Is organic rank improving?

Preferred path: `loadRank` scoped to the ASIN and marketplace. Lower numeric BSR
is better. Compare like categories: `categoryKind`, from the category type
stored with each rank, says whether a row is a subcategory or a department rank,
and a product has ranks in several categories.

## Inventory

Question: How many units of Amazon FBA stock do we hold?

Preferred path: `loadInventory`, with stock per FNSKU in `data` and totals per
ASIN and family — see `dbl-metrics-amazon-inventory`. Total one marketplace at a
time; FNSKUs overlap across marketplaces, so a cross-marketplace total double
counts. In SQL, read `amzfact_fnsku_fbaInventory_latest` and never total
`amzspapi_fbaInventory_v1__InventorySummary` or the
`amazon_fba_inventory_summary` view: they are keyed by seller SKU and repeat a
commingled FNSKU once per label, which overstates fulfillable units
substantially.

Question: Were we out of stock last month? When did this product run out, and did it come back?

Preferred path: `loadAmazonFbaStockouts`. It returns stockout episodes per
merchant, marketplace and FNSKU, from `amzfact_fnsku_fbaInventory_history`
where the store has it and from the FBA inventory ledger for the days before.
On ledger days its episodes are a lower bound: a stockout with units reserved
in the centres is not visible there. See
`dbl-metrics-amazon-inventory-history` for its fields.

Question: How much FBA stock did we hold on a past date?

Preferred path: `executeSql` against `amzfact_fnsku_ledger_history`, Amazon's
inventory ledger by fulfilment centre and day — see
`dbl-metrics-amazon-inventory-history`. The table is sparse: a day an FNSKU sat
at zero has no row, so fill the calendar and treat a missing row as zero, or
every stockout disappears; a day with no row at all for the merchant is a
report Amazon returned empty, not a day at zero. It has no marketplace column; join
`amazon_fulfillment_center` for each centre's country. `amzfact_fnsku_fbaInventory_history` starts
only when the workspace began recording it, so it cannot answer for an older
period.

Question: Should advertising change because of Amazon inventory?

Preferred path: `loadInventory`, read with `dbl-ask-inventory-pacing`. The tool
returns runway and ad spend per ASIN and family; the guide turns them into a
decision. Judge each ASIN before its family, since a family total hides one that
has run out. Where one stock pool serves several marketplaces, as Amazon's
Pan-European FBA does, each of those marketplaces' runway reads longer than the
stock supports.

Question: What stock is held by The Fulfillment Lab?

Preferred path when the connector announces it: `loadTflInventory`. It selects
the latest daily warehouse snapshot independently for each TFL connector and
joins names and SKU mappings by `productId`. Use `maxAvailable` for a low-stock
list and `asOf` for the latest snapshot on/before a past date. On user- and
organization-scoped connections, select a `wsid` from the tool's choices;
only workspaces with TFL MCP access enabled are offered. A workspace-scoped
connection needs no `wsid` argument.

If the tool is absent, no workspace covered by the connection has TFL MCP
access enabled. If a workspace is missing from the tool's `wsid` choices,
it is not eligible for that tool through this connection. Neither absence
means stock is zero.

Database fallback: run `scripts/examples/tfl-inventory.sql`. Use
`tfl_inventorySummary_v1__ProductWarehouse` only for monthly movements; its
beginning/ending values and shipped/received/adjustment measures are
window-relative and must not be confused with the daily warehouse snapshot.

## Shopify

`${CLAUDE_PLUGIN_ROOT}/docs/shopify-data-shape.md` covers the shape and the
traps for every table below. There is no dedicated Shopify MCP tool; all of it
goes through `executeSql`.

Question: How is the Shopify store doing?

Preferred path: `shopify_reports_v1__SalesDaily` and
`shopify_reports_v1__SessionsDaily` — see `dbl-metrics-shopify-sales`. LEFT JOIN
sessions to sales: a missing sales day means zero sales, not missing data, and an
INNER JOIN drops the store's worst days. Rates are unit fractions and are the
source's own; `discounts` and `returns` are already negative.

Question: What sold on Shopify, and what was refunded?

Preferred path: `shopify_orders_v1__Order` with
`shopify_orders_v1__OrderLineItem` — see `dbl-metrics-shopify-orders`. Filter
`NOT "test"`, use the `*ShopAmount` columns, and use `currentQuantity` for units
sold. This family can reach much further back than the daily reports and counts
differently from them; name which source you used.

Question: What products, variants and prices exist on Shopify?

Preferred path: `shopify_products_v1__Product` with
`shopify_products_v1__ProductVariant` — see `dbl-metrics-shopify-catalog`. It is
a current snapshot, not a history; for a price at the time of sale use the line
item.

Question: What stock does the Shopify store hold?

Preferred path: `executeSql` against `shopify_inventory_v1__InventoryLevel` —
see `dbl-metrics-shopify-inventory`. Filter `WHERE "tracked"`; untracked levels
are returned too, and their numbers do not move with sales. Freshness is
`fetchedAt`, never `shopifyUpdatedAt`. Negative quantities are real.

Question: How much stock do we have in total, across Amazon, TFL and Shopify?

There is no one number. The three are separate sources with separate grains and
clocks, and Shopify's locations can BE the TFL warehouse rather than a separate
pool — where that happens the two still report substantially different available
quantities. Give three labelled figures with their timestamps and say a combined
total would be an estimate.

Question: Which products are at risk of storage fees or overstock?

Amazon path: take unit counts and runway from `loadInventory`, and the ads
decision from `dbl-ask-inventory-pacing`. Inspect `amzreport_FBA_INVENTORY_PLANNING` for
inventory age and storage-fee detail, which the tool does not return — but
do not take its unit totals over the tool's. `amazon_fba_inventory_summary`
is per seller SKU and must not be totalled.

## Listings and catalog

Question: Which Amazon products, families, ASINs or seller SKUs are available?

Preferred path: [loadProducts](data-coverage.md#loadproducts). Browse configured
families with the default `level: "family"`, or choose `parentAsin`, `asin` or
`sku` for store-scoped detail. Use `products` for known families/ASINs, `stores`
for marketplace scope and `search` for a literal title/family substring. The
tool reference covers returned fields and paging.

Question: Which listings are open, missing, inactive, or changing price?

Database path: start with `amazon_listing_open` and `amazon_listing_all`. Use
raw listing or offer tables only when the views omit a required field. Select
columns explicitly instead of returning entire JSON payloads.

Question: Which child ASIN belongs to which family?

Preferred path: `loadProducts` with `level: "asin"`, the relevant `stores`
and the known child ASIN in `products`; read its configured `family` field.
Use family level to browse families. After choosing products, the metric tools
take family names in `products`, and `loadAds`, `loadSearchTerms` and
`loadTraffic` take `groupBy: "family"` — no SQL needed for that analysis.

Database path: use `brand_config_amazon_asin` (ASIN → family) and
`brand_config_amazon_family`. The better-named `brand_ontology_amazon_asin` and
`brand_ontology_amazon_family` views can be **empty** even when the config
tables underneath are complete, because they require an ontology
category/variant layer a workspace may not fill in. An empty view is not
evidence that the catalogue has no families. Keep parent ASIN, child ASIN, SKU,
and configured family distinct. See [Product families](product-hierarchy.md).

## Returns, reimbursements, fees, and settlement

Question: What is driving returns or reimbursements?

Database path: inspect `amzreport_FBA_CUSTOMER_RETURNS` and
`amzreport_FBA_REIMBURSEMENTS`; group by reason, disposition, marketplace, SKU,
and complete period. Do not equate returned units with refunded revenue without
a defensible join.

Question: Reconcile settlement or ledger totals.

Database path: use the settlement summary/detail or ledger fact relations. State
the currency and whether the query follows event, posted, settlement, or payout
dates. Reconciliation deserves a saved SQL file and validation totals, not an
ad-hoc dashboard-only query.

## Walmart

Question: What are Walmart orders or WFS inventory?

Database path: inspect `wmt_orders_v3__Order`, `wmt_orders_v3__OrderLine`, and
`wmt_inventory_v3__Wfs`. There is no dedicated Walmart MCP metric tool yet.

## A safe off-menu workflow

1. Read [What data the MCP returns](data-coverage.md).
2. Run `listTables` for the selected workspace (or `scripts/catalog.ts` with a
   direct credential).
3. Find candidate tables in the [declared schema](schema/README.md): open the
   group's `index.tsv` for the channel in question, then the YAML of the tables
   you pick — keeping in mind that a workspace may also hold rollups the
   declared schema does not list.
4. Inspect the exact column names and types in the selected database with
   `describeTable`; never guess.
   [SQL quick reference](sql-reference.md) has the ones that differ per relation.
5. Write one bounded, read-only query with double-quoted identifiers and
   supply values according to the execution path:

    - MCP `executeSql` takes no bind parameters. Put values in the SQL as correctly
      quoted/escaped literals; replace `$1`, `$2`, and so on in reference examples
      with those literals before calling it. Use single quotes for strings and
      double an embedded apostrophe, for example `'O''Brien'`.
    - The Deno helper binds `$1`, `$2`, and so on through `scripts/query.ts --params`.
    - The n8n Postgres node binds them through its Query Parameters field.

6. Check row count, duplicates at the intended grain, nulls, min/max dates, and
   currency before interpreting the result.
7. Save the SQL beside the exported result so the answer is reproducible.

See [Installing Deno and running the helpers](deno.md) and
[Using the database from n8n](n8n.md).
