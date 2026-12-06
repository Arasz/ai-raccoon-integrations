---
name: record-decision
description: >-
  Records and manages project decisions in the ai-raccoon decision graph. Use when asked to
  "record a decision", "write an ADR", "log why we chose this", "supersede that decision",
  "find a precedent", "export the decisions", or before an implementation that changes how
  something works.
argument-hint: "[decision]"
---

# Record a decision

Decision: $ARGUMENTS

Record the decision BEFORE you implement it. Decision tools always need `projectId`; they never
take it from the working directory. Take it from the project instructions, else the `projectId:` line this command prints:

```bash
bun "${CLAUDE_SKILL_DIR}/../project-id/scripts/project-id.ts"
```

Exit 19: several projects have this name, so ask the user which one. Exit 18: not registered, so tell
the user and follow the `raccoon:project-id` skill; register or alias only when they ask. Exit 1:
report the message. Without `bun`, the `raccoon:project-id` skill lists the `racmem` commands.

## Record

1. Search first: `find_decision_precedents` (`projectId`, `scenario`) or `query_decisions`
   (`projectId`, `query`). Say which precedent applies and which does not.
2. Register the task once, at work start: `register_decision_task` (`projectId`, `taskId`,
   `sessionId` `${CLAUDE_SESSION_ID}`, `requestId`, `title`, optional `sourceRef`).
   Task data does not change later.
3. Call `record_decision`: `projectId`, `taskId`, `sessionId`, `requestId`, `title`, `category`,
   `scenario`, `outcome`, `reasoning`. Optional: `status` (default `proposed`), `confidence`,
   `maker`, `alternatives`, `consequences`, `sources`, `validFrom`, `validUntil`.
   Use a new `requestId` for each new write. Send the same `sessionId` and `requestId` again to
   retry one write safely.

## Change a decision

Each change needs `expectedVersion` from `get_decision`. A stale version is refused: read again.

- `amend_decision`: new content, with `changeReason`. Identity and status stay.
- `transition_decision`: `targetStatus` is `accepted`, `rejected` or `deprecated`.
- `supersede_decision`: `replacementId`, `replacedId`, both expected versions, `reason`.
  The supersession edge is permanent.
- `link_decisions`: `sourceId`, `targetId`, `kind` (`depends_on`, `supports`, `contradicts`),
  `reason`, `expectedProjectRevision`. `unlink_decisions` removes an edge but keeps it in history.

## Read

- `get_decision`: one decision. `includeHistory` adds every version.
- `get_decision_graph`: the edges around one decision.
- `preview_decisions`: a short text summary of the latest task, or of a `selector`.
- `export_decisions`: the full snapshot as JSON. Over 1 MiB it is refused with
  `decision-export-too-large`: use the CLI.

## CLI twin

Use the CLI when the MCP reply is rejected by the client. The project instructions say that
decision tools before 2.6.1 commit the write, but Claude Code rejects the reply. Do not retry the
tool: check with the CLI and continue.

```
racmem decisions task register --project-id <id> --task-id <task> --title <text>
racmem decisions record --project-id <id> --task-id <task> --input decision.json
racmem decisions get <decision> --project-id <id> [--history]
racmem decisions query --project-id <id> [--query <text>] [--category <name>]
racmem decisions export --project-id <id> [--all] --output decisions.json
racmem decisions preview --project-id <id> [--all]
```

- `decision.json` holds `title`, `category`, `scenario`, `outcome`, `reasoning` and the optional
  fields. It must not hold `taskId`, `sessionId` or `requestId`.
- Without `--session-id` and `--request-id` the CLI makes them and prints them to stderr. Pass them
  back to retry.
- Amend, transition, supersede and link have no CLI verb: use the tools.
