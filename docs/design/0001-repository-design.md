# 0001 Repository design

Status: accepted, 2026-12-06.

## Intent
Skills and harness integrations for ai-raccoon. ai-raccoon works without this repo; this repo makes it easier to use. Hooks and mods only add to what skills already do, because they can be blocked.

## Approaches
- A (chosen): separate Claude plugins for skills (no hooks) and stats (mod); pure TypeScript in `common/`, copied into each plugin, with a drift check.
- B: one plugin with skills and mod. One install, but a blocked mod is harder to reason about.
- C: symlinked `common/`. Rejected: `claude plugin validate` does not follow the link.

## Layout
    .claude-plugin/marketplace.json
    harness/claude/skills/   plugin `raccoon` (skills only)
    harness/claude/stats/    plugin `raccoon-stats` (phase 2)
    harness/pi/              phase 3
    harness/codex/           README stub
    common/src, common/test  pure logic; no file, process or network access
    scripts/                 sync and drift check
    docs/

## Rules
- Each skill works with the ai-raccoon MCP tools and CLI alone. Bun scripts only add convenience.
- One skill per operation. Synonyms are trigger words in its description, plus alias skills with `disable-model-invocation: true`.
- The skills plugin does not ship the MCP server; the user's own registration stays.

## Phases (one pull request each)
1. Skeleton, marketplace, common core; skills `search` (aliases `find`, `retrieve`), `save` (alias `remember`), `share`, `project-id`, `agent-rules`.
2. `raccoon-stats` mod: counts search, save and decision calls; status line first, slash command second; logs no query text or content; counts in `$.store`.
3. Analyze, refactor and convert `mem-based-rag` and `query-pipeline` so Claude Code and pi share it.
4. Skills: record-decision, scopes, projects, configuration, diagnostics, maintenance, tuning, security.

## Agent rules target
A marked block in `.ai-badger/CLAUDE.md` when it exists (with the project id), otherwise in the user-level `~/.claude/CLAUDE.md` (no project id there, it applies to every project).

## Left alone
ai-badger's `ai-raccoon-memory` skill and memory-first gate. Both installed can mean two skills answer one request.
