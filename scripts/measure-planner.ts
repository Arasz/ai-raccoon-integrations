import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { RaccoonStdioClient, type SpawnPort } from "../common/src/rag/stdio-client.ts";
import { DELEGATOR_PERSONA, PLANNER_ADDENDUM, buildPlannerUserPrompt, parsePlan } from "../common/src/rag/planner.ts";

const spawnChild: SpawnPort = (bin) => {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  return { write: (l) => void p.stdin?.write(l), onStdout: (cb) => void p.stdout?.on("data", (c: Buffer) => cb(c.toString())), onExit: (cb) => void p.on("exit", cb), onError: (cb) => void p.on("error", cb), terminate: () => void p.kill(), isAlive: () => p.exitCode === null };
};
const bin = ["ai-raccoon", "racmem"].map((n) => Bun.which(n) ?? (existsSync(join(homedir(), ".dotnet/tools", n)) ? join(homedir(), ".dotnet/tools", n) : "")).find(Boolean)!;
const client = new RaccoonStdioClient(bin, spawnChild, "measure");
await client.initialize();
const ADR = "/Users/arasz/RiderProjects/ai-raccoon/docs/adr";
const files = readdirSync(ADR).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
// Modes: `titles` (question made from the ADR title), `paraphrase` (no title words), `pairs` (two paraphrases in one prompt).
const mode = process.argv[2] ?? "titles";
if (!["titles", "paraphrase", "pairs"].includes(mode)) throw new Error(`unknown mode: ${mode}`);
const questions: Record<string, string> = JSON.parse(readFileSync(join(import.meta.dir, "planner-questions.json"), "utf8"));
// The fixed set keeps runs comparable when the ADR count grows.
const pick = Object.keys(questions).map((id) => {
  const file = files.find((f) => f.startsWith(`${id}-`));
  if (!file) throw new Error(`no ADR ${id}`);
  return { id, file };
});
const titled = ({ file }: { file: string }) => {
  const title = readFileSync(join(ADR, file), "utf8").split("\n").find((l) => l.startsWith("# "))?.replace(/^#\s*(ADR[- ]?\d+[:.]?\s*)?/i, "") ?? file;
  return `Why did we decide: ${title}? What was the reasoning and what does it change in the code?`;
};
const rows: { want: string[]; q: string }[] =
  mode === "pairs"
    ? pick.slice(0, pick.length / 2).map((a, i) => {
        const b = pick[i + pick.length / 2]!;
        return { want: [a.file, b.file], q: `Two things before I change this. ${questions[a.id]} Also: ${questions[b.id]}` };
      })
    : pick.map((r) => ({ want: [r.file], q: mode === "titles" ? titled(r) : questions[r.id]! }));
const hitsOf = (text: unknown): string[] => {
  try { const d = JSON.parse(String(text)); const r = d.data?.results ?? d.results ?? []; return r.map((x: any) => String(x.path ?? x.sourceFile ?? "")); } catch { return []; }
};
async function search(query: string): Promise<string[]> {
  const res: any = await client.call("query", { projectId: "ai-raccoon", sessionId: "measure", query, limit: 5 }, 20000);
  return hitsOf(typeof res === "string" ? res : JSON.stringify(res?.content?.[0]?.text !== undefined ? res.content[0].text : res));
}
async function haiku(prompt: string): Promise<string[]> {
  const proc = Bun.spawn(["claude", "-p", "--model", "haiku", "--no-session-persistence", "--tools", "", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", `${DELEGATOR_PERSONA}\n\n${PLANNER_ADDENDUM}`, buildPlannerUserPrompt(prompt)], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const out = await new Response(proc.stdout).text();
  const plan = parsePlan(out);
  return plan.status === "ok" ? plan.plan.concepts.flatMap((c) => c.queries) : [];
}
/** The first five distinct results, taking one from each list in turn. */
function topFive(lists: string[][]): string[] {
  const out: string[] = [];
  for (let rank = 0; rank < 5; rank++)
    for (const list of lists) {
      const h = list[rank];
      if (h !== undefined && !out.includes(h) && out.length < 5) out.push(h);
    }
  return out;
}
let raw = 0, merged = 0, union = 0, n = 0, unplanned = 0;
for (const r of rows) {
  const rawHits = await search(r.q);
  const qs = await haiku(r.q);
  if (qs.length === 0) unplanned++;
  const lists: string[][] = [];
  for (const q of qs.slice(0, 4)) lists.push(await search(q));
  // A hit needs every wanted ADR in the result set.
  const hit = (hs: string[]) => r.want.every((f) => hs.some((h) => h.endsWith(f)));
  const a = hit(rawHits), m = hit(topFive(lists)), u = hit(lists.flat());
  n++; raw += +a; merged += +m; union += +u;
  console.log(`${r.want.map((f) => f.slice(0, 4)).join("+").padEnd(10)} raw=${+a} haiku@5=${+m} haiku-union=${+u} queries=${qs.length}`);
}
console.log(`mode=${mode} N=${n} raw@5=${raw} haiku@5=${merged} haiku-union=${union} unplanned=${unplanned}`);
process.exit(0);
