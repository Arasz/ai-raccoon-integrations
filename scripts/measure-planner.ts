// Does the Haiku planner put the right ADR into the injected block more often than the raw prompt?
// Runs the shipped path (enrichPrompt: pipeline and merge) against a bank that holds the ADRs.
//   bun scripts/measure-planner.ts questions            writes planner-questions.json (Sonnet)
//   bun scripts/measure-planner.ts run <repeats>        needs RAC_BIN (the bank wrapper) and RAC_PROJECT
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enrichPrompt } from "../common/src/rag/enrich.ts";
import { DELEGATOR_PERSONA, PLANNER_ADDENDUM, buildPlannerUserPrompt, parsePlan } from "../common/src/rag/planner.ts";
import { RaccoonStdioClient, type SpawnPort } from "../common/src/rag/stdio-client.ts";

const ADR = process.env.ADR_DIR ?? join(import.meta.dir, "../../ai-raccoon/docs/adr");
const QUESTIONS = join(import.meta.dir, "planner-questions.json");
const files = readdirSync(ADR).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
const title = (f: string) => readFileSync(join(ADR, f), "utf8").split("\n").find((l) => l.startsWith("# "))!.slice(2);

async function ask(model: string, prompt: string, system?: string): Promise<string> {
  const args = ["claude", "-p", "--model", model, "--no-session-persistence", "--tools", "", "--disable-slash-commands", "--setting-sources", "", "--strict-mcp-config"];
  if (system) args.push("--system-prompt", system);
  const proc = Bun.spawn([...args, prompt], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  return await new Response(proc.stdout).text();
}

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]!);
    }
  }));
  return out;
}

if (process.argv[2] === "questions") {
  const sample = files.filter((_, i) => i % 2 === 0);
  const batches = Array.from({ length: Math.ceil(sample.length / 10) }, (_, i) => sample.slice(i * 10, i * 10 + 10));
  const answers = await pool(batches, 4, async (batch) => {
    const docs = batch.map((f) => `### ${f.slice(0, 4)}\n${readFileSync(join(ADR, f), "utf8").slice(0, 2500)}`).join("\n\n");
    const text = await ask("sonnet", `For each decision record below, write the question a developer would type to a coding agent when they need this decision but have never read it and do not know its title. One or two sentences, at least 8 words, everyday words, no record numbers, and do not reuse words from the title. Reply with one JSON object only, record number to question.\n\n${docs}`);
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, string>;
  });
  const questions = Object.fromEntries(Object.entries(Object.assign({}, ...answers) as Record<string, string>).sort());
  writeFileSync(QUESTIONS, `${JSON.stringify(questions, null, 2)}\n`);
  console.log(`${Object.keys(questions).length} questions for ${sample.length} records`);
  process.exit(0);
}

const repeats = Number(process.argv[3] ?? 3);
const questions = JSON.parse(readFileSync(QUESTIONS, "utf8")) as Record<string, string>;
const fileOf = (id: string) => files.find((f) => f.startsWith(`${id}-`))!;
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{5,}/g) ?? []);
const overlaps = (id: string) => [...words(questions[id]!)].filter((w) => words(title(fileOf(id))).has(w)).length;
const ids = Object.keys(questions);
type Row = { set: "single" | "two topics"; ids: string[]; prompt: string };
const rows: Row[] = ids.map((id) => ({ set: "single", ids: [id], prompt: questions[id]! }));
for (let i = 0; i < Math.floor(ids.length / 2); i++) {
  const pair = [ids[i]!, ids[i + Math.floor(ids.length / 2)]!];
  rows.push({ set: "two topics", ids: pair, prompt: `Two things before I change this. ${questions[pair[0]!]} Also: ${questions[pair[1]!]}` });
}

const spawnChild: SpawnPort = (bin) => {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  return { write: (l) => void p.stdin?.write(l), onStdout: (cb) => void p.stdout?.on("data", (c: Buffer) => cb(c.toString())), onExit: (cb) => void p.on("exit", cb), onError: (cb) => void p.on("error", cb), terminate: () => void p.kill(), isAlive: () => p.exitCode === null };
};
const client = new RaccoonStdioClient(process.env.RAC_BIN!, spawnChild, "measure");
await client.initialize();

/** `final`: every wanted record is in the injected block. `seen`: every one was returned by some search. */
async function measure(row: Row, plan: ReturnType<typeof parsePlan> | null) {
  const seen: string[] = [];
  const outcome = await enrichPrompt(
    { prompt: row.prompt, sessionId: "measure", cwd: "/" },
    {
      env: {},
      call: async (tool, args, ms) => {
        const text = await client.call(tool, args, ms);
        seen.push(text);
        return text;
      },
      readProjectId: () => process.env.RAC_PROJECT!,
      ...(plan?.status === "ok" ? { plan: async () => ({ status: "ok" as const, plan: plan.plan }) } : {}),
    },
  );
  const want = row.ids.map(fileOf);
  const paths = outcome.status === "enriched" ? outcome.entries.map((e) => e.path) : [];
  return {
    final: want.every((f) => paths.some((p) => p.endsWith(f))),
    seen: want.every((f) => seen.some((t) => t.includes(f))),
    skipped: outcome.status === "skipped" ? outcome.reason : null,
  };
}

const plans = await pool(rows.flatMap((row) => Array.from({ length: repeats }, () => row)), 8, async (row) =>
  parsePlan(await ask("haiku", buildPlannerUserPrompt(row.prompt), `${DELEGATOR_PERSONA}\n\n${PLANNER_ADDENDUM}`)),
);
type Measured = Awaited<ReturnType<typeof measure>>;
const results: (Row & { overlap: number; raw: Measured; planned: Measured[]; unplanned: number })[] = [];
for (const [i, row] of rows.entries()) {
  const raw = await measure(row, null);
  const planned: Measured[] = [];
  for (let r = 0; r < repeats; r++) planned.push(await measure(row, plans[i * repeats + r]!));
  results.push({ ...row, overlap: Math.max(...row.ids.map(overlaps)), raw, planned, unplanned: plans.slice(i * repeats, (i + 1) * repeats).filter((p) => p.status !== "ok").length });
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const groups: [string, (r: (typeof results)[number]) => boolean][] = [
  ["single, no title word", (r) => r.set === "single" && r.overlap === 0],
  ["single, shares a title word", (r) => r.set === "single" && r.overlap > 0],
  ["two topics", (r) => r.set === "two topics"],
];
console.log("set | N | raw in block | planned in block | planned seen by a search | planned wins/losses vs raw");
for (const [name, match] of groups) {
  const g = results.filter(match);
  const majority = (r: (typeof g)[number]) => sum(r.planned.map((p) => +p.final)) * 2 > repeats;
  console.log([name, g.length, pct(sum(g.map((r) => +r.raw.final)), g.length), pct(sum(g.flatMap((r) => r.planned.map((p) => +p.final))), g.length * repeats), pct(sum(g.flatMap((r) => r.planned.map((p) => +p.seen))), g.length * repeats), `${g.filter((r) => majority(r) && !r.raw.final).length}/${g.filter((r) => !majority(r) && r.raw.final).length}`].join(" | "));
}
console.log(`repeats=${repeats} unplanned=${sum(results.map((r) => r.unplanned))}/${rows.length * repeats} skipped=${results.flatMap((r) => [r.raw, ...r.planned]).filter((m) => m.skipped).length}`);
writeFileSync(process.env.RESULTS ?? "planner-results.json", JSON.stringify(results));
process.exit(0);
