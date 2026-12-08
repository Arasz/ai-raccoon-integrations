# racmem-integrations

Skills and harness integrations for [racmem](https://github.com/Arasz/racmem), a memory server for AI agents.
racmem works without this repository. This repository makes it easier to use.

## Before you install

- Install [racmem](https://github.com/Arasz/racmem) and register its MCP server in your agent. The plugin does not ship the server.
- Optional: [bun](https://bun.sh), for the two helper scripts.
- Command name: `racmem` (racmem 5.0.0 or later). In your agent's config the MCP server key `ai-raccoon` stays, so tool names are `mcp__ai-raccoon__*`.

## Install in Claude Code

```
/plugin marketplace add Arasz/racmem-integrations
/plugin install racmem@racmem-integrations
```

Restart Claude Code, or run `/reload-plugins`.

## Skills

| Skill | What it does |
|---|---|
| `/racmem:search` | Search memory before you search anywhere else. |
| `/racmem:find`, `/racmem:retrieve` | Aliases of `search`. Typed only. |
| `/racmem:save` | Write a fact to project memory. |
| `/racmem:remember` | Alias of `save`. Typed only. |
| `/racmem:share` | Promote a project entry to the shared tier. |
| `/racmem:project-id` | Find, check, register or alias the project id of a repository. |
| `/racmem:agent-rules` | Add or remove the racmem rules in your agent instructions file. |
| `/racmem:record-decision` | Record a decision before you implement it; find precedents; amend, supersede, export. |
| `/racmem:scopes` | Which scope to use: project, shared, all, workspaces. |
| `/racmem:projects` | Look up, register and repair project ids at the CLI. |
| `/racmem:configuration` | Engines, data root, watches, settings. |
| `/racmem:diagnostics` | Read-only checks when memory looks wrong or a tool is missing. |
| `/racmem:maintenance` | Repair, re-embed, clean up. Every write asks first. |
| `/racmem:tuning` | Grade results and tune retrieval. Measured claims apart from guesses. |
| `/racmem:security` | Encryption sources, the loopback token, access tiers, secrets. |

## Optional plugins

| Plugin | What it adds | Needs |
|---|---|---|
| `racmem-stats` | Status line and `/racmem-stats`: counts of search, save and decision calls. | Mods enabled. |
| `racmem-rag` | Memory context added to each substantial prompt (command hook). Setup script turns off ai-badger's memory hook. | bun, the `racmem` binary. |

```
/plugin install racmem-stats@racmem-integrations
/plugin install racmem-rag@racmem-integrations
```

Hooks and mods only add to what the skills do. If they are blocked, the skills still work.

## Without bun

| Works | Needs bun |
|---|---|
| `search`, `save`, `share` and their aliases | The helper script of `project-id` |
| `project-id` by hand, with `racmem project id` commands | The helper script of `agent-rules` |
| `agent-rules` by hand, with the block printed in the skill | |

## Harnesses

- Claude Code: `harness/claude/skills`, `harness/claude/stats`, `harness/claude/rag`.
- pi: `harness/pi`, the `mem-based-rag` and `query-pipeline` extensions on the shared core in `common/src/rag`.
- Codex: not built yet, see `harness/codex/README.md`.

## Development

```
bun install
bun test
bun run typecheck
bun run sync        # copy common/src into the plugin
claude plugin validate .
claude plugin validate harness/claude/skills
bun run verify:install
```

Design: [docs/design](docs/design).
