---
name: projects
description: >-
  Looks up and registers ai-raccoon projects with the MCP tools and the `ai-raccoon project`
  CLI. Use when asked "which project id", "look up the project by name", "register a project",
  "project-not-registered", "unknown project id", or "which ids exist for this repository".
argument-hint: "[repository name or id]"
---

# ai-raccoon projects

Arguments: $ARGUMENTS

A project id scopes every memory call. A call with an id that is not registered is refused with
`project-not-registered`. For the per-repository id file and its script, use `raccoon:project-id`.

## MCP tools

- `get_project_id` (`name`): returns the id registered under that exact name. Call it first.
- `save_project_id_token` (optional `name`): makes and registers a new id, and returns
  `projectId` and `instructions`. Call it only when `get_project_id` finds no id.

Neither tool takes a `projectId`.

## CLI

```
ai-raccoon project id get --name <name>
ai-raccoon project id check <project-id>
ai-raccoon project id register <project-id> [--name <name>]
```

- `get`: prints the one id for an exact, case-sensitive name. Exit 18: no id. Exit 19: several ids,
  listed on stderr.
- `check`: prints `known <id>` and exits 0. For an unknown or retired id it exits 18.
  An alias prints the id that it resolves to.
- `register`: prints `registered <id>`, or `already registered <id>` for a known id or an alias.
  `--name` fills an unset name and never overwrites one.
- Each verb prints one stdout line, reads no stdin and asks no question: safe in scripts.
- The server must be reachable. A server older than the `/projects` route exits 57.

## Split ids

Memory spread over two ids is a data problem, not a lookup problem:

- `ai-raccoon repair project-ids` shows the fragment ids. Add `--apply` to fold them into one.
- `--map <path>` names an alias map. Without it, `<data-root>/project-id-map.json` is loaded when
  it exists.

Run the report first and show it to the user before `--apply`.
