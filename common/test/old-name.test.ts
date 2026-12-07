import { describe, expect, test } from "bun:test";
import { removeRules, upsertRules } from "../src/agent-rules";
import { isInjectedTurn } from "../src/rag/rag-core";

const oldBlock = "# Project\n\n<!-- ai-raccoon:start -->\nold rules\n<!-- ai-raccoon:end -->\n";

describe("text written under the old name", () => {
  test("an old rules block is replaced, not duplicated", () => {
    const result = upsertRules(oldBlock);
    if (result.kind !== "changed") throw new Error(result.kind);
    expect(result.text).toContain("<!-- racmem:start -->");
    expect(result.text).not.toContain("old rules");
    expect(result.text).not.toContain("ai-raccoon:start");
  });

  test("an old rules block can be removed", () => {
    expect(removeRules(oldBlock).kind).toBe("changed");
  });

  test("rules that another tool wrote under the server key count as present", () => {
    expect(upsertRules("## MCP Tools: ai-raccoon\n").kind).toBe("present");
  });

  test("a memory block with the old header is an injected turn", () => {
    expect(isInjectedTurn('Memory context (ai-raccoon query, snippets — query: "x"):')).toBe(true);
    expect(isInjectedTurn('Memory context (ai-raccoon get_entry, expanded — query: "x"):')).toBe(true);
  });
});
