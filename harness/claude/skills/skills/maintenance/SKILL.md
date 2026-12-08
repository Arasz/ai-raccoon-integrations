---
name: maintenance
description: >-
  Repairs and maintains an racmem bank with confirmation first. Use when asked to "repair the
  bank", "reingest", "embed pending entries", "clean up memory", "set a ttl", "prune logs",
  "sync to cloud", or after `racmem:diagnostics` found pending embeddings or drifted chunks.
argument-hint: "[task]"
---

# Maintain an racmem bank

Task: $ARGUMENTS

Run `racmem:diagnostics` first. Every step marked WRITE or DESTRUCTIVE changes data.
Confirm with the user before it, and name the project and the bank.
Never run one on the live bank unless the user asked for it.

## Read-only

- `racmem repair chunk-index` and `racmem repair reingest` report only, without `--apply`.
- `trigger_maintenance` with `action=memory_cleanup` and `dryRun=true` lists candidates.
- `get_statistics` with `section=store` shows the pending (not embedded) count.
- `get_index` lists indexed files as a tree.

## Repair

- WRITE: `racmem repair chunk-index --apply`. Use it when chunk positions drifted from
  document order. The server fixes them.
- WRITE: `racmem repair reingest --apply`. Use it when a chunker change made stored chunks
  unreproducible. The server re-ingests on its next maintenance poll.

## Ingest

- WRITE: `ingest` (`projectId`, `path`, optional `context`). It indexes one file or a directory,
  and skips unchanged files. The path must be inside the configured ingest scope. Use `add_watch`
  when a directory must stay current.

## Embeddings

The background job embeds pending entries. Set the model first (see `racmem:diagnostics`), then
check the pending count with `get_statistics` and `section=store`.

## Cleanup

- DESTRUCTIVE: `trigger_maintenance` with `action=memory_cleanup` and `dryRun=false`. It deletes
  entries whose rating is below the threshold and older than their TTL. Show the dry run first.
  Shared entries are not swept.
- WRITE: `update_memory` (`hash`, `projectId`, optional `ttlDays` 1-36500, or null to clear).
  Needs `full` access. A TTL alone does not expire an entry; the rating must also be low.
- DESTRUCTIVE: `delete_memory` takes exactly one of `hash` or `context`. A context deletes every
  entry under that label. Confirm the scope before deletion.
- DESTRUCTIVE: `racmem logs prune` deletes log rows past the retention window.

## Sync

- WRITE (sends data out): `trigger_maintenance` with `action=cloud_sync` and `projectId`. Sync
  targets come from `racmem settings sync add ...`. Confirm the target before the first run.

After a step, run `get_statistics` with `section=store` again and report what changed.
