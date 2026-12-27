# SQL quick reference

Read this before writing SQL against a client database. Every rule below cost a
failed query in testing. It does not replace inspecting the schema of the
selected database — run `listTables` / `describeTable` (or `scripts/catalog.ts`)
first — but it answers the questions that come up every time.

## Supplying query values

`$1`, `$2`, and so on in an example stand for values. Every way of running a query
takes the values beside the SQL, in the order of their numbers:

- MCP `executeSql` and `writeSql`: `params`, a JSON array.
- The [Deno helper](deno.md): `scripts/query.ts --params`, a JSON array.
- The [n8n Postgres node](n8n.md): its Query Parameters field.

In the MCP tools:

- Send each value as it is, without quotes or escaping: `["O'Brien", 5, true, null]`.
- Postgres reads text, numbers and booleans as it reads a quoted literal, and null is
  SQL `NULL`. Where the statement leaves the type open, cast the placeholder: `$1::date`.
- A list goes to an array parameter, as in `"asin" = ANY($1)`, or to a JSON one. An
  object goes to a JSON one. For any other type the call is refused.
- Send a whole number of more than 15 digits as text, because a JSON number that long
  can lose digits.
- Number the placeholders from `$1` without gaps and send one entry for each: Postgres
  refuses a missing entry and an unused one.
- Quoted literals in the SQL work too: use single quotes and double an embedded
  apostrophe, for example `'O''Brien'`.

A list of objects carries many rows in one parameter:

```sql
INSERT INTO "brand_config_amazon_family" ("family", "label")
SELECT r."family", r."label"
FROM jsonb_to_recordset($1) AS r("family" text, "label" text)
ON CONFLICT ("family") DO UPDATE SET "label" = EXCLUDED."label", "updatedAt" = now()
RETURNING "family";
```

Its `params`, where the outer list is `params` itself and the inner one is `$1`:

```json
[[{ "family": "WIDGET_PRESS", "label": "Widget Press" }, { "family": "MUG_KIDS", "label": "Kids' mug" }]]
```

## Quoting

Identifiers that contain a capital letter must be double-quoted, and that
includes table names:

```sql
SELECT "merchantId", "dateFirst" FROM "amzreport_SEARCH_QUERY_PERFORMANCE" ...
```

Unquoted, Postgres lowercases `amzreport_SEARCH_QUERY_PERFORMANCE` and
the relation is not found. Quoting an all-lowercase name is harmless, so quote
everything.

## `ROUND` needs `::numeric`

Several columns are `double precision`, and Postgres has no
`round(double precision, int)`. `ROUND(sum("totalAmount"), 2)` fails with "function
round(double precision, integer) does not exist". Cast first:

```sql
ROUND(sum("totalAmount"::numeric), 2)
```

Many money and measurement columns are `double precision`; the `amazon_*` views and
the Shopify tables use `numeric`. Cast each value inside the aggregate, as here,
so the sum is exact, does not depend on the order Postgres adds the rows in, and
can be rounded.

## Date and store columns per relation

There is no single convention. Snake_case belongs to the `amazon_*` curated views;
camelCase belongs to the raw `amzadapi_*` tables and the `amzagg_*` rollup tables; the raw `amzreport_*`
tables use either, so read each one's columns.

| Relation                                                  | Date column                               | Store columns                          |
| --------------------------------------------------------- | ----------------------------------------- | -------------------------------------- |
| `amazon_sales_and_traffic` (view)                         | `date`                                    | `merchant_id`, `marketplace_id`        |
| `amzreport_SALES_AND_TRAFFIC__skuByDay`                   | `date`                                    | `merchantId`, `marketplaceId`          |
| `amzfact_fnsku_fbaInventory_latest`                       | `observedAtPoll` (timestamptz)            | `merchantId`, `marketplaceId`          |
| `amzadapi_reports_v1__search_asin_placement__byDay`       | `date`                                    | `merchantId`, `marketplaceId`          |
| `amzadapi_reports_v1__product01__byDay`                   | `date`                                    | `merchantId`, `marketplaceId`          |
| `amzreport_SEARCH_QUERY_PERFORMANCE`                      | `dateFirst` / `dateLast` (no single date) | `merchantId`, `marketplaceId`          |
| `amazon_sales_rank__{cc}`                                 | `time` / `lastSeenAt`, a run's two ends   | none — one table per marketplace       |
| `amazon_sales_rank_latest`                                | `time` (timestamptz)                      | `marketplaceId`                        |
| `brand_config_amazon_asin` / `brand_config_amazon_family` | none                                      | none — catalogue config, not per store |

Product keys vary too: `asin` in the rank relations, `child_asin` /
`parent_asin` in `amazon_sales_and_traffic`, `childAsin` / `parentAsin` in
`amzreport_SALES_AND_TRAFFIC__skuByDay`, and `advertisedProductId` in the raw
`amzadapi_reports_v1__*` tables.

## Prefer the curated view over the raw report

`amazon_sales_and_traffic` exposes flat, typed columns — `sessions`,
`page_views`, `units_ordered`, `ordered_product_sales`, `buy_box_percentage`,
`unit_session_percentage` — over the same data that
`amzreport_SALES_AND_TRAFFIC__skuByDay` stores as `sales` and `traffic` JSON
documents. Use the view unless you need a field it drops.

## Sales-rank tables are partitioned; query the parent

`amazon_sales_rank__us__2026_08` is a real partition of
`amazon_sales_rank__us`, not a separate monthly extract. Query the parent and let
partition pruning do the work — no `UNION ALL` across months, and no need to
enumerate which months exist.

A row is one run of an unchanged rank of an ASIN in a category: `time` is the
first fetch that returned the rank (and the partition key), `lastSeenAt` the
last. A run that began before the window is in an earlier month's partition and
still covers days in the window, so select the runs that overlap the window by
both ends, not by `time` alone:

```sql
SELECT "asin", "categoryId", "categoryType", "rank", "time", "lastSeenAt"
FROM "amazon_sales_rank__us"
WHERE "time" < $2 AND "lastSeenAt" >= $1 AND "asin" = ANY($3)
```

`categoryType` is 0 for a department and 1 for a subcategory. For the current
rank, read `amazon_sales_rank_latest` instead: one row per `marketplaceId`,
`asin`, `categoryId` and `categoryType`. The `dbl-metrics-rank` skill gives
the daily rank query.

## Search Query Performance needs its whole key prefix

Counting or grouping `amzreport_SEARCH_QUERY_PERFORMANCE` times out unless
`merchantId`, `marketplaceId`, `timeUnit` and a bounded range on `dateFirst` are
**all** supplied together. The primary key leads with `merchantId`, so filtering
on marketplace or date alone cannot use the index. Nothing is broken; the
columns have to be supplied as a set. If a query times out, check that all four
are present before assuming the table is unusable.

See [Search Query Performance data shape](sqp-data-shape.md) for how to
aggregate it correctly once it responds.

## FBA inventory — one marketplace, then sum over FNSKUs

`amzfact_fnsku_fbaInventory_latest` holds one row per (merchant, marketplace,
FNSKU). FNSKUs repeat across marketplaces, so filter to one marketplace; within
it, sum over FNSKUs and merchants. The quantities are nullable, and NULL means
Amazon did not report the figure:

```sql
SELECT "asin", sum(COALESCE("fulfillableQuantity", 0)) AS fulfillable,
       sum(COALESCE("totalQuantity", 0)) AS total
FROM "amzfact_fnsku_fbaInventory_latest"
WHERE "marketplaceId" = 'ATVPDKIKX0DER'
GROUP BY "asin"
```

Do not total the per-seller-SKU `amazon_fba_inventory_summary` view or its raw
table: a commingled FNSKU repeats once per seller SKU there. The
`dbl-metrics-amazon-inventory` skill has the full rules.

Never deduplicate with `SELECT DISTINCT`: two marketplaces holding the same unit
count collapse into one row and real stock disappears.

## Which advertising table has which numbers

| Relation                                            | Has                                                                                                                         | Lacks                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `amzadapi_reports_v1__search_asin_placement__byDay` | `impressions`, `clicks`, `totalCost`, `sales`, `adProduct`, `campaignId`, `target`, `searchTerm`, `placementClassification` | nothing relevant — but it is search-term grain, so aggregate before use  |
| `amzadapi_reports_v1__product01__byDay`             | `adProduct`, purchases/sales/units incl. `*Halo*`, `detailPageViews`, `brandedSearches`                                     | **impressions, clicks and cost** — efficiency cannot be computed from it |

`amzadapi_reports_v1__product01__byDay` has 61 columns and a name that sounds
like the advertising performance table. It is not. For per-ASIN or per-family
efficiency, call `loadAds` with `groupBy: "asin"` or `"family"`; it also groups
by campaign, ad type and placement. For search terms, call `loadSearchTerms`.
Query `search_asin_placement__byDay` directly only for what neither tool gives,
such as search terms per day.

Sponsored Brands can report a key's metrics in two forms in
`search_asin_placement__byDay`: an aggregate row with an empty
`advertisedProductId`, and per-ASIN rows that name the ASIN. The key is the
primary key without `advertisedProductId` and `advertisedProductSku` (store,
day, ad product, campaign, ad group, ad, target match type, target, search term,
placement). A key can have both forms or either
form alone. Both forms can carry the same metrics, so summing every row counts
such a key twice; keeping only the aggregate rows, or only the per-ASIN rows,
loses the keys that have only the other form. Count each key once: its per-ASIN
rows when it has any, else its aggregate row, as `loadAds` and `loadSearchTerms`
do at every grain:

```sql
SELECT sum(r."totalCost"::numeric) AS "spend"
FROM "amzadapi_reports_v1__search_asin_placement__byDay" r
WHERE r."merchantId" = $1 AND r."marketplaceId" = $2
  AND r."date" BETWEEN $3 AND $4
  AND NOT (r."adProduct" = 'Sponsored Brands' AND r."advertisedProductId" = ''
    AND EXISTS (
      SELECT 1 FROM "amzadapi_reports_v1__search_asin_placement__byDay" t
      WHERE t."advertisedProductId" <> ''
        AND t."merchantId" = r."merchantId" AND t."marketplaceId" = r."marketplaceId"
        AND t."date" = r."date" AND t."adProduct" = r."adProduct"
        AND t."campaignId" = r."campaignId" AND t."adGroupId" = r."adGroupId"
        AND t."adId" = r."adId" AND t."targetMatchType" = r."targetMatchType"
        AND t."target" = r."target" AND t."searchTerm" = r."searchTerm"
        AND t."placementClassification" = r."placementClassification"))
```

An aggregate row that counts names no ASIN; `loadAds` and `loadSearchTerms` give
it the first creative ASIN of its ad (`amzadapi_exports_v1__ad`).
`product01__byDay` has the same two forms per ad, converted product and
`productRelevance`.

In `search_asin_placement__byDay`, `sales` is total attributed sales and
**includes** halo sales on other ASINs (`sales` = `salesPromoted` +
`salesHalo`). `loadAds` reports that total as `revenue`; its `revenueHaloOut` is a breakdown of it, not an addition to it. For
promoted-ASIN-only revenue, subtract `revenueHaloOut`. Halo-in (`*HaloIn`)
comes from `product01__byDay`; a `loadAds` row with `haloInOnly: true` exists
only through it and has no advertised metrics.

Note also that `adProduct` can be an empty string; treat `''` as "unclassified",
not as a fifth ad format.

## Workspace-specific relations

Rollups such as `custom_report_*` and `r26*_*` are provisioned per workspace
and are not in the declared schema (for Amazon,
[`schema/amazon/index.tsv`](schema/amazon/index.tsv); the other groups are
listed in [`schema/README.md`](schema/README.md)). The generated index is a
reference for declared tables and views. Always use `listTables` and
`describeTable` for the workspace you are actually querying; the index alone
does not establish whether a relation exists there.

## Checklist before interpreting a result

1. Is every capitalised identifier quoted?
2. Are merchant and marketplace both filtered, or is the fan-out intentional?
3. Is the date range bounded, and does it use that relation's date column?
4. Are rates computed from summed numerators and denominators rather than
   averaged per row?
5. Does the row count match the grain you expect, or did a join duplicate rows?
