# Product families and the catalogue hierarchy

Databrill catalogues can be large and are organised into **families** — groups
of variants of the same item. A workspace maps many ASINs into far fewer
families, and one family can hold many child ASINs.

Family is often the right level to analyse at. A single variant may sell too few
units to conclude anything from while its family sells enough to show a trend.
Before reporting "no signal", check whether you were looking at a variant when
you should have been looking at its family.

## Use the tools first

Start with [loadProducts](data-coverage.md#loadproducts) to discover families
across the workspace, or choose `level: "asin"` and the relevant stores to
look up an ASIN's configured family. These bounded examples use a synthetic
ASIN; a null `family` means the returned row has no configured family:

```text
loadProducts({ level: "family", columns: "family,label,asinCount", limit: 20 })
loadProducts({ level: "asin", stores: "US", products: "B012345678", columns: "asin,family,parentAsin,title", limit: 20 })
```

After choosing products, use the metric tools for analysis.
`loadAds`, `loadSearchTerms`, `loadTraffic`, `loadEconomics`, `loadRank` and
`loadSqp` all accept family names in `products`, and `loadAds`,
`loadSearchTerms` and `loadTraffic` accept `groupBy: "family"`.
`loadInventory` accepts family names in `products` and totals each family in
`families`. This is the supported path and needs no SQL.

```text
loadAds({ stores: "US", when: "P4W", groupBy: "family", derived: true })
loadTraffic({ stores: "US", when: "P8W", groupBy: "family", products: "Garlic_Press" })
```

## In SQL, the mapping is in `brand_config_*`

- `brand_config_amazon_asin` — one row per ASIN: `asin`, `family`, `msku`,
  `labelInFamily`, `labelStandalone`, and a `locationToFamily` JSONB override for
  catalogues where an ASIN belongs to a different family per country. The nullable
  `familyHistorical` and `discontinuedAt` fields record the former family and the
  time the customer discontinued the ASIN.
- `brand_config_amazon_family` — one row per family: `family`, plus optional
  `category`, `msku`, `label`, `description`.

```sql
SELECT f."family",
       count(DISTINCT s."child_asin")                    AS asins,
       sum(s."sessions")                                 AS sessions,
       sum(s."units_ordered")                            AS units,
       ROUND(sum(s."ordered_product_sales")::numeric, 2) AS sales
FROM "amazon_sales_and_traffic" s
JOIN "brand_config_amazon_asin"   a ON a."asin"   = s."child_asin"
JOIN "brand_config_amazon_family" f ON f."family" = a."family"
WHERE s."merchant_id" = $1 AND s."marketplace_id" = $2
  AND s."date" >= $3 AND s."date" < $4
GROUP BY 1
ORDER BY sales DESC
```

Use `a."family"` alone when you only need the key; join
`brand_config_amazon_family` when you want its label or category. Where
`locationToFamily` is populated, prefer
`COALESCE(a."locationToFamily"->>'<country code>', a."family")`.

When a customer discontinues an ASIN, record the time and copy its family to
`familyHistorical` in a single update. Send it through `writeSql` with `params`
holding the discontinuation time, the ASIN and the update time, in that order. Give
both times in UTC with the offset written, as in `2026-01-31T00:00:00Z`. The
condition makes a repeated update preserve the recorded family and time.

```sql
UPDATE "brand_config_amazon_asin"
SET "familyHistorical" = "family", "discontinuedAt" = $1, "updatedAt" = $3
WHERE "asin" = $2 AND "discontinuedAt" IS NULL;
```

Keep `family` and `locationToFamily` as they are. Queries about any date, past dates
included, group an ASIN by them, and unit costs and VAT rates set for a family are
looked up by them, so clearing them would change the figures for past sales. To list
only the current assortment, add `WHERE "discontinuedAt" IS NULL`.
`familyHistorical` is free text, so it still names the former family if `family` is
later changed or cleared.

## The `brand_ontology_*` views can be empty — that is not "no family data"

`brand_ontology_amazon_asin` and `brand_ontology_amazon_family` are the
better-named objects, and they can be empty while the `brand_config_*` tables
underneath are fully populated — `brand_config_amazon_asin` and
`brand_config_amazon_family` carrying a full mapping while both
`brand_ontology_*` views return no rows.

The cause is in the view definitions, not the data.
`brand_ontology_amazon_family` inner-joins `brand_config_ontology_category`, and
`brand_ontology_amazon_asin` requires a linked variant or a family category. A
workspace that maps ASINs to families without filling in the ontology
category/variant layer — `category` and `label` NULL on every family row —
produces two empty views over complete configuration.

So: an empty `brand_ontology_*` result is evidence about the ontology layer, not
about whether family data exists. Check `brand_config_amazon_asin` before
concluding the catalogue has no hierarchy.

## Parent ASINs are a separate axis

`amazon_sales_and_traffic` carries `parent_asin` / `child_asin` — Amazon's own
variation relationship, which is per marketplace and independent of the
Databrill family. `loadAds` exposes both (`groupBy: "parentAsin"` and
`groupBy: "family"`). They may agree, but do not treat them as the same key,
and say which one a rollup used.
