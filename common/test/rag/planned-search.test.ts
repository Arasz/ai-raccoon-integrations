import { describe, expect, test } from "bun:test";
import { createQueryPipeline } from "../../src/rag/pipeline.ts";

const RAW = "what happens when the sync keeps failing";
const hit = (name: string, ranking: number) => ({ hash: name, path: `${name}.md`, snippet: `text of ${name}`, ranking });

/** Runs the planned path over canned replies per query; returns the searches made and the chosen documents. */
async function run(replies: Record<string, ReturnType<typeof hit>[]>) {
  const searched: string[] = [];
  const pipeline = createQueryPipeline({
    env: {},
    plan: async () => ({ status: "ok", plan: { concepts: [{ name: "c", queries: ["one", "two"] }] } }),
    search: async (query) => {
      searched.push(query);
      return JSON.stringify({ data: { results: replies[query] ?? [], code: [] } });
    },
  });
  const result = await pipeline.retrieveResult({ query: RAW });
  return { searched, queries: result.queries, docs: result.mem.map((h) => h.hash) };
}

describe("planned search", () => {
  test("searches the user's own prompt before the planned queries", async () => {
    const out = await run({ [RAW]: [hit("raw", 1)], one: [hit("a", 1)] });
    expect(out.searched).toEqual([RAW, "one", "two"]);
    expect(out.queries).toEqual(["one", "two"]);
    expect(out.docs).toEqual(["raw", "a"]);
  });

  test("takes every search's first hit before any second hit, whatever the rankings say", async () => {
    const out = await run({ [RAW]: [hit("r1", 1), hit("r2", 0.99)], one: [hit("a1", 1), hit("a2", 0.98)], two: [hit("b1", 0.5)] });
    expect(out.docs).toEqual(["r1", "a1", "b1", "r2", "a2"]);
  });

  test("a code hit found twice keeps its best position too", async () => {
    const code = (name: string) => ({ ...hit(name, 1), path: `${name}.ts` });
    const replies: Record<string, ReturnType<typeof hit>[]> = {
      [RAW]: ["r1", "r2", "r3", "r4", "r5", "shared"].map(code),
      one: [code("shared")],
    };
    const pipeline = createQueryPipeline({
      env: {},
      plan: async () => ({ status: "ok", plan: { concepts: [{ name: "c", queries: ["one", "two"] }] } }),
      search: async (query) => JSON.stringify({ data: { results: [], code: replies[query] ?? [] } }),
    });
    const result = await pipeline.retrieveResult({ query: RAW });
    expect(result.code.map((h) => h.hash).slice(0, 2)).toEqual(["r1", "shared"]);
  });

  test("a document found twice keeps its best position", async () => {
    const out = await run({
      [RAW]: [hit("r1", 1), hit("r2", 0.9), hit("r3", 0.9), hit("r4", 0.9), hit("r5", 0.9), hit("shared", 0.8)],
      one: [hit("shared", 1)],
    });
    expect(out.docs.slice(0, 2)).toEqual(["r1", "shared"]);
  });
});
