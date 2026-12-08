---
status: proposed
date: 2026-12-08
decision-makers: Junie
---

# Require racmem 5.0.0 for the 29-tool MCP contract

## Context and Problem Statement

Racmem 5.0.0 reduces its MCP surface from 43 tools to 29. It merges related operations and declares input and output schemas. The current integration requires racmem 4.0.0, names removed tools, and reads only text replies in its RAG client.

The RAG client uses the legacy `initialize` handshake. MCP revision `2025-06-18` introduced structured output, and `2025-11-25` retains it. The SDK's `2026-07-28` flow uses per-request discovery, which this client does not implement. See the [racmem 5.0.0 tool-surface specification](https://github.com/Arasz/racmem/blob/v5.0.0/docs/work/2026-12-07-tool-surface-5.0-spec.md) and [C# SDK compatibility notes](https://csharp.sdk.modelcontextprotocol.io/versioning.html) for details.

## Considered Options

* Keep separate v4 and v5 instructions and adapters.
* Update the existing skills and adapters to the v5 contract and set racmem 5.0.0 as the minimum.
* Do nothing and leave the integration on removed tool names.

## Decision Outcome

Chosen option: "Update the existing skills and adapters to the v5 contract and set racmem 5.0.0 as the minimum."

The RAG client will use MCP `2025-11-25`. This is the latest revision that retains both structured output and the legacy `initialize` flow.

### Consequences

* Good, because skills and adapters use the current MCP names and the RAG client can read typed replies.
* Bad, because users of racmem 4.x need the older integration or must upgrade racmem.

### Confirmation

Validate skill tool names against the v5 `ToolNames.cs`. Test protocol negotiation, structured replies and stats classification. Keep `README.md` and `docs/checklist/claude-skills.json` aligned with racmem 5.0.0.