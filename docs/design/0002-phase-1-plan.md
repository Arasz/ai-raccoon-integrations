# Phase 1 plan

Each step is test-first where it has code. Done means the named gate passes and was seen to fail first.

| Step | Work | Gate |
|---|---|---|
| S1 | `package.json` (bun), `tsconfig.json`, `.claude-plugin/marketplace.json`, plugin manifest, README, `harness/codex/README.md`, CI workflow (SHA-pinned actions, `permissions: contents: read`) | `claude plugin validate .` and `claude plugin validate harness/claude/skills` pass |
| S2 | `scripts/sync-common.ts` copies `common/src` to `harness/claude/skills/common`; `--check` exits 1 on any missing, extra or changed file | `bun test`; an edited copy makes `--check` fail |
| S3 | `common/src/project-id.ts`: pure resolution policy over injected results of `ai-raccoon project id check|get|register` (exit 18 none, 19 several). Order: `.ai-badger/project-id` if known (return the canonical name `check` prints), then `get --name <repo>`, then report "not registered". Never register without an explicit `--register` | `bun test` covers each branch |
| S4 | `common/src/agent-rules.ts`: pure upsert and removal of a block between `<!-- ai-raccoon:start -->` and `<!-- ai-raccoon:end -->`; idempotent; refuses a file with an unpaired marker; project id only when given | `bun test`, including run-twice-no-change |
| S5 | Thin bun scripts inside the `project-id` and `agent-rules` skills that import the vendored common and do the I/O. `agent-rules` prints a diff by default and writes only with `--write` | run against a temp directory |
| S6 | Skills `search`, `find`, `retrieve`, `save`, `remember`, `share`, `project-id`, `agent-rules`. Small and focused; third-person descriptions with trigger phrases; every command and parameter checked against CLI help or the MCP tool schema | validate passes; a test checks every skill has name and description and aliases cannot be model-invoked |
| S7 | Join: install from the local marketplace into an empty `CLAUDE_CONFIG_DIR`, run the installed scripts from the cache | scripts run from the installed copy |

Order: S1, then S2 to S4, then S5 and S6, then S7.
