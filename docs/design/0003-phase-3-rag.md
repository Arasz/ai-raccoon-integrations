# 0003 — Phase 3: shared RAG for Claude Code and pi

Status: approved by the owner on 2026-12-06 (form `phase-3-rag`, P1-P8, plus the clarifications below).

## Decisions

| Id | Decision |
|----|----------|
| P1 | The RAG logic lives in `common/src/rag` as pure TypeScript. Ports are injected: fetch, process spawner, completion function, env, clock. The 7 pure pi test files move with it. |
| P2 | The core keeps the stdio client to the `ai-raccoon` binary. It passes no server arguments by default. The binary resolves its own bank (`--data-root`, default `~/.ai-raccoon`). A client adds an argument only if the CLI needs it. |
| P3 | Env names become `RACCOON_RAG_*`. `PI_BADGER_MEM_RAG_*` and `PI_BADGER_QUERY_PIPELINE` still work. The new name wins. |
| P4 | Claude gets a `raccoon-rag` plugin with a UserPromptSubmit bun command hook. The hook works when mods are blocked. |
| P5 | **Changed.** raccoon-rag is the default injector when installed. Setup does both: it removes ai-badger's memory-context hook entry from the project's `.claude/settings.json`, and it adds `AI_BADGER_MEMORY_CONTEXT=0` to `.claude/settings.local.json` (this also covers the copy the ai-badger plugin manifest registers, which setup cannot remove). It warns when both injectors are still active. ai-badger's skill and gate stay untouched (D7). |
| P6 | **Changed.** The planner on Claude is a Haiku call. A mod (`$.model.complete({ model: "haiku" })`, session credentials, no external key) plans the queries. The command hook runs them. Enrichment is tracked end to end: the hook records which hits it injected; the hook or the mod then checks whether the agent used any of them (a later message or tool call that cites a hit's source path, or a `get_entry` on its hash), and the mod shows injected and used counts in the Claude Code UI. Without the mod the hook runs one `query` plus merge and still records the hits. |
| P7 | `/ask` and the cards stay pi-only. The pi extension moves to `harness/pi/`. |
| P8 | Three PRs: (a) core and ported tests, (b) pi extension, (c) Claude plugin (hook + mod). |

## Open items, settled inside PR (c)

- How the mod hands planned queries to the hook (file in a session-keyed temp path, `$.fs`). Verify the hook can read it.
- How the mod sees that the hook injected (the doc lists no hook-output event). Fallback: the hook writes a small status file the mod reads.
- Haiku query quality: measure it on a fixed prompt set against the single-query baseline before making it the default (`measure-when-it-pays` applies: the number decides the default).
- What counts as "used": a source path or entry hash of an injected hit appears in a later assistant message or tool call. Define the matcher and test it on recorded sessions in PR (c).
- A plugin subagent file (`agents/`, `model: haiku`) is documented but no hook or mod can start one, so it is not the planner path.

## PR (a) scope

`common/src/rag/*` and `common/test/rag/*`: types, rag-core, pipeline, merge, planner, planner-call, jev-client, plus the ported tests. Pi glue is not touched. Acceptance: ported tests pass, typecheck clean, `sync:check` clean, no pi imports in `common/`.
