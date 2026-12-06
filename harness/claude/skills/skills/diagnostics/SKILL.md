---
name: diagnostics
description: >-
  Finds why ai-raccoon misbehaves, read-only first. Use when a search result looks wrong, a tool is
  missing, a result says "memory engine not configured", or when asked to "diagnose raccoon",
  "why is memory empty", "check the memory server".
argument-hint: "[symptom]"
---

# Diagnose ai-raccoon

Symptom: $ARGUMENTS

Use read-only steps only. Do not repair, reingest or delete here. Use the `raccoon:maintenance`
skill for that, and only when the user asks.

## Steps

1. Run `ai-raccoon doctor`. It shows the bank schema and version, the code engine state and the
   embedding settings. It does not change the bank.
2. Call `get_store_statistics` (`projectId`): entry count, pending embeddings, committed contexts.
3. Call `get_engine_statistics` (`projectId`): count and p50/p95/p99 per tool and per search phase.
4. Call `get_quality_report` (`projectId`): graded searches and average grade for the last 7 days.
5. Call `get_watch_status` (`projectId`): watch state, last error, files the watch skipped.
6. Run `ai-raccoon logs dump --since 24h --level Error`. Narrow it with `--project-id` or
   `--trace-id`. It only reads.

## Read the symptom

- "memory engine not configured": memory search is keyword-only. Tell the user to run
  `ai-raccoon model embedding set local`. For "code engine not configured", the user runs
  `ai-raccoon model code set default`. Do not search again; nothing changes until then.
- Many pending embeddings: vector results are missing for those entries. See `raccoon:maintenance`.
- A tool is missing: the access tier hides it. `ro` allows reads, `rw` (default) adds writes,
  `full` adds destructive tools. Check with `ai-raccoon settings access default show`.
- Result looks wrong: see `raccoon:tuning`.

## Exit codes

A failed `ai-raccoon` command prints a code. The list is in `docs/reference/cli-reference.md` of
the ai-raccoon repository, from `ErrorCode.cs`. Group codes: 1 usage, 2 key, 3 bank, 4 port,
5 server, 6 reach, 7 model, 8 environment, 9 internal. Look up the exact code before you act.

## Proxy and serve

Bare `ai-raccoon` is a stdio proxy. It attaches to the HTTP backend on port 7721 when that
backend proves it serves this data root, or starts `ai-raccoon serve` there. Exit 50 means the
listener on the port could not prove it. The proxy does not start another backend then. Stop the
foreign listener or pass `--port`. Another data root needs `--data-root` before the verb.

## Mods blocked

Claude Code mods and hooks can be disabled (`disableAllHooks`, `allowManagedModsOnly`). Then the
status line and hook-based memory context do not show. Skills and the MCP server still work.
To tell: the `ai-raccoon` tools answer, but no hook output appears in the session.
