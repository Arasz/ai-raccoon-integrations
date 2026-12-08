---
name: tuning
description: >-
  Tunes racmem retrieval from evidence. Use when asked to "tune search", "results are
  noisy", "results miss things", "change minRelativeScore", "grade this result", "which
  embedding model", or "why is this ranked low".
argument-hint: "[problem]"
---

# Tune racmem retrieval

Problem: $ARGUMENTS

Measure first. Change one setting at a time. Say which claim is measured and which is a guess.

## Measure

1. Run `racmem settings retrieval show-all`. It lists every option with its source
   (`setting` or `default`).
2. Call `get_statistics` (`projectId`, `section=quality`): graded searches and average grade for a window.
3. Grade results as you work, so step 2 has data:
   - `record_usage` with `correlationId` from `query` and `grade` 1-5, with an optional `note`.
   - `record_usage` with `used` items (`item` is a result hash or absolute path, and optional
     `rank` is the 1-based served rank) when you use a result. `get_entry` with `correlationId`
     records a read hash automatically.

## Options

The table in `docs/reference/search-parameters.md` of the racmem repository is the source.
Per-call `query` tuning includes `rrfK`, `ftsWeight`, `vectorWeight`, `sourceLambda`,
`consolidationThreshold`, `docScoreFormula`, `candidateWindow` and `minRelativeScore`. Use
`contextLabel` and `entryType` to filter results, and `codeLimit` or `codeMinRelativeScore` to
set code-only limits. Bank-wide values use `racmem settings retrieval <option> set`.
Precedence: per-call argument, then setting, then default.

- `ftsWeight` or `vectorWeight` at 0 turns that leg off. Use it to find which leg gives a bad hit.
- `minRelativeScore` is a relative floor, not an absolute relevance score. 0 turns every
  floor off. Use 0 to see all hits.
- Changing a default value is a retuning job gated by ADR-0056. It is not a setting change.

## Engine and model

- Keyword-only results mean no engine is set. See `racmem:diagnostics`.
- Model choice: `racmem model embedding set local` selects the bundled model. A different
  model needs a measurement on the user's own bank. Do not claim one model is better without it.
- A new embedding model invalidates stored vectors. Re-embedding is a `racmem:maintenance` job.

## Promotion queue

`trigger_maintenance` with `action=memory_sharing` and `mode=propose` fills the candidate queue.
Use `racmem share candidates list` to review it and `racmem share candidates reject` to reject a
candidate. Promote a selected hash with `share_memory`, or promote the queue only after the user
approves the candidates.

Do not quote a score threshold or weight as "good" unless a doc or a measurement on the user's
bank gives it. Otherwise say "guess".
