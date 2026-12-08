---
name: share
description: >-
  Promotes an racmem project entry to the shared tier that every project reads. Use when asked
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
- The fact is not saved yet: save it with `racmem:save`, then use the returned `hash`.

## Check that it belongs in the shared tier

The shared tier is read by every project and is not swept. Share a fact only when it holds outside
this project. Do not share secrets, personal data or details of a client or private repository.
When the user did not ask for this entry by name, show it and ask first.

## Promote

Call the racmem `share_memory` tool with `hash` and `projectId`.
Report the result as the tool gives it.

## Candidate queue

When asked to review shared candidates, tell the user that creating the queue is a write and ask
for confirmation. After confirmation, call `trigger_maintenance` with `action=memory_sharing`,
`projectIds` and `mode=propose`. Use `racmem share candidates list` to review the queue and
`racmem share candidates reject` to reject a candidate.

Promote a selected candidate with `share_memory`. Use `trigger_maintenance` with
`action=memory_sharing` and `mode=promote` only after the user approves the queued candidates.
Keep `autoPromote` false unless the user explicitly confirms cross-project sharing.
