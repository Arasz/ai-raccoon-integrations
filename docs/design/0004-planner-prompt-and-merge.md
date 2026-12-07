# 0004: Planner prompt and planned-search merge

Status: accepted, 2026-12-07. Amends 0003.

## Context

Measured on ADR questions (`scripts/tune-planner.ts`): the planner's searches found the wanted document far more often than it reached the injected block. Three causes:

- The planned path never searched the user's own words.
- The merge ordered hits of different searches by server `ranking`, which is normalised per reply, so every top hit tied.
- The planner system prompt was mostly the delegator persona, which the next section told the model to ignore.

## Decision

1. The planner gets one short system prompt: split the request into topics, two queries per topic (the question restated, and the title the answering document would have), at most 6.
2. The planned path searches the user's own prompt first, then the planned queries. This reverses the 0003 rule that the planned path never searches the input query.
3. Unscored hits are ordered by their position in their own search reply: every first hit, then every second hit. A Jev score, when present, still comes first.

The block has 8 slots, shared by memory and code hits (5 before the amendment below).

Limit: with more than 3 topics the parser keeps the first 6 queries; only the search of the own prompt covers the rest.

## Rejected

- Reciprocal rank fusion: below interleaving at 5 slots on the same cached searches.
- Optimiser edits to the prompt (six gated steps): none passed the held-out gate.

## Round 2: larger changes, none adopted (2026-12-07)

Percentages: every wanted document is in the block.

- Other query strategies (guessed passage, three query kinds), deeper searches and one slot turn per topic: no gain on the tuning set.
- A model rerank of the candidates: 86% against 72% on the tuning set with file names shown, 66% with snippets only. The gain came from this corpus's descriptive file names (`scripts/rerank-planner.ts`, `NAMES=0`).
- A rewritten planner prompt (variant `rewrite`): held-out `scripts/planner-questions-final2.json`, 470 runs, 5 slots: 80% against 81% for the shipped prompt, 37 runs better and 44 worse. The gate rejected it.

`planner-questions-final2.json` has now been used once; a later round needs a new held-out set.

## Amendment: 8 slots (2026-12-07)

The owner chose a larger block. On the held-out run above, offline, the shipped prompt put every wanted document in the block in 88% of runs with 8 slots against 81% with 5. The price is up to three more snippets on every enriched prompt (about 250 tokens, an estimate). Each search still returns 5 hits.

The measurement tables above this section used 5 slots.

