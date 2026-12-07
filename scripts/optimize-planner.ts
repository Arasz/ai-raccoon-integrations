// Text-space optimisation of the planner prompt: a strong model edits it, a held-out gate decides.
//   bun scripts/optimize-planner.ts <train.json> <gate.json> <variant> <merge rule> <steps>
// Needs RAC_BIN, RAC_PROJECT, ADR_DIR and CACHE_DIR. Writes $CACHE_DIR/best-prompt.txt and optimize-log.json
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ADR, ask, fileOf, loadRows } from "./planner-bench.ts";
import { CACHE, evaluate, type Result } from "./planner-eval.ts";
import { accepts } from "./planner-gate.ts";
import { VARIANTS, type Variant } from "./planner-variants.ts";

const [trainPath, gatePath, start, rule, stepsArg] = process.argv.slice(2);
const REPEATS = 2;
const EDITS_PER_STEP = 3;
const FAILURES = 8;
const SUCCESSES = 4;
/** REWRITE=1 replaces the whole instructions each step instead of editing lines. */
const REWRITE = process.env.REWRITE === "1";
const RULES = `Rules must be general: never name a topic, product or document from the cases. The reply of the small model must stay the JSON object described from "Output only" onward; do not write that part.`;
const EDIT_ASK = `Find what the failures share. Propose at most ${EDITS_PER_STEP} small edits. ${RULES}
Reply with one JSON object only: {"why":"<one sentence>","edits":[{"op":"add","new":"<line>"},{"op":"replace","old":"<exact text>","new":"<text>"},{"op":"delete","old":"<exact text>"}]}`;
const REWRITE_ASK = `Do not polish the current wording. Choose a materially different strategy for writing the queries (what each query looks like, how many, how topics are split) that addresses what the failures share, and write the complete new instructions. At most 6 queries in total. ${RULES}
Reply with one JSON object only: {"why":"<one sentence naming the strategy>","instructions":"<the full new instructions>"}`;

const train = loadRows(trainPath!);
const gate = loadRows(gatePath!);
const user = VARIANTS[start!]!.user;
const variant = (system: string): Variant => ({ system, user });

/** One score per row: the share of wanted documents in the block, averaged over repeats. */
const perRow = (results: Result[]) =>
  Array.from({ length: results.length / REPEATS }, (_, i) => results.slice(i * REPEATS, (i + 1) * REPEATS).reduce((a, r) => a + r.merged[rule!]!, 0) / REPEATS);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

const titleOf = (file: string) => {
  try {
    return readFileSync(join(ADR, file), "utf8").split("\n").find((l) => l.startsWith("# "))?.slice(2) ?? file;
  } catch {
    return file;
  }
};
const describe = (r: Result) =>
  JSON.stringify({
    request: r.row.prompt,
    wanted: r.row.ids.map((id) => titleOf(fileOf(id))),
    searches: r.queries.map((query, i) => ({ query, top: (r.lists[i] ?? []).slice(0, 3).map(titleOf) })),
  });

/** A different window of the pool each step, so one batch does not steer every edit. */
const batch = (pool: Result[], size: number, step: number) =>
  Array.from({ length: Math.min(size, pool.length) }, (_, i) => pool[(step * size + i * 7) % pool.length]!);

type Edit = { op: "add" | "replace" | "delete"; old?: string; new?: string };

/** Applies exact-match edits; the output-shape tail of the prompt cannot be touched. */
function apply(prompt: string, edits: Edit[]): string {
  const cut = prompt.indexOf("Output only");
  let body = prompt.slice(0, cut);
  const tail = prompt.slice(cut);
  for (const e of edits.slice(0, EDITS_PER_STEP)) {
    if (e.op === "add" && e.new) body = `${body.trimEnd()}\n${e.new}\n\n`;
    else if (e.old && body.includes(e.old)) body = body.replace(e.old, e.op === "delete" ? "" : (e.new ?? ""));
  }
  return body + tail;
}

let best = VARIANTS[start!]!.system;
if (!best.includes("Output only")) throw new Error("the start prompt needs an 'Output only' tail");
let bestGate = perRow(await evaluate(variant(best), gate, REPEATS));
const log: unknown[] = [{ step: 0, gate: mean(bestGate), prompt: best }];
const rejected: string[] = [];
console.log(`start ${start} on ${rule}: gate ${mean(bestGate).toFixed(3)}`);

for (let step = 0; step < Number(stepsArg); step++) {
  const results = await evaluate(variant(best), train, REPEATS);
  const failures = batch(results.filter((r) => r.merged[rule!]! < 1), FAILURES, step);
  const successes = batch(results.filter((r) => r.merged[rule!]! === 1), SUCCESSES, step);
  const reply = await ask(
    "opus",
    `You improve the instructions of a small model that turns a developer's request into search queries for a project memory bank (hybrid keyword and embedding search). The real bank holds notes, decision records, docs and code of any software project.

CURRENT INSTRUCTIONS:
<<<
${best}
>>>

FAILED CASES (a wanted document did not reach the results):
${failures.map(describe).join("\n")}

CASES THAT WORKED (do not break these):
${successes.map(describe).join("\n")}

EDITS ALREADY TRIED AND REJECTED (do not repeat them):
${rejected.join("\n") || "none"}

${REWRITE ? REWRITE_ASK : EDIT_ASK}`,
  );
  let proposal: { why: string; edits?: Edit[]; instructions?: string };
  try {
    proposal = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
  } catch {
    console.log(`step ${step + 1}: unreadable proposal`);
    continue;
  }
  const tail = best.slice(best.indexOf("Output only"));
  const candidate = proposal.instructions ? `${proposal.instructions.trim()}\n\n${tail}` : apply(best, proposal.edits ?? []);
  if (candidate === best) {
    console.log(`step ${step + 1}: no edit applied`);
    continue;
  }
  const candidateGate = perRow(await evaluate(variant(candidate), gate, REPEATS));
  const kept = accepts(bestGate, candidateGate);
  console.log(`step ${step + 1}: train ${mean(perRow(results)).toFixed(3)}, gate ${mean(bestGate).toFixed(3)} to ${mean(candidateGate).toFixed(3)}, ${kept ? "kept" : "rejected"}: ${proposal.why}`);
  log.push({ step: step + 1, gate: mean(candidateGate), kept, ...proposal, prompt: candidate });
  if (kept) {
    best = candidate;
    bestGate = candidateGate;
  } else {
    rejected.push(JSON.stringify({ edits: proposal.edits, strategy: proposal.instructions ? proposal.why : undefined, gateChange: +(mean(candidateGate) - mean(bestGate)).toFixed(3) }));
  }
  writeFileSync(join(CACHE, `optimize-log${REWRITE ? "-rewrite" : ""}.json`), JSON.stringify(log, null, 2));
  writeFileSync(join(CACHE, `best-prompt${REWRITE ? "-rewrite" : ""}.txt`), best);
}
process.exit(0);
