---
name: agent-rules
description: >-
  Adds, updates or removes the ai-raccoon rules block in agent instruction files. Use when asked to
  "add ai-raccoon rules", "make Claude search memory first", "set up memory instructions",
  "update the memory rules" or "remove the ai-raccoon block".
---

# ai-raccoon agent rules

Arguments: $ARGUMENTS

## Target

| Repository has `.ai-badger/CLAUDE.md` | Yes | No |
|---|---|---|
| File | `.ai-badger/CLAUDE.md` | user-level `CLAUDE.md` (`~/.claude/CLAUDE.md`) |
| Project id | required | none: the file applies to every project |
| Kept on re-scaffold | wrapped in `ai-badger:keep` markers | not needed |

The root `CLAUDE.md` of an ai-badger project is a generated copy. Do not edit it.

## Run

For an ai-badger project, first get the id with `raccoon:project-id`.

```
bun "${CLAUDE_SKILL_DIR}/scripts/agent-rules.ts" --project-id <id>
```

Without `.ai-badger/CLAUDE.md`, leave out `--project-id`. Add `--remove` to take the block out.
Add `--dir <path>` for another repository.

The command prints a diff and writes nothing. Show the diff, and add `--write` only after the user
agrees.

Two replies need no write:

- "already in this file": rules from another source are there, such as the `## MCP Tools:
  ai-raccoon` section that ai-badger writes. Report it. Do not add a second set.
- A refusal about markers: report the line. The user repairs the file.

## Without bun

Check that the file has no `ai-raccoon` section already. Then add this block at the end, and show
the change first. In `.ai-badger/CLAUDE.md`, put `<!-- ai-badger:keep-start -->` on the line before
it and `<!-- ai-badger:keep-end -->` on the line after it, and replace the sentence that begins with
"Pass the project id" with "Pass `projectId` `<id>` on every call."

```markdown
<!-- ai-raccoon:start -->
## ai-raccoon memory

Search memory first, before web search, code search or a question to the user. Pass the project id of the current repository; the `raccoon:project-id` skill finds it.

- Search: `query` with `scope` `all` and your session id as `sessionId`, in 2 or 3 phrasings.
- A hit that decides the question is evidence: cite its source path.
- A partial hit gets one targeted external search. No hit: search outside, then save the finding.
- Save durable facts with `add_memory`, and set `sourceFile` to where the fact came from.
- Promote a fact that other projects need with `share_memory`.
- Keep the documentation searchable: check `get_watch_status`, then `add_watch` if no watch exists.
<!-- ai-raccoon:end -->
```
