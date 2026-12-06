---
name: tuning
description: >-
  Tunes ai-raccoon retrieval from evidence. Use when asked to "tune search", "results are
  noisy", "results miss things", "change minRelativeScore", "grade this result", "which
  embedding model", or "why is this ranked low".
argument-hint: "[problem]"
---

# Tune ai-raccoon retrieval

Problem: $ARGUMENTS

Measure first. Change one setting at a time. Say which claim is measured and which is a guess.

## Measure

1. Run `ai-raccoon settings retrieval show-all`. It lists every option with its source
   (`setting` or `default`).
2. Call `get_quality_report` (`projectId`): graded searches and average grade for a window.
3. Grade results as you work, so step 2 has data:
   - `set_query_result_grade` (`correlationId` from `query`, `grade` 1-5, optional `note`).
   - `set_memory_usage_record` (`correlationId`, `filePath`, optional `servedRank`) when a
     returned file was opened.

## Options

The table in `docs/reference/search-parameters.md` of the ai-raccoon repository is the source.
Per call, `query` takes `rrfK`, `ftsWeight`, `vectorWeight`, `candidateWindow` and
`minRelativeScore`. Bank-wide values use `ai-raccoon settings retrieval <option> set`.
Precedence: per-call argument, then setting, then default.

- `ftsWeight` or `vectorWeight` at 0 turns that leg off. Use it to find which leg gives a bad hit.
- `minRelativeScore` is a relative floor, not an absolute relevance score. 0 turns every
  floor off. Use 0 to see all hits.
- Changing a default value is a retuning job gated by ADR-0056. It is not a setting change.

## Engine and model

- Keyword-only results mean no engine is set. See `raccoon:diagnostics`.
- Model choice: `ai-raccoon model embedding set local` selects the bundled model. A different
  model needs a measurement on the user's own bank. Do not claim one model is better without it.
- A new embedding model invalidates stored vectors. Re-embedding is a `raccoon:maintenance` job.

## Promotion queue

`get_memories_sharing_ranking` (`projectId`) lists candidates for the shared tier.
It only reads. Promote or drop them with `raccoon:share`.

Do not quote a score threshold or weight as "good" unless a doc or a measurement on the user's
bank gives it. Otherwise say "guess".
