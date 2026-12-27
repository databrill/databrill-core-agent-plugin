# Install Deno and run the database helpers

Deno is optional. The hosted MCP works without it. Install Deno only when you
have been given a direct read-only database credential and need to run an
off-menu query, export a CSV file, or inspect the schema of the selected database.

## Install

macOS or Linux:

```bash
curl -fsSL https://deno.land/install.sh | sh
```

macOS with Homebrew:

```bash
brew install deno
```

Windows PowerShell:

```powershell
irm https://deno.land/install.ps1 | iex
```

Restart the terminal if the installer changes `PATH`, then verify:

```bash
deno --version
```

Update an existing installation with:

```bash
deno upgrade
```

See the
[official Deno installation guide](https://docs.deno.com/runtime/getting_started/installation/)
for package-manager alternatives and troubleshooting.

## Configure a connection

Follow [Configuration and workspace scopes](configuration.md). Prefer a
Databrill-provisioned read-only `w{wsid}_ro` database user. Avoid shell history for a
long-lived password; use your operating system's secret manager or an ignored
environment file where possible.

## Discover the schema of the selected database

From the plugin directory:

```bash
deno run --allow-env --allow-read --allow-net scripts/catalog.ts \
  --wsid 100000001
```

This reports the tables, views, columns, types, and nullability actually present
in the selected database. Compare it with the
[declared schema](schema/README.md).

## Run a read-only query

Put SQL in a file, for example `query.sql`:

```sql
SELECT
	"marketplace_id",
	COUNT(*) AS "listingCount"
FROM "amazon_listing_open"
GROUP BY "marketplace_id"
ORDER BY "marketplace_id";
```

Run it as JSON:

```bash
deno run --allow-env --allow-read --allow-net scripts/query.ts \
  --wsid 100000001 query.sql
```

Or export CSV:

```bash
deno run --allow-env --allow-read --allow-net --allow-write=. scripts/query.ts \
  --wsid 100000001 --format csv --output listing-counts.csv query.sql
```

For a country filter, save this as `query-country.sql`:

```sql
SELECT
	"marketplace_id",
	COUNT(*) AS "listingCount"
FROM "amazon_listing_open"
WHERE "country_code" = $1
GROUP BY "marketplace_id"
ORDER BY "marketplace_id";
```

Pass parameters as a JSON array: `$1` uses the first entry,
`$2` the second when used, and so on.

```bash
deno run --allow-env --allow-read --allow-net scripts/query.ts --wsid 100000001 --params '["US"]' query-country.sql
```

The helper accepts one statement beginning with `SELECT`, `WITH`, `EXPLAIN`,
`SHOW`, `TABLE`, or `VALUES`; PostgreSQL refuses a file that holds a second one.
The statement runs in a read-only transaction that is always rolled back. Always
double-quote Databrill relation and column identifiers; many names contain
uppercase letters.

## Permissions

The command grants only:

- `--allow-env` for connection variables;
- `--allow-read` for configuration and SQL files;
- `--allow-net` for PostgreSQL.

Add `--allow-write=.` only when using `--output`. Do not use `-A` for these
helpers.
