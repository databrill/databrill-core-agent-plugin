---
name: dbl-metrics-rank
description: Track Best Sellers Rank (BSR) / organic rank trend per ASIN over time, by subcategory. Use when the user asks about BSR, best sellers rank, organic rank, category rank, rank trend, or whether a product's rank is rising or falling.
metadata:
    type: metrics
    audience: client
    tool: loadRank
---

# Best Sellers Rank (BSR) trend

Fetch daily Best Sellers Rank from the **`core`** MCP server's **`loadRank`**
tool.

## Call

On user- and organization-scoped connectors, call `listWorkspaces` and pass the
selected `wsid`. A workspace-scoped connector supplies it in the URL. Never
infer a target from `stores` or a `listWorkspaces` result with one entry; do not
merge rank histories across accounts.

`loadRank` parameters:

- **`stores`** (required), **`when`** (required) — as for the other tools.
- `products` — recommended filter (family / parent / child ASIN); rank tables
  are large, so scope to the products in question.

Example: "is B012345678's rank in US improving" →
`loadRank({ stores: "US", when: "P4W", products: "B012345678" })`.

`products` also takes a family name, which may be what a client means by "the
product" — a family can hold many variants
(`${CLAUDE_PLUGIN_ROOT}/docs/product-hierarchy.md`).

## Read the output

`data[]` rows: `country, asin, date, firstSeenAt, lastSeenAt, rank, category,
categoryKind, categoryName` — one row per ASIN, category and day. `date` is the
marketplace's local calendar day. Databrill stores a rank as a run: the
fetches of one ASIN and category that returned the same rank, from the first to
the last. A row holds the rank of the run that covers its day, and
`firstSeenAt` and `lastSeenAt` are that run's first and last fetch times in UTC,
so either can fall outside `date`. They are not the time of a reading on that
day. A day after a run was last seen has no row until the next fetch returns a
rank for the category. **Lower rank = better** (rank 1 is the top seller). A
rising integer over time = the product is slipping. `meta.missingRankTables`
lists any requested country that has no rank table (no data for it).

An ASIN is ranked in more than one category at once. `categoryKind`, from the
category type stored with each rank, is `subcategory` for a browse-node
category and `department` for a top-level category such as
`home_improvement`; compare ranks only within one category, never a
subcategory rank against a department rank. A subcategory's `categoryName`
resolves where the client DB has `amazon_browse_node`, otherwise it reads
`subcategory <code>`; a department's `categoryName` is its key. The rank
numbers are exact either way.

A drop in the _number of ASINs with rank rows_ is a strong stockout signal — a
family that sells out loses its products from the rankings. Count the ASINs
with a row on each day, not just ranks.

## SQL fallback

Sources: `amazon_sales_rank__{cc}` (the history, one table per marketplace),
`amazon_sales_rank_latest` (the current rank) and `amazon_browse_node` for
subcategory names.

A row of `amazon_sales_rank__{cc}` is one run of an unchanged rank of an ASIN
in a category: `time` (timestamptz) is the first fetch that returned the rank,
`lastSeenAt` the last, then `asin`, `categoryId`, `categoryType` (0 a
department, 1 a subcategory) and `rank`. There is no `date` column and no row
per fetch. The rank on a marketplace-local day is the run with the greatest
`time` before the day's end whose `lastSeenAt` is on or after the day's
start; a day after a run's `lastSeenAt` has no rank from that run. A run that
began before the window still covers days in it, so select runs by both ends,
never by `time` alone. One row per ASIN, category and day (the time zone is
`amazon_marketplace.time_zone`, `America/Los_Angeles` for US):

```sql
SELECT DISTINCT ON (r."asin", r."categoryId", d."day")
	r."asin", r."categoryId", r."categoryType", r."rank", d."day"::date AS "date"
FROM "amazon_sales_rank__us" r
CROSS JOIN LATERAL generate_series(
	greatest((r."time" AT TIME ZONE 'America/Los_Angeles')::date, $1::date)::timestamp,
	least((r."lastSeenAt" AT TIME ZONE 'America/Los_Angeles')::date, $2::date)::timestamp,
	interval '1 day'
) AS d("day")
WHERE r."time" < ($2::date + 1)::timestamp AT TIME ZONE 'America/Los_Angeles'
	AND r."lastSeenAt" >= $1::date::timestamp AT TIME ZONE 'America/Los_Angeles'
	AND r."asin" = ANY($3)
ORDER BY r."asin", r."categoryId", d."day", r."time" DESC
```

`amazon_sales_rank_latest` holds the newest rank per `marketplaceId`, `asin`,
`categoryId` and `categoryType`, with `time` the newest fetch that returned
it. Each category keeps its own `time`: a category the newest fetch of an ASIN
left out keeps its last rank and an older `time`, so compare a row's `time`
with the ASIN's newest before calling it current.

`amazon_sales_rank__us__2026_08` is a real partition of `amazon_sales_rank__us`,
not a separate extract: query the parent and let partition pruning work. No
`UNION ALL` across months. Scope by `asin` too. Double-quote identifiers; see
`${CLAUDE_PLUGIN_ROOT}/docs/sql-reference.md`.

For the declared columns and types of any Amazon table, read
`${CLAUDE_PLUGIN_ROOT}/docs/schema/amazon/index.tsv` and then that table's
`.yaml` beside it. `amazon_sales_rank_latest` is declared there; the
per-marketplace `amazon_sales_rank__{cc}` tables are built from a template and
are not.
