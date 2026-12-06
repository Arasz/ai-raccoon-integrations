# 0003 — Phase 3: shared RAG for Claude Code and pi

Status: P1-P8 approved by the owner on 2026-12-06. The review amendments and the open items below are unresolved until their PR lands.

## Decisions

| Id | Decision |
|----|----------|
| P1 | The RAG logic lives in `common/src/rag` as pure TypeScript. Ports are injected: fetch, process spawner, completion function, env, clock. The 7 pure pi test files move with it. |
| P2 | The core keeps the stdio client to the `racmem` binary. It passes no server arguments by default. The binary resolves its own bank (`--data-root`, default `~/.ai-raccoon`). A client adds an argument only if the CLI needs it. |
| P3 | Env names become `RACMEM_RAG_*`. `PI_BADGER_MEM_RAG_*` and `PI_BADGER_QUERY_PIPELINE` still work. The new name wins. |
| P4 | Claude gets a `racmem-rag` plugin with a UserPromptSubmit bun command hook. The hook works when mods are blocked. |
| P5 | **Changed.** racmem-rag is the default injector when installed. Setup does both: it removes ai-badger's memory-context hook entry from the project's `.claude/settings.json`, and it adds `AI_BADGER_MEMORY_CONTEXT=0` to `.claude/settings.local.json` (this also covers the copy the ai-badger plugin manifest registers, which setup cannot remove). It warns when both injectors are still active. ai-badger's skill and gate stay untouched (D7). |
| P6 | **Changed.** The planner on Claude is a Haiku call. A mod (`$.model.complete({ model: "haiku" })`, session credentials, no external key) plans the queries. The command hook runs them. Enrichment is tracked end to end: the hook records which hits it injected; the hook or the mod then checks whether the agent used any of them (a later message or tool call that cites a hit's source path, or a `get_entry` on its hash), and the mod shows injected and used counts in the Claude Code UI. Without the mod the hook runs one `query` plus merge and still records the hits. |
| P7 | `/ask` and the cards stay pi-only. The pi extension moves to `harness/pi/`. |
| P8 | Three PRs: (a) core and ported tests, (b) pi extension, (c) Claude plugin (hook + mod). |

## Review amendments (reviewer round 1)

1. **Process access.** `common/` stays free of file, process and network access (0001). The core takes ports. The stdio MCP client (extracted from pi's `RacmemClient` in `mem-based-rag/index.ts`) lives in `common/src/rag/stdio-client.ts` and takes an injected `spawn` port. Each harness supplies the real spawner. It spawns the bare binary, like ai-badger's hook and pi do. A flagless child needs a proxy-capable racmem, so the README pins a minimum version. Extraction is PR (a), step 2.
2. **Ported tests (PR a).** Seven pure files: `merge`, `parity`, `planner-call`, `planner-parser`, `runner`, `score-client`, `rag-core`. The pi-coupled files (`wiring`, `ask*`, `pipeline-routing`, `extension`) move with the pi glue in PR (b).
3. **P5.** Setup runs once per project, from the `racmem` agent-rules/diagnostics skill. `.claude/settings.json` is scaffolded by ai-badger and `den-refresh` can restore the hook, so setup is idempotent and the diagnostics skill re-checks it. `.claude/settings.local.json` is per machine and not committed. "Warns" means: the diagnostics skill reports a memory-context hook entry still present, or `AI_BADGER_MEMORY_CONTEXT` not `0`. Whether the second injector, `memory_broker_hook`, honors that env var is unchecked and is a PR (c) gate. Setup lists the ai-badger hook's behavior first (0001 requires it): bare-binary proxy, a block headed "Memory context", a planner on OpenRouter, an env table. racmem-rag is the source of truth for the shared core after this phase.
4. **P6 ordering.** Mod and hook run on the same UserPromptSubmit with no guaranteed order. The hook waits for the plan file for a bounded time (budget under the hook timeout), then falls back to one `query` plus merge. The plan file is keyed by session id plus a prompt hash, lives in a per-user temp directory with mode 0600, and is deleted after use or on session end. The prompt is on disk in plaintext while it lives. The README says what leaves the machine: the prompt goes to the Haiku call through the session's own client.
5. **Usage tracking.** PR (c) acceptance: a recorded-session corpus and a precision/recall floor for the "used" matcher, set before the UI count ships. A path already present in the prompt does not count.
6. **Acceptance criteria.** (b): the pi tests stay green after the move, env alias precedence holds, the kill switch works. (c): `claude plugin validate` and `test`, a marketplace entry, `sync:check` with the new plugin directory, a hook-only test with mods blocked, Haiku quality measured before it is the default.
7. **Layout.** 0001 gains `harness/claude/rag/` (plugin `racmem-rag`, hook and mod in one plugin: one install, and the hook still runs when the mod is blocked). `harness/pi/` is distributed through pi-badger-integration's registry; its marketplace question stays open until PR (b).
8. **Risks.** Retrieved hits keep the "untrusted data" framing. The hook exits 0 and stays silent on any failure. On Windows the hook is a no-op until tested.
9. **Env aliases.** Mapping: `PI_BADGER_MEM_RAG[_X]` to `RACMEM_RAG[_X]`, `PI_BADGER_QUERY_PIPELINE[_X]` to `RACMEM_RAG_PIPELINE[_X]`, `PI_BADGER_JEV_X` to `RACMEM_RAG_JEV_X`. The new name wins. No deprecation warning is logged. Tests in `common/test/rag/env.test.ts`.

## Open items, settled inside PR (c)

- The mod API for writing the plan file and reading hook output (`$.fs`, hook-output events) is unverified.
- Haiku query quality against the single-query baseline.
- Whether a plugin subagent file helps: no hook or mod can start one.

## CodeRabbit round 1 on PR (a): all fixed

Six findings were deferred at first. All six are fixed with tests in `common/test/rag/review-round-2.test.ts`:
- A caller abort settles the outer race and returns `reason: "aborted"`. No fallback search or scoring starts after an abort.
- Scores follow the candidate by pool position, not by hash. A memory hit and a code hit with one hash keep their own scores.
- A zero planner budget does not start the planner call.
- Search responses are shape-checked. One bad planned response does not discard earlier hits.
- The Jev response body read sits inside the timeout and abort race.
- The snippet block shows each entry's hash as `(rank N, hash H)`. The pi card still hides it.

## Verified live (2026-12-06)

- pi: `/skill:` prompt, real binary, free OpenRouter model: one memory block with hashes. With pi-badger's old copies also installed: two blocks, so the README says to remove them.
- Pipeline: `scripts/live-rag.ts` ran planner, search, Jev score and merge on a free model: `pipeline=ok`, 4 planned queries, 5 hits, about 10 s per prompt.
- Claude hook: run by hand against the real binary: valid `additionalContext`.
- `memory_broker_hook` runs only on SessionStart and SessionEnd. It is not a second injector. The kill switch is needed for `memory_context_hook` only.

## P6 amendment: how the Haiku plan reaches the hook (verified 2026-12-06)

- **Ordering, measured.** A mod's `prompt.submit` hook that writes a file, then awaits `next(e)`, runs before the command `UserPromptSubmit` hook: marker written at t, command hook ran at t+60 ms and saw the marker, mod resumed at t+114 ms. One `claude -p --plugin-dir` run. So the mod writes the plan before `next(e)` and the hook reads it. No polling, no race.
- **Plan handoff.** File `${CLAUDE_PLUGIN_DATA}/plans/<key>.json`. `<key>` is a hash of the session id and the trimmed prompt, computed by one pure function that both sides import. The hook reads the file once and deletes it. A missing or invalid file means the hook plans nothing and runs the one plain query. Mods blocked: nothing writes the file, the hook never waits.
- **Mod limits.** The mod imports pure files only (`rag-core`, `planner`, `plan-file`). `$.model.complete` runs with `effort: "low"`, `maxTokens: 512` and a hard 4 s cap. Any failure, refusal or timeout writes no plan, and the submission continues.
- **Status line.** `$.ui.status` is one per plugin, so the rag mod has its own line and does not touch the stats line.
- **Used signal.** The hook appends what it injected (hashes and paths) to `${CLAUDE_PLUGIN_DATA}/injected/<session>.jsonl`. A `Stop` command hook reads `transcript_path` and counts an injected entry as used when a later tool call carries its hash (`get_entry`), or a Read, Grep, Edit or Write call carries its path. A path or hash only mentioned in assistant text counts as weak and is reported apart. It writes `${CLAUDE_PLUGIN_DATA}/used/<session>.json`. The mod shows the counts at `turn.complete`. The Stop hook works with mods blocked, so only the display needs the mod.

## Measured: Haiku planner against one raw query (2026-12-06)

Method (`scripts/measure-planner.ts`): 14 ADRs from the racmem bank, one question each made from the ADR title. Raw: one search with the question. Haiku: `claude -p --model haiku` plans 5-6 queries, the first 4 run, results are merged. Hit: the ADR file is in the top 5.

Result: raw 14/14, Haiku union 14/14.

This does not separate the two. The questions contain the title words, so the raw query already finds the ADR (ceiling effect). Haiku loses nothing, and it gains nothing here. Not measured: questions with no title words, and multi-concept prompts, where the planner should help. Until that is measured, the planner cost (up to 4 s, one Haiku call per prompt) is not shown to pay off. It stays optional: the hook works without it.

## Measured: the unmeasured cases (2026-12-06, second run)

`bun scripts/measure-planner.ts titles|paraphrase|pairs`. Same 14 ADRs, bank of that day, Haiku through `claude -p`. Every planned query runs, as in the pipeline.

| Prompts | N | One raw query, top 5 | Haiku, merged top 5 | Haiku, all results |
|---|---|---|---|---|
| Title words | 14 | 14 | 14 | 14 |
| No title words | 14 | 2 | 9 | 12 |
| Two topics (both ADRs needed) | 7 | 0 | 0 | 4 |

- The planner pays off when the prompt does not use the document's words. This replaces "not shown to pay off" above.
- Two-topic prompts are found but then cut: 4 of 7 are in the results, none in the top 5. The merge is the limit, not the planner.
- "Merged top 5" is a round-robin in the script, not the pipeline's merge with Jev scores. "All results" has up to six times the slots of the raw query.
- Limits: small N, one run each, and the paraphrased questions were written by Claude after reading the titles (`scripts/planner-questions.json`).


## Amendment 2026-12-07: checklist findings

- **One status line.** racmem-rag no longer calls `$.ui.status` (drawn as a yellow warning). racmem-stats appends `· rag <n> <p>%`: entries injected this session and the share the agent used. It reads racmem-rag's data folder, beside its own: the entry count from the `injected/` log, and the share from the `used/` file. Until a turn stops there is no `used/` file, and the line shows the count alone (`· rag <n>`). Without racmem-stats no count is shown; without racmem-rag the part is absent.
- **The Claude Code block names the project id** (pi callers pass none) and the entry type on each section line, so `get_entry` works from the block alone.
- **Skills run the id script** instead of naming a second skill, which Haiku did not follow.

## Benchmark 2026-12-07: shipped pipeline, and a merge ordering fix

The server's `ranking` is a relevance score (1 is best). `merge.ts`, `pipeline.ts` and `jev-client.ts` sorted it ascending, so unscored candidates were taken worst first. All three now sort it descending.

`scripts/measure-planner.ts`: `enrichPrompt` (pipeline and merge as shipped) against a bank holding `docs/adr`, `explanation`, `how-to` and `reference`; 79 questions written by Sonnet from every second ADR, 39 two-topic pairs, 3 planner runs each. Share of runs with every wanted ADR in the injected block:

| Set | N | Raw prompt | Planned, before fix | Planned, after fix | Planned, returned by some search |
|---|---|---|---|---|---|
| Single, no title word | 68 | 57% | 31% | 65% | 94% |
| Single, shares a title word | 11 | 82% | 61% | 70% | 94% |
| Two topics | 39 | 13% | 3% | 32% | 72% |

Per question after the fix, planned against raw (majority of 3), wins/losses: 12/7, 0/1, 10/4. These counts are small: the two-topic gain is the clearer one, and the single-question gain may be noise.

Limits: one project's ADRs; questions and planner are both Claude models; the planner ran through `claude -p`, so the mod's 4 s cap was not measured. The earlier benchmark above used its own merge and so did not see this bug. Still open: the merge drops a third of what the searches return, so slot count is the next thing to test.
