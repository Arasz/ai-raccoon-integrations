// Compares planner prompts and merge rules.
//   bun scripts/tune-planner.ts <questions.json> <repeats> <variant,...>
// Needs RAC_BIN, RAC_PROJECT, ADR_DIR and CACHE_DIR. Writes $CACHE_DIR/<questions>.<variant>.json
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { loadRows, type Row } from "./planner-bench.ts";
import { CACHE, evaluate } from "./planner-eval.ts";
import { VARIANTS } from "./planner-variants.ts";

const [questions, repeatsArg, variantsArg] = process.argv.slice(2);
const repeats = Number(repeatsArg);
const names = variantsArg!.split(",");

const rows = loadRows(questions!);
const groups: [string, (r: Row) => boolean][] = [
  ["single, no title word", (r) => r.set === "single" && r.overlap === 0],
  ["single, shares a title word", (r) => r.set === "single" && r.overlap > 0],
  ["two topics", (r) => r.set === "two topics"],
  ["all", () => true],
];

for (const name of names) {
  const variant = VARIANTS[name]!;
  const results = await evaluate(variant, rows, repeats);
  writeFileSync(join(CACHE, `${basename(questions!, ".json")}.${name}.json`), JSON.stringify(results));

  const keys = Object.keys(results[0]!.merged);
  console.log(`\nvariant ${name}: unplanned ${results.filter((r) => !r.planned).length}/${results.length}, queries per plan ${(results.reduce((a, r) => a + r.queries.length, 0) / results.length).toFixed(1)}`);
  console.log(["set", "N", ...keys].join(" | "));
  for (const [label, match] of groups) {
    const g = results.filter((r) => match(r.row));
    console.log([label, g.length / repeats, ...keys.map((k) => `${Math.round((100 * g.filter((r) => r.merged[k] === 1).length) / g.length)}%`)].join(" | "));
  }
}
process.exit(0);
