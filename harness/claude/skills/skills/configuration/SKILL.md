---
name: configuration
description: >-
  Configures the ai-raccoon server, embedding engines and file watches. Use when asked "set up
  ai-raccoon", "memory engine not configured", "code engine not configured", "watch this
  directory", "change a setting", "use another data root", or "why is search keyword-only".
---

# ai-raccoon configuration

Arguments: $ARGUMENTS

The CLI is the one place that changes settings. No MCP tool configures the server.

## Engines

A fresh install has no embedding engine. Search then uses keyword matching alone.

```
ai-raccoon model embedding set local      # memory: the bundled model
ai-raccoon model code set default         # code corpus: the same bundled model
ai-raccoon settings model show            # inspect both engines
ai-raccoon doctor                         # bank schema, code engine, embedding settings
```

- `model embedding set local [path]` can take an override path. `model embedding set openai
  <model-id> [base-url]` selects an OpenAI-compatible endpoint.
- `model code set local <dir>` activates a manifest directory for code.
- Rows written before an engine exists are embedded later. Do not run the search again to get
  vectors: run the command.

## Data root

`--data-root <path>` sets the bank directory. The default is `~/.ai-raccoon`. It is a launch flag:
put it before the verb, as in `ai-raccoon --data-root <path> doctor`.

## Watches

A watch mirrors a file or directory into project memory. Setup order:

```
ai-raccoon settings ingest scope add <project-id> <absolute-path>
ai-raccoon settings watch enable <project-id> true
ai-raccoon watch add <project-id> <absolute-path>
ai-raccoon watch status <project-id>
```

- The MCP tools `add_watch`, `get_watch_status` and `remove_watch` do the same as `watch add`,
  `watch status` and `watch remove`. Check `get_watch_status` before `add_watch`.
- A path outside the ingest scope, or inside an existing watch, is refused. A wider path replaces
  the narrow watches that it contains.
- `watch registered [project-id]` lists registrations. `watch status` shows live state.
- Use the reserved id `shared` for documents that every project reads.

## Settings and environment

`ai-raccoon settings <family>` has these families: `access`, `model`, `retrieval`, `sweep`,
`noise`, `queryguard`, `sync`, `ingest`, `watch`, `extract`, `maintenance`, `performance`.
Run `ai-raccoon settings <family> --help` for its verbs. Most have `show` or `list`.

- Settings are stored in the bank. Launch flags (`--data-root`, `--port`, `--install-scope`) are
  not.
- `AIRACCOON_DB_PASSPHRASE` is the bank passphrase. `AIRACCOON_LOG_LEVEL` sets the log level when
  `--log-level` is absent. Never print or store a secret in a file.
- Server settings do not come from the environment. Use the CLI.
