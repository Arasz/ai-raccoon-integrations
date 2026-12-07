// What a second Haiku call that reorders the found documents would add, on the plans of one tune run.
//   bun scripts/rerank-planner.ts <tune result.json>
// Needs RAC_BIN, RAC_PROJECT, ADR_DIR and CACHE_DIR.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { ask, fileOf, pool } from "./planner-bench.ts";
import { DEPTH, cached, interleave, search, type Result } from "./planner-eval.ts";

const CANDIDATES = 15;
/** NAMES=0 hides file names, which in this corpus spell out the titles. */
const NAMES = process.env.NAMES !== "0";
const results = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Result[];
type Hit = { path?: string; sourceFile?: string; snippet?: string };

const prepared: { result: Result; docs: string[]; prompt: string }[] = [];
for (const result of results) {
  const lists: string[][] = [];
  const snippets = new Map<string, string>();
  for (const query of [result.row.prompt, ...result.queries]) {
    const reply = await search(query, DEPTH, { projectId: process.env.RAC_PROJECT!, sessionId: "measure" });
    const data = (JSON.parse(reply) as { data?: { results?: Hit[]; code?: Hit[] } }).data;
    lists.push([...new Set([...(data?.results ?? []), ...(data?.code ?? [])].map((h) => {
      const doc = basename(h.path ?? h.sourceFile ?? "");
      if (!snippets.has(doc)) snippets.set(doc, (h.snippet ?? "").replace(/\s+/g, " ").slice(0, 300));
      return doc;
    }))]);
  }
  const docs = interleave(lists).slice(0, CANDIDATES);
  const prompt = `A developer asked:\n<<<\n${result.row.prompt}\n>>>\n\nDocuments found in the project:\n${docs.map((d, i) => `${i + 1}. ${NAMES ? `${d}: ` : ""}${snippets.get(d)}`).join("\n")}\n\nOrder the documents by how directly they answer the request. When the request has several topics, cover every topic near the top. Output only a JSON array of the document numbers, best first.`;
  prepared.push({ result, docs, prompt });
}

const orders = await pool(prepared, 8, (p) => cached("plans", ["rerank", p.prompt, p.result.repeat], () => ask("haiku", p.prompt, "You rank search results. You have no tools.")));
const scored = prepared.map((p, i) => {
  let picked: number[] = [];
  try {
    picked = JSON.parse(orders[i]!.slice(orders[i]!.indexOf("["), orders[i]!.lastIndexOf("]") + 1)) as number[];
  } catch {
    // an unreadable reply keeps the search order
  }
  const ordered = [...new Set([...picked.map((n) => p.docs[n - 1]).filter((d): d is string => d !== undefined), ...p.docs])];
  const want = p.result.row.ids.map(fileOf);
  const all = (k: number) => want.every((f) => ordered.slice(0, k).includes(f));
  return { set: p.result.row.set, five: all(5), eight: all(8), found: want.every((f) => p.docs.includes(f)) };
});

console.log("set | runs | found in candidates | rerank5 | rerank8");
for (const set of ["single", "two topics", "all"]) {
  const g = scored.filter((s) => set === "all" || s.set === set);
  const pct = (n: number) => `${Math.round((100 * n) / g.length)}%`;
  console.log([set, g.length, pct(g.filter((s) => s.found).length), pct(g.filter((s) => s.five).length), pct(g.filter((s) => s.eight).length)].join(" | "));
}
process.exit(0);
