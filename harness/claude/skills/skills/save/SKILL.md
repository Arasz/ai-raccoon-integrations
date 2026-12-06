---
name: save
description: >-
  Writes a durable fact into ai-raccoon project memory with its source. Use when asked to
  "remember this", "save this to memory", "store this finding", "note that for later", or after
  research that a later session would otherwise repeat.
argument-hint: "[fact]"
---

# Save to ai-raccoon memory

Fact: $ARGUMENTS

## Decide what to save

Save decisions, causes of failures, verified facts and non-obvious constraints.
Leave out progress notes, text that the repository already holds, secrets and personal data.

## Project id

Take the id from the project instructions, else the `projectId:` line this command prints:

```bash
bun "${CLAUDE_SKILL_DIR}/../project-id/scripts/project-id.ts"
```

Do not invent one. When the command finds none, use the `raccoon:project-id` skill.

## Check for a duplicate

Call `query` with the fact, `projectId`, and `sessionId` `${CLAUDE_SESSION_ID}`.
When an entry already says it, stop and report it. When an entry is now wrong, tell the user and
remove it with `delete_entry` (`hash`, `projectId`) only after they agree.

## Write

Call the ai-raccoon `add_memory` tool:

- `content`: one self-contained fact. A reader without this conversation must understand it.
  Include the reason and the date when they matter.
- `projectId`: from above.
- `sourceFile`: the path the fact came from, when there is one.
- `section`: optional short slug, such as `decision`.
- `context`: optional label that groups entries.
- `workspaceId`: only when a workspace is open for this work.

## Verify

Check `stored` in the reply. `stored: false` means the write was refused: report the `reason`,
and do not rephrase the text to get past it. Report the `hash` on success.

To make the fact visible to other projects, use `raccoon:share`.
