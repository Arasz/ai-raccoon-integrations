// Scores planner prompts and merge rules on cached Haiku plans and cached search replies.
// Needs RAC_BIN, RAC_PROJECT, ADR_DIR and CACHE_DIR.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { enrichPrompt } from "../common/src/rag/enrich.ts";
import { parsePlan } from "../common/src/rag/planner.ts";
import { ask, fileOf, openBank, pool, type Row } from "./planner-bench.ts";
import type { Variant } from "./planner-variants.ts";

export const CACHE = process.env.CACHE_DIR!;
export const DEPTH = 10;
mkdirSync(join(CACHE, "plans"), { recursive: true });
mkdirSync(join(CACHE, "search"), { recursive: true });

export async function cached(kind: "plans" | "search", key: unknown, make: () => Promise<string>): Promise<string> {
  const path = join(CACHE, kind, createHash("sha256").update(JSON.stringify(key)).digest("hex"));
  if (existsSync(path)) return readFileSync(path, "utf8");
  let value = await make();
  // A search reply is JSON; anything else is a server error that must not be kept.
  if (kind === "search" && !value.startsWith("{")) value = await make();
  if (kind === "search" ? value.startsWith("{") : value.trim() !== "") writeFileSync(path, value);
  return value;
}

const client = await openBank();
export const search = (query: string, limit: number, args: Record<string, unknown>) =>
  cached("search", [query, limit], () => client.call("query", { ...args, query, limit }, 60_000));

type Hit = { path?: string; sourceFile?: string };
/** One search reply as a ranked list of documents. */
function docsOf(text: string): string[] {
  const data = (JSON.parse(text) as { data?: { results?: Hit[]; code?: Hit[] } }).data;
  return [...new Set([...(data?.results ?? []), ...(data?.code ?? [])].map((h) => basename(h.path ?? h.sourceFile ?? "")))];
}

/** Reciprocal rank fusion: a document found by several queries outranks a single #1. */
function fuse(lists: string[][]): string[] {
  const score = new Map<string, number>();
  for (const list of lists) list.forEach((doc, rank) => score.set(doc, (score.get(doc) ?? 0) + 1 / (60 + rank)));
  return [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)!);
}

/** Every query's #1, then every #2, and so on. */
export function interleave(lists: string[][]): string[] {
  const out = new Set<string>();
  for (let rank = 0; lists.some((l) => rank < l.length); rank++) for (const l of lists) if (rank < l.length) out.add(l[rank]!);
  return [...out];
}

export async function measure(row: Row, planText: string) {
  const plan = parsePlan(planText);
  const outcome = await enrichPrompt(
    { prompt: row.prompt, sessionId: "measure", cwd: "/" },
    {
      env: {},
      call: async (_tool, args) => {
        return await search(args["query"] as string, args["limit"] as number, args);
      },
      readProjectId: () => process.env.RAC_PROJECT!,
      plan: async () => (plan.status === "ok" ? { status: "ok", plan: plan.plan } : { status: "fallback", reason: plan.reason }),
    },
  );
  const queries = plan.status === "ok" ? plan.plan.concepts.flatMap((c) => c.queries) : [];
  // One reply per planned query, in plan order, so each query keeps its own results.
  const lists: string[][] = [];
  for (const query of queries) lists.push(docsOf(await search(query, 5, { projectId: process.env.RAC_PROJECT!, sessionId: "measure" })));
  const raw = docsOf(await search(row.prompt, 5, { projectId: process.env.RAC_PROJECT!, sessionId: "measure" }));
  const want = row.ids.map(fileOf);
  const has = (docs: string[]) => want.filter((f) => docs.includes(f)).length / want.length;
  const withRaw = [raw, ...lists];
  // Deeper searches of the same queries, grouped by the plan's topics.
  const bank = { projectId: process.env.RAC_PROJECT!, sessionId: "measure" };
  const deep = async (query: string) => docsOf(await search(query, DEPTH, bank));
  const topics: string[][][] = [];
  for (const concept of plan.status === "ok" ? plan.plan.concepts : []) {
    const found: string[][] = [];
    for (const query of concept.queries) found.push(await deep(query));
    topics.push(found);
  }
  const deepRaw = await deep(row.prompt);
  const deepAll = [deepRaw, ...topics.flat()];
  const merged: Record<string, number> = {
    shipped: has(outcome.status === "enriched" ? outcome.entries.map((e) => basename(e.path)) : []),
    seen: has(lists.flat()),
  };
  for (const k of [5, 8]) {
    merged[`rrf${k}`] = has(fuse(lists).slice(0, k));
    merged[`rrf+raw${k}`] = has(fuse(withRaw).slice(0, k));
    merged[`interleave+raw${k}`] = has(interleave(withRaw).slice(0, k));
  }
  for (const k of [5, 8]) {
    merged[`deep-interleave${k}`] = has(interleave(deepAll).slice(0, k));
    merged[`deep-rrf${k}`] = has(fuse(deepAll).slice(0, k));
    // One turn per topic, so a topic with more queries takes no more slots.
    merged[`topic${k}`] = has(interleave([deepRaw, ...topics.map(fuse)]).slice(0, k));
  }
  return { merged, planned: plan.status === "ok", queries, lists, raw };
}

export type Result = Awaited<ReturnType<typeof measure>> & { row: Row; repeat: number };

/** Plans every row `repeats` times with Haiku (cached) and scores each plan. */
export async function evaluate(variant: Variant, rows: Row[], repeats: number): Promise<Result[]> {
  const jobs = rows.flatMap((row) => Array.from({ length: repeats }, (_, repeat) => ({ row, repeat })));
  const plans = await pool(jobs, 8, ({ row, repeat }) =>
    cached("plans", [variant.system, variant.user(row.prompt), repeat], () => ask("haiku", variant.user(row.prompt), variant.system)),
  );
  const results: Result[] = [];
  for (const [i, job] of jobs.entries()) results.push({ ...job, ...(await measure(job.row, plans[i]!)) });
  return results;
}
