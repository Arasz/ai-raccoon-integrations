import { expect, test } from "bun:test";
import { isInjectedTurn, toMemoryContext } from "../../src/rag/rag-core";

const hit = { hash: "abc123", path: "/repo/a.md", snippet: "text", ranking: 1 };

test("the block names the project id that get_entry needs", () => {
  const block = toMemoryContext("why", [hit], [hit], { projectId: "proj-9" });
  expect(block).toContain("get_entry with the hash, projectId proj-9, entryType memory");
  expect(block).toContain("get_entry with the hash, projectId proj-9, entryType code");
  expect(isInjectedTurn(block)).toBe(true);
});
