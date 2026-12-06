# ai-raccoon-integrations

Skills and harness integrations for [ai-raccoon](https://github.com/Arasz/ai-raccoon), a memory server for AI agents.
ai-raccoon works without this repository. This repository makes it easier to use.

## Before you install

- Install [ai-raccoon](https://github.com/Arasz/ai-raccoon) and register its MCP server in your agent. The plugin does not ship the server.
- Optional: [bun](https://bun.sh), for the two helper scripts.
- Command name: from ai-raccoon 4.0.0 the command is `racmem` (ADR-0159). The skills use `racmem`. The old `ai-raccoon` command keeps working in the final 4.0.0 legacy package, and the hooks and scripts find either. The MCP server name and tool names do not change.
- Command name: from ai-raccoon 4.0.0 the command is `racmem` (ADR-0159). The skills use `racmem`. The old `ai-raccoon` command keeps working in the final 4.0.0 legacy package, and the hooks and scripts find either. The MCP server name and tool names do not change.

## Install in Claude Code

```
/plugin marketplace add Arasz/ai-raccoon-integrations
/plugin install raccoon@ai-raccoon-integrations
```

Restart Claude Code, or run `/reload-plugins`.

## Skills

| Skill | What it does |
|---|---|
| `/raccoon:search` | Search memory before you search anywhere else. |
| `/raccoon:find`, `/raccoon:retrieve` | Aliases of `search`. Typed only. |
| `/raccoon:save` | Write a fact to project memory. |
| `/raccoon:remember` | Alias of `save`. Typed only. |
| `/raccoon:share` | Promote a project entry to the shared tier. |
| `/raccoon:project-id` | Find, check, register or alias the project id of a repository. |
| `/raccoon:agent-rules` | Add or remove the ai-raccoon rules in your agent instructions file. |
| `/raccoon:record-decision` | Record a decision before you implement it; find precedents; amend, supersede, export. |
| `/raccoon:scopes` | Which scope to use: project, shared, all, workspaces. |
| `/raccoon:projects` | Look up, register and repair project ids at the CLI. |
| `/raccoon:configuration` | Engines, data root, watches, settings. |
| `/raccoon:diagnostics` | Read-only checks when memory looks wrong or a tool is missing. |
| `/raccoon:maintenance` | Repair, re-embed, clean up. Every write asks first. |
| `/raccoon:tuning` | Grade results and tune retrieval. Measured claims apart from guesses. |
| `/raccoon:security` | Encryption sources, the loopback token, access tiers, secrets. |

## Optional plugins

| Plugin | What it adds | Needs |
|---|---|---|
| `raccoon-stats` | Status line and `/raccoon-stats`: counts of search, save and decision calls. | Mods enabled. |
| `raccoon-rag` | Memory context added to each substantial prompt (command hook). Setup script turns off ai-badger's memory hook. | bun, the `ai-raccoon` binary. |

```
/plugin install raccoon-stats@ai-raccoon-integrations
/plugin install raccoon-rag@ai-raccoon-integrations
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
