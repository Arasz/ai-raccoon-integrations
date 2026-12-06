---
name: maintenance
description: >-
  Repairs and maintains an ai-raccoon bank with confirmation first. Use when asked to "repair the
  bank", "reingest", "embed pending entries", "clean up memory", "set a ttl", "prune logs",
  "sync to cloud", or after `raccoon:diagnostics` found pending embeddings or drifted chunks.
argument-hint: "[task]"
---

# Maintain an ai-raccoon bank

Task: $ARGUMENTS

Run `raccoon:diagnostics` first. Every step marked WRITE or DESTRUCTIVE changes data.
Confirm with the user before it, and name the project and the bank.
Never run one on the live bank unless the user asked for it.

## Read-only

- `ai-raccoon repair chunk-index` and `ai-raccoon repair reingest` report only, without `--apply`.
- `trigger_memory_cleanup` with `dryRun` `true` (default) lists the candidates.
- `get_store_statistics` shows the pending (not embedded) count.

## Repair

- WRITE: `ai-raccoon repair chunk-index --apply`. Use it when chunk positions drifted from
  document order. The server fixes them.
- WRITE: `ai-raccoon repair reingest --apply`. Use it when a chunker change made stored chunks
  unreproducible. The server re-ingests on its next maintenance poll.

## Embeddings

- WRITE: `embed_deferred_entries` (`projectId`, optional `limit`). It embeds entries written
  while no model was configured. Set the model first (see `raccoon:diagnostics`).

## Cleanup

- DESTRUCTIVE: `trigger_memory_cleanup` with `dryRun` `false`. It deletes entries whose rating is
  below the threshold and older than their TTL. Show the dry run first. Shared entries are not swept.
- WRITE: `set_memory_ttl` (`hash`, `projectId`, `ttlDays` 1-36500, or null to clear). Needs `full`
  access. A TTL alone does not expire an entry; the rating must also be low.
- DESTRUCTIVE: `delete_entry` (`hash`, `projectId`).
- DESTRUCTIVE: `delete_memory_from_ranking` without `hash` clears the whole project queue.
- DESTRUCTIVE: `ai-raccoon logs prune` deletes log rows past the retention window.

## Sync

- WRITE (sends data out): `sync_to_cloud` (`projectId`). Sync targets come from
  `ai-raccoon settings sync add ...`. Confirm the target before the first run.

After a step, run `get_store_statistics` again and report what changed.
