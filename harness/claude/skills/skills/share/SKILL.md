---
name: share
description: >-
  Promotes an ai-raccoon project entry to the shared tier that every project reads. Use when asked
  to "share this memory", "make this available to all projects", "promote this to shared", or
  "this applies to my other repos too".
argument-hint: "[hash or topic]"
---

# Share a memory across projects

Entry: $ARGUMENTS

## Find the hash

`share_memory` promotes an existing entry by its content hash.

- A hash is given: read it first with `get_entry` (`hash`, `entryType` `memory`, `projectId`).
- A topic is given: search with `query` (`projectId`, `scope` `project`,
  `sessionId` `${CLAUDE_SESSION_ID}`) and show the matching entry to the user.
- The fact is not saved yet: save it with `raccoon:save`, then use the returned `hash`.

## Check that it belongs in the shared tier

The shared tier is read by every project and is not swept. Share a fact only when it holds outside
this project. Do not share secrets, personal data or details of a client or private repository.
When the user did not ask for this entry by name, show it and ask first.

## Promote

Call the ai-raccoon `share_memory` tool with `hash` and `projectId`.
Report the result as the tool gives it.
