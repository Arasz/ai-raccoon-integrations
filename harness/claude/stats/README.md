# raccoon-stats

A Claude Code mod. It counts ai-raccoon calls and shows them in the status line.

    raccoon s 3/1/0 · all 120/14/5     (search/save/decision: this session, then all time)

- `/raccoon-stats` prints the same counts and the busiest projects.
- Counts come from the tools `query`, `query_decisions`, `find_decision_precedents` (search), `add_memory`, `share_memory`, `ingest_*` (save) and `record_decision`, `register_decision_task`, `amend_decision`, `supersede_decision`, `transition_decision` (decision). A call that is denied or fails is not counted.
- Stored in `$.store` under `raccoon-stats:v1`: numbers and project ids only. Query text, note text and decision text are never read into the store.
- Session counts restart when the mod reloads. All-time counts stay.
- The line is pinned with `$.ui.status`, so it shows even when your settings name a `statusLine` command.

## Install

    /plugin marketplace add Arasz/ai-raccoon-integrations
    /plugin install raccoon-stats@ai-raccoon-integrations

Needs Claude Code 2.1.337 or newer with mods enabled. If mods are blocked (`disableAllHooks`, `allowManagedModsOnly`), nothing shows. The `raccoon` skills plugin keeps working, and server-side numbers stay available through `ai-raccoon` diagnostics.
