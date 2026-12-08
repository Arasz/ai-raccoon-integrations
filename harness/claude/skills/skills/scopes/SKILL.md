---
name: scopes
description: >-
  Explains the racmem memory scopes and workspace sandboxes. Use when asked "which scope",
  "scope=shared or project", "start a workspace", "close the workspace", "discard the workspace",
  "promote to shared", or when a search misses notes that a workspace holds.
---

# racmem scopes and workspaces

Arguments: $ARGUMENTS

## Tiers

- `project:<id>`: committed memory of one project. A plain `add_memory` writes here.
- Workspace: an isolated sandbox of one project, for notes in progress. It holds scratch until it
  is closed.
- `shared`: the promotion tier. Durable facts that help every project. Ordinary project searches
  do not see it.

## Search scope

The `query` tool takes `scope`:

- `all` (default): `shared` plus `project:<id>`, and the workspace when `workspaceId` is passed.
- `project`: `project:<id>` only.
- `shared`: the `shared` tier only.

Workspace scratch is never part of `scope=all`. Only a search that names its `workspaceId` sees it.
Use `all` for normal work, `project` to ignore shared facts, `shared` to check what was promoted.

## Workspace

1. `initialize_workspace` (`projectId`, optional `agentId`, `name`): returns `workspaceId`.
2. Write with `add_memory` and that `workspaceId`. A workspace write never lands project-wide.
3. `get_workspace_status` (`projectId`, `workspaceId`): lists the entries in the workspace.
4. End it:
   - `close_workspace` with `keep`: an array of hashes to promote, or `["all"]`. Entries that are
     not kept are deleted. Pass `keep=[]` to discard the whole outbox.

An unknown `workspaceId` is refused with `unknown-workspace`. Close or discard every workspace
that you start. Use `racmem:save` for a plain project write.

## Promote to shared

- `share_memory` (`projectId`, `hash`): copies one entry into `shared`. The project entry stays.
  There is no un-share. `delete_memory` removes committed memory by hash or context.
- Promote only facts that hold for any project. Keep project facts in `project:<id>`.
- `trigger_maintenance` with `action=memory_sharing` and `mode=propose` fills the candidate queue.
  Use `racmem share candidates list` to review it and `racmem share candidates reject` to reject a
  candidate. Use `racmem:share` for the full flow.
