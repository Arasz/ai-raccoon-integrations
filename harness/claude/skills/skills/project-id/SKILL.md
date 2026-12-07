---
name: project-id
description: >-
  Finds, checks, registers and aliases the racmem project id of a repository. Use when asked
  "what is the project id", "register this project", "project-not-registered", "create an alias",
  "memory is split across two ids", or when a memory call needs a project id and none is known.
argument-hint: "[--data-root <path>] [--port <n>]"
---

# racmem project id

Arguments: $ARGUMENTS

Every memory call is scoped to a project id. `.ai-badger/project-id` can hold a uuid that
racmem resolves through an alias to another name. Use the id that racmem prints back.

## Bank outside the default directory

The default bank is `~/.ai-raccoon`. For a bank elsewhere, add `--data-root <path>` to **every**
script call: find, `--register` and `alias`. Take the options from the arguments above. With no
arguments, run `claude mcp get racmem` (or with the older server key `ai-raccoon`) and read
`--data-root` and `--port` in `Args`. If neither names the bank and the user says it is elsewhere, ask for the path.

```
bun "${CLAUDE_SKILL_DIR}/scripts/project-id.ts" --data-root <path> [--port <n>]
```

| Result | Cause | Next |
|---|---|---|
| `racmem exit 50` | The server on the port (default 7721) serves another bank. | Add `--port <n>`: the port of this bank's server, or a free port. On a free port racmem starts a server, and it keeps running. |
| `racmem exit 31` | No bank at that path. | Check the path. Do not create a bank unless the user asks. |
| Exit 18, but the project should exist | The call can be reading the wrong bank. | Check `--data-root` before any `--register`. |

## Find

```
bun "${CLAUDE_SKILL_DIR}/scripts/project-id.ts"
```

Run it from inside the repository, or pass `--dir <path>`. It checks `.ai-badger/project-id`, then
looks up the repository name. The name comes from the main checkout, never from a worktree folder.

| Exit | Meaning | Next |
|---|---|---|
| 0 | `projectId:` line | Use it. |
| 18 | Not registered | Tell the user. Register or alias only when they ask. |
| 19 | Several projects have this name | Ask which one. |
| 1 | Error | Report the message. |

## Register

Only when the user asks. First consider an alias: if memory already exists under another id, a new
id splits it.

```
bun "${CLAUDE_SKILL_DIR}/scripts/project-id.ts" --register
```

## Create an alias

An alias folds one id into another: `<alias>` stops being a separate project and its entries move
to `<winner>`. The winner must be a known id.

```
bun "${CLAUDE_SKILL_DIR}/scripts/project-id.ts" alias <alias> <winner>
```

This prints the `project-id-map.json` entry and the diagnosis, and changes nothing. Add `--write`
to save the map in the data root.

Add `--apply` only after the user has read the diagnosis and agreed. Applying moves entries, runs
every entry of the map across the whole bank, and is not undone by editing the map. Stop programs
that still write under the old id first. The script refuses a map with `Dropped` ids, because
applying deletes their entries.

racmem records an alias only when a repair has something to fold, delete or retire. For an id
that owns nothing, the script reports `alias NOT active`. Then write the winner into
`.ai-badger/project-id`.

## Without bun

`--data-root` and `--port` go before the verb: `racmem --data-root <path> project id check <id>`.

```
racmem project id check <project-id>      # exit 18 unless known; prints the winner of an alias
racmem project id get --name <name>       # exit 18 none, 19 several
racmem project id register <project-id> --name <name>
racmem repair project-ids --diagnose --map <map.json>
racmem repair project-ids --apply --map <map.json>
```

The map has three arrays, and the keys are case-sensitive:

```json
{
  "Aliases": [{ "Alias": "old-id", "Canonical": "winner-id" }],
  "Canonicals": ["winner-id"],
  "Dropped": []
}
```

The `get_project_id` tool also looks up a name, and never registers.
