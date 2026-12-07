# raccoon-stats

A Claude Code mod. It counts ai-raccoon calls and shows them in the status line.

    mem · session ?3 ↓1 ✓0 · all ?120 ↓14 ✓5

? search, ↓ save, ✓ decision. In the status line `mem` is blue and the counts are white. With `raccoon-rag` installed the line ends with `· rag N P%`: entries injected into this session and the share the agent used. Until raccoon-rag has counted a completed turn the line shows `· rag N`; the share can appear as late as your next prompt.

- `/raccoon-stats` prints the same counts and the busiest projects.
- Counts come from the tools `query`, `query_decisions`, `find_decision_precedents` (search), `add_memory`, `share_memory`, `ingest_*` (save) and `record_decision`, `register_decision_task`, `amend_decision`, `supersede_decision`, `transition_decision` (decision). A call that is denied or fails is not counted.
- Stored in `$.store` under `raccoon-stats:v1`: numbers and project ids only. Query text, note text and decision text are never read into the store.
- Project ids are limited to letters, digits, dot, underscore and hyphen (64 characters); the first 100 are kept and later ones count under `other`. Writes are versioned, so two sessions do not overwrite each other.
- Session counts restart when the mod reloads. All-time counts stay.
- The line is drawn dim at the status line site, under the output of your `statusLine` command when you have one. Terminal only.
- Only tool calls the agent makes are counted. Memory that a hook adds to a prompt is not a tool call.

## Install

    /plugin marketplace add Arasz/racmem-integrations
    /plugin install raccoon-stats@ai-raccoon-integrations

Needs Claude Code 2.1.337 or newer with mods enabled. If mods are blocked (`disableAllHooks`, `allowManagedModsOnly`), nothing shows. The `raccoon` skills plugin keeps working, and server-side numbers stay available through `ai-raccoon` diagnostics.
