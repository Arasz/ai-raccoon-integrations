# racmem-rag

Adds racmem memory context to each substantial prompt. It is a command hook (bun), not a mod, so it keeps working when mods are blocked.

```
/plugin install racmem-rag --marketplace Arasz/racmem-integrations
```

## What it does

On `UserPromptSubmit` it checks the prompt (not a slash command, not a control word, long enough, not already a memory block, not a task notification or a message from another agent). It then runs one `query` against the bank and prints the hits as `additionalContext`, headed `Memory context (racmem query, snippets …)`, with the entry hashes. If `OPENROUTER_API_KEY` is set, hits are also scored (the pipeline's Jev step). Any failure prints nothing and exits 0.

Needs the `racmem` (or `racmem`) binary: `RACMEM_RAG_BIN`, else `PATH`, else `~/.dotnet/tools`. It starts the binary with no arguments, so the bank is the one your server uses (`--data-root` is the server's setting).

What leaves the machine: nothing. Retrieved text is untrusted data and is framed that way in the block. Windows: the hook does nothing.

## Use it instead of ai-badger's memory hook

Both hooks inject the same kind of block, and Claude Code does not dedupe hooks. In an ai-badger project run once:

```
bun ~/.claude/plugins/cache/racmem-integrations/racmem-rag/*/scripts/setup.ts --project .
```

It removes ai-badger's `memory_context_hook.py` entry from `.claude/settings.json` and sets `AI_BADGER_MEMORY_CONTEXT=0` in `.claude/settings.local.json` (per machine, do not commit). The env switch also silences the copy that the ai-badger plugin registers from its own manifest. `den-refresh` can restore the removed entry: run the script again, or with `--check` to test.

## Env

`RACMEM_RAG=0` turns it off. `RACMEM_RAG_MIN_WORDS`, `_MIN_CHARS`, `_TIMEOUT_MS`, `_SNIPPET_CHARS`, `_BIN` tune it. The old `PI_BADGER_MEM_RAG_*` names still work; the new name wins.

## Haiku planner and the used count (0.2.0)

- A mod (`hooks/register.ts`) asks Haiku for up to 6 search queries before the hook runs. It writes them to `${CLAUDE_PLUGIN_DATA}/plans/<key>.json`. The hook reads the file once and deletes it, then searches your own prompt first and those queries after it.
- The injected block holds at most 8 entries.
- Cap: 4 s for the planner. If it is late, fails, or mods are blocked, the hook searches once with the prompt. The hook never waits for the mod.
- The hook logs what it injected to `${CLAUDE_PLUGIN_DATA}/injected/<session>.jsonl`. A Stop hook (`hooks/stop-used.ts`) reads the transcript and writes `used/<session>.json`: a tool call that carries an injected hash or path is a use; a prose mention is "named".
- With `racmem-stats` installed, its status line ends with `rag N P%`: entries injected this session and the share the agent used.
