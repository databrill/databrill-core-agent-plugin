---
name: dbl-metrics-tfl-inventory
description: Fetch or analyze The Fulfillment Lab (TFL/GFS) warehouse inventory, on-hand, allocated, available, low-stock products, product names, and SKU mappings. Use when the user asks what stock TFL holds, current TFL inventory, warehouse inventory, TFL low stock, inventory as of a date, or stock for a TFL product or SKU. Do not use for Amazon FBA inventory pacing.
---

# The Fulfillment Lab inventory

Call the `core` MCP server's `loadTflInventory` tool only when it is
present in the connector's announced tools. It appears only for a
TFL-configured workspace. If it is absent, say that TFL MCP access is not
enabled in this workspace; do not imply zero inventory or try another workspace
without the user's direction.

The tool reads the latest daily TFL warehouse snapshot independently for each
connector. It is not Amazon FBA inventory and does not make advertising
recommendations.

## Parameters

- `products`: optional comma-separated exact product ids, product names, or
  SKUs. Names and SKUs match case-insensitively.
- `warehouses`: optional comma-separated exact warehouse ids or names.
- `asOf`: optional `YYYY-MM-DD`; selects each connector's latest snapshot on or
  before that date.
- `maxAvailable`: optional maximum sellable units for low-stock questions.
- `limit`: 1–1000 rows, default 250.

On user- and organization-scoped connectors, call `listWorkspaces` and pass the
selected `wsid`, even if only one is listed. A workspace-scoped connector
supplies it in the URL. TFL tools never infer a workspace from a country.

## Read the result

`data[]` is product × warehouse and includes `snapshotDate`, `productId`,
`productName`, `warehouseId`, `warehouseName`, `quantity`, `allocated`,
`available`, and `skus[]` with each bundle's `qtyMultiplier`.

Use `meta.snapshotDates` to report freshness per connector. Totals in `meta`
reflect only rows returned after filters and `limit`; do not describe them as the
whole account when `meta.isTruncated` is true. `meta.notice` then says how to
narrow the request.

If `meta.missingTables` is non-empty, the TFL pipeline is unavailable in that
workspace. Do not treat it as zero stock.

## SQL fallback

If `loadTflInventory` is absent but the TFL tables are present, query
`tfl_products_v1__WarehouseInventory` at its latest day per connector — the
shape in `${CLAUDE_PLUGIN_ROOT}/scripts/examples/tfl-inventory.sql`. Its date
column is `localdate`; `snapshotDate` is the tool's output name, not a column.
Take the latest day per `connectorId` separately, never one global `MAX`, or a
lagging connector drops out. `tfl_products_v1__Inventory` carries the same
current on-hand without the warehouse split and can hold products that have no
warehouse row, so the two row counts differ legitimately.

For the declared columns and types of any `tfl_*` table, read
`${CLAUDE_PLUGIN_ROOT}/docs/schema/tfl/index.tsv` and then that table's `.yaml`
beside it.

Amazon FBA stock is a different fulfilment network: see
`dbl-metrics-amazon-inventory`. Never add TFL and Amazon units into one figure
without labelling which network each part comes from.

Shopify is a third source, and it may be describing THIS warehouse rather than a
separate one: a workspace can have every Shopify location mapped to a TFL
warehouse, and the two sources still report different available quantities. See
`dbl-metrics-shopify-inventory`; do not treat either as a check on the other.

## Monthly movements

The MCP tool returns daily stock levels, not monthly movements. For beginning
inventory, shipped, received, returns, adjustments, or ending inventory over a
calendar month, route through `dbl-db` and inspect
`tfl_inventorySummary_v1__ProductWarehouse`. Its measures are window-relative
and include signed adjustments.
