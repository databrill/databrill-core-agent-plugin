---
name: dbl-metrics-amazon-inventory
description: Report how many units of Amazon FBA stock a store holds right now — on-hand, fulfillable, inbound, reserved, unfulfillable — by ASIN, FNSKU, or seller SKU. Use when the user asks how much Amazon inventory they have, what is in stock, what is inbound, how much is unsellable or damaged, or wants an FBA stock list for one marketplace. Do not use for stock on past days or past stockouts, for The Fulfillment Lab stock, or for an ads pacing decision.
metadata:
    type: metric
    audience: client
    tool: loadInventory
---

# How much Amazon FBA stock is there?

On a user- or organization-scoped connector, call `listWorkspaces`, select the
workspace, and pass its `wsid` explicitly to every data tool. A workspace-scoped
connector URL supplies that `wsid`. Never infer it from `stores` or from a
`listWorkspaces` result with one entry.

Answer with the `core` MCP server's **`loadInventory`** tool. It holds stock now.
For a past date or period — "were we out of stock in December", "when did it run
out" — use `dbl-metrics-amazon-inventory-history`.

## Call

- `stores` (required) — country / region / marketplaceId / `*` /
  `{merchantId}-{scope}`.
- `products` — child or parent ASINs, family names, FNSKUs or seller SKUs,
  comma-separated and matched exactly. An FNSKU or seller SKU selects its whole
  ASIN; `meta.unmatchedProducts` lists the tokens that matched nothing.
- `velocityDays` (default 7) — only for the sales and runway figures.
- `limit` (default 250, at most 1000) — rows in each collection.

Example: "how many Garlic Presses do we have in Germany?" →
`loadInventory({ stores: "DE", products: "Garlic_Press" })`.

## Read the output

- `data[]` — one row per FNSKU and store, with Amazon's own quantities:
  `fulfillableQuantity` (sellable now, the number for "in stock"), the three
  inbound parts, `totalReservedQuantity`, `totalUnfulfillableQuantity` and
  `futureSupplyBuyableQuantity`, units customers can already buy ahead of their
  arrival. `sellerSkus` lists every label of the FNSKU; its units count once.
  `observedAt` is when Amazon last reported that row.
- `asins[]` and `families[]` — totals per product. `available` adds
  merchant-fulfilled stock (`merchantFulfilled`) to `fulfillable`.
- `meta.stores[]` — `fnskuCount` 0 means the store's FBA stock is unknown, not
  zero, and `fbaObservedAtLast` is how recent it is.

null means Amazon did not report the figure, never zero, and a total with an
unreported part is null. Never add reserved or future supply to stock on hand,
and never add stock across marketplaces (next section).

When `meta.isTruncated` is true, rows are missing: raise `limit` or name
`products` before you total anything.

## Always filter to ONE marketplace

FNSKUs are not unique across marketplaces — the same FNSKU value appears in more
than one marketplace, so a total over several marketplaces double counts.

Total one marketplace at a time, and give every query a `"marketplaceId" = ...`
predicate. Current stock cannot answer a cross-marketplace or worldwide total:
what it gives is per-marketplace figures, and their sum is not a total of units.

(A physical total across countries comes from the inventory ledger, which is
keyed by fulfilment centre and so counts each unit once; see
`dbl-metrics-amazon-inventory-history`. Its newest day trails today by a few
days, so it is a total as of that day, not now.)

Summing across _merchants_ within one marketplace is fine: different merchants
own different physical units.

Common marketplace ids: US `ATVPDKIKX0DER`, CA `A2EUQ1WTGCTBG2`,
UK `A1F83G8C2ARO7P`, DE `A1PA6795UKMFR9`. Read `amazon_marketplace` when unsure.

## SQL fallback

`loadInventory` leaves out the parts of the reserved, unfulfillable and
researching quantities. Read those with `executeSql` from
**`amzfact_fnsku_fbaInventory_latest`**, one row per
`(merchantId, marketplaceId, fnsku)`, and use no other table for a units total.
`amzspapi_fbaInventory_v1__InventorySummary` and the
`amazon_fba_inventory_summary` view are keyed by _seller SKU_ and repeat a
commingled FNSKU's quantities on every seller SKU pointing at it, so summing
them counts the same units several times.

Key: `merchantId`, `marketplaceId`, `fnsku`. Denormalised: `asin`, `condition`.

Quantities, all nullable. `SUM` skips a NULL without a word, so count the
unreported rows beside every total and say when there are any:

- `totalQuantity` — everything Amazon holds for the FNSKU.
- `fulfillableQuantity` — sellable now. This is the number for "in stock".
- `inboundWorkingQuantity`, `inboundShippedQuantity`, `inboundReceivingQuantity`.
- `totalReservedQuantity` and its parts `pendingCustomerOrderQuantity`,
  `pendingTransshipmentQuantity`, `fcProcessingQuantity`.
- `totalUnfulfillableQuantity` and its parts `customerDamagedQuantity`,
  `warehouseDamagedQuantity`, `distributorDamagedQuantity`,
  `carrierDamagedQuantity`, `defectiveQuantity`, `expiredQuantity`.
- `totalResearchingQuantity` and its short/mid/long-term parts.
- `futureSupplyBuyableQuantity` — units Amazon already lets customers buy ahead
  of their arrival (future supply). Not part of `totalQuantity`, and an FNSKU can
  be buyable through it while `fulfillableQuantity` is 0.
  `reservedFutureSupplyQuantity` is the reserved part of future supply.

Freshness: `observedAtPoll` and `observedAtStream` are the instants Amazon
reported the state, by regular report and by notification. The later of the two
is when the row was last confirmed.

An FNSKU that has gone to zero keeps its row, so filter
`COALESCE("totalQuantity",0) > 0` for a "what do we hold" list.

This table is the current state only. `amzfact_fnsku_fbaInventory_history` has
one row per FNSKU per marketplace-local day on which its state changed, with the
lowest, highest, first and last fulfillable and buyable future-supply quantities
among the changes recorded that day. A missing day means unchanged since the
previous row. It has no rows before the workspace began recording it, so use it
for the days the ledger has not reached yet, never for a period further back.
`loadAmazonFbaStockouts` reads this table for its stockout episodes.

`…Last` is exact. `…First`, `…Min` and `…Max` leave out the value the FNSKU
carried into the day, so an FNSKU at 10 all morning that drops to 0 at 15:00 has
`fulfillableMax` 0. For the whole day, read the previous row's `…Last` with
`LAG`:

```sql
SELECT "fnsku", "date",
       COALESCE("prevLast", "fulfillableFirst") AS "openingFulfillable",
       GREATEST("fulfillableMax", "prevLast")   AS "dayMaxFulfillable",
       LEAST("fulfillableMin", "prevLast")      AS "dayMinFulfillable",
       "fulfillableLast"                        AS "closingFulfillable"
FROM (
  SELECT *, LAG("fulfillableLast") OVER (
           PARTITION BY "merchantId", "marketplaceId", "fnsku" ORDER BY "date") AS "prevLast"
  FROM "amzfact_fnsku_fbaInventory_history"
  WHERE "marketplaceId" = 'ATVPDKIKX0DER'
) h
WHERE "date" >= DATE '2026-09-01';
```

Filter on `date` outside the subquery, as above, so the first day in range still
sees the row before it.

For the declared columns and types of any Amazon table, read
`${CLAUDE_PLUGIN_ROOT}/docs/schema/amazon/index.tsv` and then that table's
`.yaml` beside it; `${CLAUDE_PLUGIN_ROOT}/docs/sql-reference.md` has the join and
date rules.

Unfulfillable stock by cause, with the rows that did not report it:

```sql
SELECT "fnsku", "asin", "totalUnfulfillableQuantity",
       "customerDamagedQuantity", "warehouseDamagedQuantity",
       "distributorDamagedQuantity", "carrierDamagedQuantity",
       "defectiveQuantity", "expiredQuantity",
       COUNT(*) FILTER (WHERE "totalUnfulfillableQuantity" IS NULL) OVER () AS "unreportedRows",
       GREATEST("observedAtPoll", "observedAtStream") AS "observedAt"
FROM "amzfact_fnsku_fbaInventory_latest"
WHERE "marketplaceId" = 'ATVPDKIKX0DER'
ORDER BY "totalUnfulfillableQuantity" DESC NULLS LAST
LIMIT 50;
```

## If the table is missing or empty

`amzfact_fnsku_fbaInventory_latest` is created on first write, so a workspace the
fact writer has not reached yet has no table, and `loadInventory` names it in
`meta.missingTables`. A missing or empty table means the fact table is not
populated in that workspace, not zero stock, and the raw per-seller-SKU table is
no substitute, since it overstates units (above).

## Follow-ups

`dbl-metrics-amazon-inventory-history` for stock on past days and stockouts,
including `loadAmazonFbaStockouts`.
`dbl-ask-inventory-pacing` for the ads decision. `dbl-metrics-tfl-inventory` for
The Fulfillment Lab stock and `dbl-metrics-shopify-inventory` for Shopify. Those
are three different fulfilment networks, and Shopify's locations may BE the TFL warehouse, so a sum of their
figures can count the same units twice, and each figure has its own source and
as-of time.
