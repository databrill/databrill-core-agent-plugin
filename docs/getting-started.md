# Getting started with Databrill in Claude

You need:

- a Claude account that can use plugins and remote connectors;
- the Databrill plugin or marketplace repository;
- a Databrill login with access to the intended workspace or workspaces;
- optionally, a scoped MCP URL supplied by Databrill, if the connector should
  see less than that login can access.

No database password, local MCP checkout, Bun, or Deno installation is required
for the normal hosted-MCP setup.

## Claude Code

This section covers Claude Code in a terminal (the `claude` command), the
Claude Code extension for VS Code, and Claude Code in the Claude desktop app.
All three read the same user settings file, `~/.claude/settings.json`, so a
plugin installed for you in every project (the default) is available in all
three. The numbered steps use a terminal.

1. Start Claude Code in a terminal by running `claude`.
2. Run `/plugin marketplace add https://github.com/databrill/databrill-core-agent-plugin.git`.
3. Run `/plugin install databrill-core@databrill`.
4. When the plugin asks for an MCP URL, leave it empty to use workspaces your
   Databrill login can access that have a usable database connection, or enter
   the exact scoped URL supplied by Databrill.
5. Run `/mcp`, select the `core` server under the plugin, and choose Authenticate.
6. Finish the Databrill sign-in in the browser and return to Claude Code.
7. Start a new session so the installed skills and connector are loaded.

User- and organization-scoped connections have a limit of 12 workspaces by
default; the configured limit may differ. If the scope exceeds it, connection
startup fails. Ask Databrill for an organization-scoped URL if that
organization fits the limit, otherwise a workspace-scoped URL. This also
applies to the web and desktop setup below.

In the VS Code extension, type `/plugins` in the prompt box to open **Manage
plugins**, where you can add the marketplace by the URL in step 2 and install
`databrill-core`; type `/mcp` in the chat panel to reach the sign-in. The
desktop app installs plugins from its own plugin manager, without a terminal.
Both let you choose where to install the plugin — for you in every project (the
normal choice), for everyone working in one project, or only for you in one
project.

Verify which workspaces the connector can see:

```text
Use Databrill to list my available workspaces. Do not query metrics yet.
```

On user- and organization-scoped URLs, the list includes only authorized
workspaces with a usable database connection. On a workspace-scoped URL,
`listWorkspaces` returns just the active workspace.

Then verify data with:

```text
Using Databrill, list my workspaces, select the intended wsid explicitly, show
which Amazon stores it has, then summarize traffic and conversion for the last
four complete weeks. State the workspace and latest data date.
```

On a workspace-scoped URL, `listWorkspaces` identifies the one active workspace.
Data calls need no `wsid` argument: the URL fixes which workspace the answer covers.

## Claude on the web or desktop

These steps are for claude.ai and for conversations in the Claude desktop app.
Chat and Cowork are one experience there; if your account still shows them as
separate options, the steps are the same.

1. Open Customize → Plugins.
2. Select **Add marketplace** and enter
   `https://github.com/databrill/databrill-core-agent-plugin`.
3. Install `databrill-core`.
4. Leave the MCP URL empty, or enter the exact scoped URL supplied by Databrill.
5. Connect the `core` server and finish the Databrill OAuth sign-in.
6. Start a new conversation and use one of the verification prompts above.

If an organization administrator controls connectors, they must first add or
approve the remote connector. Each user still signs in individually.

## First useful questions

Try one question at a time and name the marketplace and period:

```text
Why did UK sales change in the last 7 days compared with the previous 28 days?
```

```text
Show weekly sessions, units, sales, and conversion for US over the last 8 weeks.
```

```text
Which products have less than 21 days of inventory runway, and how should we
adjust ad spend?
```

For more examples, see [Common questions](common-questions.md).

## Update or remove

In Claude Code in a terminal, run `/plugin` and use the Installed tab to update,
disable, or uninstall the plugin; in the VS Code extension, type `/plugins` to
enable or disable it; for Claude Code in the desktop app, use its plugin manager.

In Claude on the web or desktop, use Customize → Plugins. To update, choose
Add → Manage marketplaces and select **Check for updates**, or turn on **Sync
automatically**.

Disabling or removing the plugin removes the packaged skills and connector
declaration; it does not change your Databrill account permissions.

## Troubleshooting

### The connector asks for a URL

Leave the field empty unless Databrill supplied a scoped URL. The plugin then
uses `https://mcp.databrill.com/mcp/user`, which covers workspaces the signed-in
user can access that have a usable database connection. User- and
organization-scoped connections have a limit of 12 workspaces by default; the
configured limit may differ. If the scope exceeds it, connection startup
fails. Ask Databrill for an organization-scoped URL if that organization fits
the limit, otherwise a workspace-scoped URL. If you were given a URL, paste it
complete: do not use only `https://mcp.databrill.com`, and do not guess a
workspace id.

### Authentication succeeds but access is denied

The signed-in Databrill user does not have current membership in the requested
scope, or, on a user- or organization-scoped URL, none of the workspaces in it
has a usable database connection. Ask the workspace administrator or Databrill
to check membership and the workspaces' database connections.
Changing the URL cannot grant access.

### Claude says a tool is unavailable

Run `/mcp` in Claude Code, or check the connector under Customize in Claude on
the web or desktop. Reconnect if needed, then start a new session. Also check
[What data the MCP returns](data-coverage.md): some database data does not yet
have a dedicated MCP tool.

### A data call says wsid is required

Ask Claude to call `listWorkspaces`, select a workspace id, then make one data
call per workspace with that `wsid`. This also applies when a user-scoped or
organization-scoped connector's `listWorkspaces` result contains one workspace.
Do not total currencies across workspaces unless you also specify a
currency-conversion method.

## Official Claude references

- [Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude)
- [Claude Cowork and chat are one Claude](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)
- [Discover and install Claude Code plugins](https://code.claude.com/docs/en/discover-plugins)
- [Claude Code in VS Code](https://code.claude.com/docs/en/vs-code)
- [Claude Code in the desktop app](https://code.claude.com/docs/en/desktop)
- [Connect Claude Code to remote MCP servers](https://code.claude.com/docs/en/mcp)
- [Use custom remote connectors in Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
