# pi harness

The pi extensions `mem-based-rag` and `query-pipeline`, moved from pi-badger-integration. They sit on the shared core in `common/src/rag`.

| File | What it is |
|------|------------|
| `src/mem-based-rag.ts` | `/rag` and `/ask` commands, prompt enrichment, cards. Spawns the `ai-raccoon` binary through the shared stdio client. |
| `src/query-pipeline.ts` | Warms the Jev scorer and shows pipeline progress. |
| `src/env.ts` | Reads the live env with `RACCOON_RAG_*` names filled into the old `PI_BADGER_*` names. |

## Env names

`RACCOON_RAG_*` is the public name. The old `PI_BADGER_MEM_RAG_*`, `PI_BADGER_QUERY_PIPELINE*` and `PI_BADGER_JEV_*` names still work; the new name wins. `RACCOON_RAG=0` turns enrichment off. `RACCOON_RAG_BIN` picks the binary. The mapping table is in `common/src/rag/env.ts`.

## Status

- The extension source and 109 tests run here. The copy in pi-badger-integration still exists. Removing it is a separate PR in that repo.
- How pi installs this extension (pi-badger-integration's publish flow) is not settled yet. Until it is, install from pi-badger-integration.
- `/ask` and the cards are pi-only (decision P7).
