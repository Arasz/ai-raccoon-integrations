---
status: proposed
date: 2026-12-08
decision-makers: Junie
---

# Require racmem 5.0.0 for the 29-tool MCP contract

## Context and Problem Statement

Racmem 5.0.0 reduces the MCP surface from 43 tools to 29, merges related operations, and adds declared input and output schemas. The current integration requires racmem 4.0.0, names removed tools, and negotiates an MCP version that predates structured output. See the [racmem 5.0.0 tool-surface specification](https://github.com/Arasz/racmem/blob/v5.0.0/docs/work/2026-12-07-tool-surface-5.0-spec.md).

## Considered Options

* Keep separate v4 and v5 instructions and adapters.
* Update the existing skills and adapters to the v5 contract and set racmem 5.0.0 as the minimum.
* Do nothing and leave the integration on removed tool names.

## Decision Outcome

Chosen option: "Update the existing skills and adapters to the v5 contract and set racmem 5.0.0 as the minimum," and negotiate MCP `2025-06-18` in the RAG client, because the v5 contract uses structured output introduced in that protocol version.

### Consequences

* Good, because skills and adapters use the current MCP names and the RAG client can read typed replies.
* Bad, because users of racmem 4.x need the older integration or must upgrade racmem.

### Confirmation

Validate skill tool names against the v5 `ToolNames.cs`, test protocol negotiation, structured replies and stats classification, and keep the README and manual checklist aligned with racmem 5.0.0.