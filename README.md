# ai-raccoon-integrations

Skills and harness integrations for [ai-raccoon](https://github.com/Arasz/ai-raccoon), a memory server for AI agents.
ai-raccoon works without this repository. This repository makes it easier to use.

## Before you install

- Install [ai-raccoon](https://github.com/Arasz/ai-raccoon) and register its MCP server in your agent. The plugin does not ship the server.
- Optional: [bun](https://bun.sh), for the two helper scripts.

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

## Without bun

| Works | Needs bun |
|---|---|
| `search`, `save`, `share` and their aliases | The helper script of `project-id` |
| `project-id` by hand, with `ai-raccoon project id` commands | The helper script of `agent-rules` |
| `agent-rules` by hand, with the block printed in the skill | |

## Harnesses

- Claude Code: `harness/claude/skills`.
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
