# Databrill Core Agent

This Claude plugin gives a Databrill client one supported way to explore their
data in Claude Code or in Claude on the web and desktop. It combines:

- the hosted `core` MCP connector and its OAuth sign-in;
- skills for advertising, traffic, search, rank, profitability, sales-drop,
  Amazon inventory pacing, and The Fulfillment Lab inventory questions;
- guidance for off-menu questions, dashboards, n8n, and single- or
  multi-workspace use;
- diagnosis methods, the product-family hierarchy, and a SQL reference for the
  column names, quoting rules, and data shapes that differ per relation;
- read-only Deno helpers for users who have a direct database credential;
- a generated reference for the declared tables and views, one index per
  channel group.

The per-marketplace `amazon_sales_rank__<code>` rank history tables are built
from a template and are absent from the generated index; the newest ranks,
`amazon_sales_rank_latest`, are in it. See the
[declared schema guidance](docs/schema/README.md) for its scope and workspace
inspection advice.

Start with [Getting started](docs/getting-started.md). The connector works
without any URL configuration; if Databrill provides a scoped MCP URL, use it
exactly and never guess it or substitute another client's workspace id.

## Install in Claude Code

Add the repository as a marketplace and install the plugin:

```text
/plugin marketplace add https://github.com/databrill/databrill-core-agent-plugin.git
/plugin install databrill-core@databrill
```

When prompted for the MCP URL, leave it empty unless Databrill supplied a scoped
one. Run `/mcp`, select the `core` server under the plugin, and complete the
browser sign-in.

For local plugin development:

```bash
claude --plugin-dir /path/to/databrill-core-agent-plugin
```

## Install in Claude on the web or desktop

Open Customize → Plugins. Add this GitHub repository as a marketplace. Install
`databrill-core`, leave the MCP URL empty unless Databrill supplied a scoped
one, then connect the `core` server and complete OAuth.

The plugin then works in any new conversation. The Deno helpers need a computer
with Deno and a direct database credential, so use them from Claude Code.

To get a new version, open Customize → Plugins → Add → Manage marketplaces and
select **Check for updates** for this marketplace, or turn on **Sync
automatically**.

## Choose a scope

Leaving the MCP URL setting empty is the normal choice. The plugin then uses
`https://mcp.databrill.com/mcp/user`, which covers workspaces the signed-in
user is allowed to access that have a usable database connection. Call
`listWorkspaces`, then pass the selected `wsid` to every data tool.

Set the URL explicitly to narrow that:

- `https://mcp.databrill.com/mcp/workspace/{wsid}` keeps a session in one
  workspace.
- `https://mcp.databrill.com/mcp/org/{orgId}` covers the authorized workspaces
  with a usable database connection in one organization.

User- and organization-scoped connections have a limit of 12 workspaces by
default; the configured limit may differ. If the scope exceeds it, connection
startup fails. Ask Databrill for an organization-scoped URL if that
organization fits the limit, otherwise a workspace-scoped URL.

The URL selects a scope; OAuth permissions remain authoritative. A
workspace-scoped URL supplies the wsid itself; user- and organization-scoped
data calls require it as a tool argument. See
[Configuration and workspace scopes](docs/configuration.md).

## Guides

- [Getting started](docs/getting-started.md)
- [Configuration and workspace scopes](docs/configuration.md)
- [What data the MCP returns](docs/data-coverage.md)
- [Common questions](docs/common-questions.md)
- [Diagnosis methods](docs/diagnosis-methods.md)
- [Product families and the catalogue hierarchy](docs/product-hierarchy.md)
- [Search-term intent rules](docs/search-intent-rules.md)
- [SQL quick reference](docs/sql-reference.md)
- [Search Query Performance data shape](docs/sqp-data-shape.md)
- [Building dashboards](docs/dashboards.md)
- [Using the database from n8n](docs/n8n.md)
- [Installing Deno and running the helpers](docs/deno.md)
- [Declared tenant schema](docs/schema/README.md) — one index per channel group
  (Amazon, Walmart, Shopify, The Fulfillment Lab, common), one YAML file per
  table or view

When reporting results, use plain language, include the period and marketplace,
state each important metric with its value, and attach an ASIN or SKU to every
named product.
