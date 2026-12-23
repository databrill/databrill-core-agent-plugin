---
name: dbl-ask-inventory-pacing
description: Recommend how advertising should respond to inventory — pause, throttle, hold, or ramp spend based on each product's runway. Use when the user asks "should we pause ads before the stockout", "we're low on stock, what about ads", "should we cut spend to stretch inventory", "we restocked — ramp back up?", "how do we sell down overstock", "long-term storage fee risk", or wants an inventory-driven ad pacing decision.
metadata:
    type: question
    audience: client
    tool: loadInventory
---

# How should ads respond to inventory?

Read the facts with the **`core`** MCP server's **`loadInventory`** tool, then
decide with the rules below. The tool returns stock, sales velocity, runway
(days of stock at current velocity) and ad spend, and gives no advice.

## Call

On user- and organization-scoped connectors, call `listWorkspaces` and pass the
selected `wsid`. A workspace-scoped connector supplies it in the URL. Never
infer a target from `stores` or a `listWorkspaces` result with one entry; do not
fan this analysis out silently.

`loadInventory` parameters:

- `stores` (required) — country / region / marketplaceId / `*` /
  `{merchantId}-{scope}`.
- `products` — child or parent ASINs, family names, FNSKUs or seller SKUs,
  comma-separated and matched exactly.
- `velocityDays` (default 7, 1 to 28) — days of sales behind units per day; ad
  spend covers the same days.
- `limit` (default 250, at most 1000) — rows in each of `data`, `asins` and
  `families`.

Example: "we're low on the Garlic Presses in the US — what about ads?" →
`loadInventory({ stores: "US", products: "Garlic_Press" })`.

## Read the output

- `asins[]` — one row per ASIN and store: `available`, `inbound`, `unitsSold`,
  `velocityPerDay`, `runwayDays`, `runwayWithInboundDays`, `noRecentSales`,
  `adSpend`, `family`.
- `families[]` — the same figures over each family, with `asinsOutOfStock`,
  `asinsOutOfStockWithSales`, `asinsWithUnknownStock`, `shortestRunwayDays` and
  `shortestRunwayAsin`.
- `data[]` — the stock behind them, per FNSKU.
- `meta.stores[]` — `dateFirst` to `dateLast`, the days units and spend cover;
  `dateLastCompleted`, yesterday there; `adDateLast`, the latest day with ad
  data.

Three things to check before deciding:

- null is unknown, never zero. With `available`, `velocityPerDay` or `adSpend`
  null, say which input is missing and recommend nothing that rests on it. A
  family's figure is null when one of its ASINs' is; the other ASINs' rows can
  still be judged.
- `adSpend` is a total. For spend per day, divide by the days from `dateFirst`
  to the earlier of `dateLast` and `adDateLast`.
- When `dateLast` is before `dateLastCompleted`, sales data is behind: name the
  day the figures end on.

Never add `available` across marketplaces: where one FBA pool serves several, as
Pan-European FBA does, each reports the whole pool. Each one's runway then sets
the shared stock against its own sales alone and reads longer than the stock
supports.

## Decide per ASIN first, then per family

Stockouts happen per ASIN, and a family total hides them. Judge each ASIN of the
family from its `asins[]` row before you say anything about the family. If
`meta.rows.asins.isTruncated` is true, call again with `products` set to that
family so that no ASIN is missing.

The bands are a starting point, not a rule of Amazon's: 7 days or less is
critical, 21 or less is low, 90 or more is overstock. Use the seller's own lead
time when they give one, and say which bands you used. Ignore ad spend too small
to matter.

- Pause — runway is critical, the ASIN has ad spend, and
  `runwayWithInboundDays` does not get past the low band: ads are paying to
  bring the stockout forward.
- Throttle — runway is critical but inbound stock carries it past the low band,
  or runway is low without that relief, and there is spend to trim.
- Ramp — overstock: spend or deals can sell it down before storage fees rise.
- Hold — anything else, including a product that sells too slowly for its
  runway to mean much.

Then, for each ASIN with `available` 0:

- With ad spend, stop advertising it, whatever its family looks like.
- With `noRecentSales` true it may have been out of stock for the whole window,
  or be discontinued. `loadAmazonFbaStockouts` says when it ran out.

Recommend a ramp for a family only after its out-of-stock and critical ASINs are
excluded from the campaigns, and name them. A healthy family runway is no reason
to push spend onto a product that has none to sell.

Inbound units include shipments not yet sent (`inboundWorkingQuantity` in
`data[]`). When a decision rests on inbound, check how much of it is only that.

## "By how much?"

There is no reliable figure. Units and spend before and after a change differ
for many reasons besides the change, so do not compute a target spend from them.
Give the direction, the current spend per day and the days of stock left,
propose a step the seller is comfortable with, and read `loadInventory` again
after a few days of data.

## Follow-ups

Pair with `dbl-metrics-amazon-inventory` (unit counts and how to read them),
`dbl-metrics-amazon-inventory-history` (when a product ran out),
`dbl-metrics-traffic` (sessions and conversion) and `dbl-metrics-ads` (where the
spend is).
