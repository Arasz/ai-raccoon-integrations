# pi harness

The pi extensions `mem-based-rag` and `query-pipeline`, moved from pi-badger-integration. They sit on the shared core in `common/src/rag`.

| File | What it is |
|------|------------|
| `src/mem-based-rag.ts` | `/rag` and `/ask` commands, prompt enrichment, cards. Spawns the `racmem` binary (or the legacy `ai-raccoon`) through the shared stdio client. |
| `src/query-pipeline.ts` | Warms the Jev scorer and shows pipeline progress. |
| `src/env.ts` | Reads the live env with `RACCOON_RAG_*` names filled into the old `PI_BADGER_*` names. |

## Env names

`RACCOON_RAG_*` is the public name. The old `PI_BADGER_MEM_RAG_*`, `PI_BADGER_QUERY_PIPELINE*` and `PI_BADGER_JEV_*` names still work; the new name wins. `RACCOON_RAG=0` turns enrichment off. `RACCOON_RAG_BIN` picks the binary. The mapping table is in `common/src/rag/env.ts`.

## Install

```
pi install git:github.com/Arasz/ai-raccoon-integrations
```

`pi install -l <source>` installs for one project. pi ignores project-local packages until you trust the project (`pi --approve`, or answer the prompt).

The root `package.json` has a `pi.extensions` list, so pi loads `mem-based-rag` and `query-pipeline` from this repository.

### Remove the old copies first

pi-badger-integration installs the same two extensions under `~/.pi/agent/extensions/mem-based-rag` and `~/.pi/agent/extensions/query-pipeline`. With both present, every prompt gets two memory blocks (measured: 2 blocks, 2026-12-06). Remove the old directories, or disable them in `pi config`, before you install this package.

### Enrichment is skill-only

Auto-enrichment runs on prompts that start with `/skill:<name>`. A plain prompt gets no memory block. Use `/rag` for a plain prompt. This is the behaviour ported from pi-badger-integration.

## Status

- The extension source runs on the shared core. Tested live on 2026-12-06 with the real binary and a free OpenRouter model: a `/skill:` prompt got one memory block with hashes.
- The copy in pi-badger-integration still exists. Removing it is a separate PR in that repo.
- `/ask` and the cards are pi-only (decision P7).
