// The server's `ranking` is a relevance score relative to the response: 1 is the best hit.
import { expect, test } from "bun:test";
import { mergeSelect, type MergeCandidate } from "../../src/rag/merge";

const hit = (name: string, ranking?: number): MergeCandidate => ({ hash: name, path: `docs/${name}.md`, snippet: name, kind: "memory", score: null, ...(ranking === undefined ? {} : { ranking }) });

test("unscored hits are taken best first, and a hit without a ranking last", () => {
  const picked = mergeSelect([hit("none"), hit("weak", 0.61), hit("best", 1), hit("good", 0.9)], 3);
  expect(picked.mem.map((h) => h.hash)).toEqual(["best", "good", "weak"]);
});
