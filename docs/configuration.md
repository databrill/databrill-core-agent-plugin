# Configuration and workspace scopes

The plugin has one setting: `mcp_url`. Leaving it empty is the normal setup: the
plugin then uses the user-scoped URL `https://mcp.databrill.com/mcp/user`, which
covers workspaces the signed-in Databrill user can access that have a usable
database connection. Every data call on that scope still names its workspace
explicitly. User- and organization-scoped connections have a limit of 12
workspaces by default; the configured limit may differ. If the scope exceeds
it, connection startup fails. Ask Databrill for an organization-scoped URL if
that organization fits the limit, otherwise a workspace-scoped URL.

Set the value only to narrow the scope deliberately, using a URL supplied by
Databrill. The shared package contains no client ids, workspace ids, database
passwords, or other client-specific configuration.

Whatever the URL, OAuth permissions remain authoritative: a narrower URL can
restrict what a session sees, but no URL grants access the signed-in user does
not already have.

## Hosted MCP URL choices

### Default: authorized workspaces with a usable database connection

Leave `mcp_url` empty, which is equivalent to setting:

```text
https://mcp.databrill.com/mcp/user
```

The connector covers workspaces the signed-in user can currently access that
have a usable database connection, including workspaces in different
organizations. It exposes `listWorkspaces`, and every data tool requires
`wsid`, even when the `listWorkspaces` result contains one entry.

The connection has a limit of 12 workspaces by default; the configured limit
may differ. If the scope exceeds it, connection startup fails rather than
returning a partial workspace list. Ask Databrill for an organization-scoped
URL if that organization's authorized workspaces with usable database
connections fit the limit, otherwise a workspace-scoped URL. The organization
scope has the same configured limit.

### One workspace

Use:

```text
https://mcp.databrill.com/mcp/workspace/{wsid}
```

All data tools operate in that workspace, so their calls do not need a `wsid`
parameter. `listWorkspaces` returns a list containing only that active workspace,
with its label, merchants, and countries. Choose this when
a user has access to several workspaces but a session should stay in one of
them.

### Several workspaces in one organization

Use:

```text
https://mcp.databrill.com/mcp/org/{orgId}
```

The connector covers the authorized workspaces with a usable database
connection in that organization and exposes `listWorkspaces`. Every data tool
requires `wsid`. Choose this when the intended workspaces are in one Databrill
organization and fit the configured limit, and unrelated user memberships
should remain outside the Claude session.

### Read-write: add `/rw` to any of the three

Any of the URLs above can carry a trailing mode segment:

```text
https://mcp.databrill.com/mcp/user/rw
https://mcp.databrill.com/mcp/workspace/{wsid}/rw
https://mcp.databrill.com/mcp/org/{orgId}/rw
```

The mode is a path segment, always last, and never a query parameter. A URL with
no trailing `ro` or `rw` segment — every form shown above this section — is
read-only. The segment is matched exactly and in lower case, so `RO`, `readonly`
and a trailing slash are rejected rather than corrected.

`/rw` is a selector, not a permission grant: it chooses among the capabilities
the signed-in user already has, and grants nothing new. `ro` is the other
direction, withholding the write tools from a user who could otherwise use them.
This is why the plugin's default stays read-only — a session gets write tools
only when the URL asks for them.

On a read-only session the write tools are not listed at all. So "the write tool
is missing" is a statement about the URL, not about permissions or about the
plugin version, and calling such a tool by hand on a read-only session is refused
anyway. Writing configuration is what these tools are for; the skills that use
them are `dbl-brand-config` and `dbl-search-intent`. The spend aims, and the
settings, notes and history of the Harvest & negate page of the PPC dashboard, are
written with `writeSql` directly or from that page, as the next section says.

## Harvest and negate settings, notes and history

The Harvest & negate page of the PPC dashboard proposes search terms to promote to
an exact target (a harvest) and negative exacts to add. Four tables of a workspace
steer it or record what was decided. The page writes them, and so can an agent on a
read-write session, with `writeSql`:

- `brand_config_amazon_spend_aim`: what the ad spend of the store, a campaign, an ad
  group or a target is meant to achieve;
- `brand_config_amazon_harvest_negate_rule`: the settings below;
- `brand_config_amazon_note`: notes about a campaign, an ad group, a search term, a
  product family or an ASIN;
- `brand_config_history`: the changes to the first two. Nothing is calculated from
  it; the page only shows it.

### The settings

A setting has an `effect`, and the effect decides what the other key columns hold:

- `DO_NOT_HARVEST`: one search term that is not proposed as a harvest.
    - `adProduct`: `SP` or `SB`
    - `level` and `entityId`: `STORE` and `*`, `FAMILY` and the family, or `ASIN` and
      the ASIN in upper case
    - `pattern`: the search term
- `DO_NOT_NEGATE`: one search term that no negative is proposed for in one campaign.
    - `adProduct`: `*`
    - `level` and `entityId`: `CAMPAIGN` and the campaign id
    - `pattern`: the search term

Both also cover the close variants of their term. A family covers the families within
it: `Mug` covers `Mug:Travel`.

The database checks none of these values. The page leaves out a row that it cannot use
and lists it with its problems, so look there after writing.

### One statement for a change and its history

Every change to a setting or a spend aim is one statement that writes the
`brand_config_history` row too, so that neither is stored without the other. Set
`source` to `AGENT`, and ask the user for the name to store as `authorName`. Say why in
the setting's own `comment`; the history's `comment` is for what belongs to this change
alone. One returned `id` means that the change and its history row are stored.

Set a setting, or change its comment:

```sql
WITH "old" AS (
  SELECT to_jsonb(r) AS "row" FROM "brand_config_amazon_harvest_negate_rule" r
  WHERE "merchantId" = '<merchantId>' AND "marketplaceId" = '<marketplaceId>'
    AND "effect" = 'DO_NOT_HARVEST' AND "adProduct" = 'SP'
    AND "level" = 'FAMILY' AND "entityId" = 'Mug' AND "pattern" = 'travel mug'
), "new" AS (
  INSERT INTO "brand_config_amazon_harvest_negate_rule"
    ("merchantId", "marketplaceId", "effect", "adProduct", "level", "entityId", "pattern", "comment")
  VALUES
    ('<merchantId>', '<marketplaceId>', 'DO_NOT_HARVEST', 'SP', 'FAMILY', 'Mug', 'travel mug', '<why>')
  ON CONFLICT ("merchantId", "marketplaceId", "effect", "adProduct", "level", "entityId", "pattern")
  DO UPDATE SET "comment" = EXCLUDED."comment", "updatedAt" = now()
  RETURNING *
)
INSERT INTO "brand_config_history"
  ("tableName", "changeType", "rowKey", "oldRow", "newRow", "source", "authorName", "comment")
SELECT 'brand_config_amazon_harvest_negate_rule', 'SET',
  jsonb_build_object('merchantId', n."merchantId", 'marketplaceId', n."marketplaceId",
    'effect', n."effect", 'adProduct', n."adProduct", 'level', n."level",
    'entityId', n."entityId", 'pattern', n."pattern"),
  (SELECT "row" FROM "old"), to_jsonb(n), 'AGENT', '<author>', NULL
FROM "new" n
RETURNING "id"
```

Remove a setting. No row back means that nothing had this key, and nothing was
written:

```sql
WITH "gone" AS (
  DELETE FROM "brand_config_amazon_harvest_negate_rule"
  WHERE "merchantId" = '<merchantId>' AND "marketplaceId" = '<marketplaceId>'
    AND "effect" = 'DO_NOT_HARVEST' AND "adProduct" = 'SP'
    AND "level" = 'FAMILY' AND "entityId" = 'Mug' AND "pattern" = 'travel mug'
  RETURNING *
)
INSERT INTO "brand_config_history"
  ("tableName", "changeType", "rowKey", "oldRow", "source", "authorName", "comment")
SELECT 'brand_config_amazon_harvest_negate_rule', 'REMOVED',
  jsonb_build_object('merchantId', g."merchantId", 'marketplaceId', g."marketplaceId",
    'effect', g."effect", 'adProduct', g."adProduct", 'level', g."level",
    'entityId', g."entityId", 'pattern', g."pattern"),
  to_jsonb(g), 'AGENT', '<author>', '<why>'
FROM "gone" g
RETURNING "id"
```

Set a spend aim, here a campaign's. `subjectType` `NONE` with an empty `subject` is
everything the campaign serves:

```sql
WITH "old" AS (
  SELECT to_jsonb(a) AS "row" FROM "brand_config_amazon_spend_aim" a
  WHERE "merchantId" = '<merchantId>' AND "marketplaceId" = '<marketplaceId>'
    AND "level" = 'CAMPAIGN' AND "entityId" = '<campaignId>'
    AND "subjectType" = 'NONE' AND "subject" = ''
), "new" AS (
  INSERT INTO "brand_config_amazon_spend_aim"
    ("merchantId", "marketplaceId", "level", "entityId", "subjectType", "subject", "aimType", "data", "comment")
  VALUES
    ('<merchantId>', '<marketplaceId>', 'CAMPAIGN', '<campaignId>', 'NONE', '', 'BREAKEVEN', NULL, '<why>')
  ON CONFLICT ("merchantId", "marketplaceId", "level", "entityId", "subjectType", "subject")
  DO UPDATE SET "aimType" = EXCLUDED."aimType", "data" = EXCLUDED."data",
    "comment" = EXCLUDED."comment", "updatedAt" = now()
  RETURNING *
)
INSERT INTO "brand_config_history"
  ("tableName", "changeType", "rowKey", "oldRow", "newRow", "source", "authorName", "comment")
SELECT 'brand_config_amazon_spend_aim', 'SET',
  jsonb_build_object('merchantId', n."merchantId", 'marketplaceId', n."marketplaceId",
    'level', n."level", 'entityId', n."entityId",
    'subjectType', n."subjectType", 'subject', n."subject"),
  (SELECT "row" FROM "old"), to_jsonb(n), 'AGENT', '<author>', NULL
FROM "new" n
RETURNING "id"
```

Remove a spend aim:

```sql
WITH "gone" AS (
  DELETE FROM "brand_config_amazon_spend_aim"
  WHERE "merchantId" = '<merchantId>' AND "marketplaceId" = '<marketplaceId>'
    AND "level" = 'CAMPAIGN' AND "entityId" = '<campaignId>'
    AND "subjectType" = 'NONE' AND "subject" = ''
  RETURNING *
)
INSERT INTO "brand_config_history"
  ("tableName", "changeType", "rowKey", "oldRow", "source", "authorName", "comment")
SELECT 'brand_config_amazon_spend_aim', 'REMOVED',
  jsonb_build_object('merchantId', g."merchantId", 'marketplaceId', g."marketplaceId",
    'level', g."level", 'entityId', g."entityId",
    'subjectType', g."subjectType", 'subject', g."subject"),
  to_jsonb(g), 'AGENT', '<author>', '<why>'
FROM "gone" g
RETURNING "id"
```

### Notes

A note is its own record, so it is a plain `INSERT` without a history row. `noteType` is
`NOTE`, which needs a `text`, or `HARVESTED` or `NEGATED` for a term that was promoted or
negated in Amazon. `noteDate` is the date the note is about. Set at least one of
`campaignId`, `adGroupId`, `searchTerm`, `family` and `asin`. An agent may also correct
or delete a note; the page cannot.

```sql
INSERT INTO "brand_config_amazon_note"
  ("merchantId", "marketplaceId", "noteType", "noteDate", "text", "searchTerm", "family", "source", "authorName")
VALUES
  ('<merchantId>', '<marketplaceId>', 'NOTE', '<YYYY-MM-DD>', '<text>', 'travel mug', 'Mug', 'AGENT', '<author>')
RETURNING "id"
```

## Multi-workspace query rules

`listWorkspaces` returns workspace ids, labels, merchants, and countries. For
each analysis:

1. list and identify the intended workspaces;
2. make one metric call per workspace and pass its `wsid`;
3. preserve each workspace label and marketplace in the result;
4. compare like periods and definitions;
5. do not add monetary values in different currencies without an explicit FX
   method;
6. say which workspaces failed or had no data.

The server never infers a workspace from the number of `listWorkspaces` entries,
merchant, country, or `stores`. `listWorkspaces` discovers ids; it does not
select a target for the next call. A workspace-scoped URL is the only form where
a data tool may omit the argument, because the URL already contains the wsid.

Example:

```text
Call listWorkspaces. For each workspace, load the last 4 complete weeks of ad
performance grouped by store. Return one section per workspace. Keep original
currencies separate and identify any workspace with missing or stale data.
```

## Authorization and privacy

The URL is routing information, not a permission grant, which is why the
user-scoped default is safe: the hosted server checks the OAuth user's current
Databrill memberships on every request. Only authorized workspaces can appear
in the session. Never share another client's scoped URL as a template and never
put credentials in a skill, prompt, repository, n8n expression, or screenshot.

## Direct database scripts

The optional Deno helpers use a separate database configuration. They do not use
the hosted MCP URL or OAuth token.

Configure one or more workspace-specific credentials:

```bash
export DATABRILL_CONFIG='/absolute/path/to/databrill.config.json'
export WORKSPACE_A_POSTGRES_URL='postgresql://...'
export WORKSPACE_B_POSTGRES_URL='postgresql://...'
```

Example `databrill.config.json`:

```json
{
	"version": 1,
	"workspaces": {
		"100000001": {
			"label": "Example A",
			"database": {
				"postgresUrl": "${WORKSPACE_A_POSTGRES_URL}",
				"schema": "w100000001"
			},
			"merchants": {}
		},
		"100000002": {
			"label": "Example B",
			"database": {
				"postgresUrl": "${WORKSPACE_B_POSTGRES_URL}",
				"schema": "w100000002"
			},
			"merchants": {}
		}
	}
}
```

Select one with required `--wsid 100000001`. Environment placeholders keep
secrets out of the JSON file. Every workspace requires a `merchants` object;
use `{}` when no merchant mapping is needed. Each merchant needs a non-empty
`countries` array of supported country codes. Optional `features` must be an
object of boolean flags. The helpers validate the whole registry before
resolving the requested workspace.

Each URL must authenticate as that workspace's
Databrill-provisioned role, whose role-level `search_path` already starts with
the configured schema. The helpers rely on that and never set the path
themselves, so with a URL pointed at the wrong workspace `query.ts` returns
that workspace's data rather than an error, and `catalog.ts`, which lists only
the configured schema, returns an empty catalog.
See [Installing Deno and running the helpers](deno.md).

## Local MCP development

Client installations should use the hosted connector. Databrill developers can
run the source MCP over stdio from the full-stack repository:

```bash
cd mcp-local
DATABRILL_CONFIG='./databrill.config.json' deno run --allow-env --allow-net --allow-read \
  bin/stdio.ts
```

That developer workflow is not needed for normal client use and is not a client
support prerequisite.

If you register this local server in Claude Code alongside the plugin, do not
name it `core`: the skills refer to the plugin's server as `core`, so a second
server with that name leaves the model to choose which one a call reaches.
