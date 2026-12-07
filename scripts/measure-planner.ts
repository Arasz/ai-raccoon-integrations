// Does the Haiku planner put the right ADR into the injected block more often than the raw prompt?
// Runs the shipped path (enrichPrompt: pipeline and merge) against a bank that holds the ADRs.
//   bun scripts/measure-planner.ts questions [0|1|terse|review] writes $QUESTIONS from even, odd or all records (Sonnet)
//   bun scripts/measure-planner.ts run <repeats>        needs RAC_BIN (the bank wrapper) and RAC_PROJECT
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enrichPrompt } from "../common/src/rag/enrich.ts";
import { PLANNER_SYSTEM, buildPlannerUserPrompt, parsePlan } from "../common/src/rag/planner.ts";
import { ADR, ask, fileOf, files, loadRows, openBank, pool, type Row } from "./planner-bench.ts";

const QUESTIONS = process.env.QUESTIONS ?? join(import.meta.dir, "planner-questions.json");

if (process.argv[2] === "questions") {
  const terse = process.argv[3] === "terse";
  const review = process.argv[3] === "review";
  const sample = terse || review ? files : files.filter((_, i) => i % 2 === Number(process.argv[3] ?? 0));
  const batches = Array.from({ length: Math.ceil(sample.length / 10) }, (_, i) => sample.slice(i * 10, i * 10 + 10));
  const answers = await pool(batches, 4, async (batch) => {
    const docs = batch.map((f) => `### ${f.slice(0, 4)}\n${readFileSync(join(ADR, f), "utf8").slice(0, 2500)}`).join("\n\n");
    const text = await ask("sonnet", `${review ? "For each decision record below, write the comment a reviewer would leave on a pull request that goes against or ignores this decision, asking the agent to check how the project wants it done. The reviewer does not know a record exists. One to three sentences, no record numbers, and do not reuse words from the title." : terse ? "For each decision record below, write the hurried chat message a developer would send a coding agent when they hit the problem this decision settles and do not know a decision exists. Casual, starts from what they are doing or what broke, 10 to 30 words, no record numbers, and do not reuse words from the title." : "For each decision record below, write the question a developer would type to a coding agent when they need this decision but have never read it and do not know its title. One or two sentences, at least 8 words, everyday words, no record numbers, and do not reuse words from the title."} Reply with one JSON object only, record number to question.\n\n${docs}`);
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, string>;
  });
  const questions = Object.fromEntries(Object.entries(Object.assign({}, ...answers) as Record<string, string>).sort());
  writeFileSync(QUESTIONS, `${JSON.stringify(questions, null, 2)}\n`);
  console.log(`${Object.keys(questions).length} questions for ${sample.length} records`);
  process.exit(0);
}

const repeats = Number(process.argv[3] ?? 3);
const rows = loadRows(QUESTIONS);
const client = await openBank();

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
  parsePlan(await ask("haiku", buildPlannerUserPrompt(row.prompt), PLANNER_SYSTEM)),
);
type Measured = Awaited<ReturnType<typeof measure>>;
const results: (Row & { raw: Measured; planned: Measured[]; unplanned: number })[] = [];
for (const [i, row] of rows.entries()) {
  const raw = await measure(row, null);
  const planned: Measured[] = [];
  for (let r = 0; r < repeats; r++) planned.push(await measure(row, plans[i * repeats + r]!));
  results.push({ ...row, raw, planned, unplanned: plans.slice(i * repeats, (i + 1) * repeats).filter((p) => p.status !== "ok").length });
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
