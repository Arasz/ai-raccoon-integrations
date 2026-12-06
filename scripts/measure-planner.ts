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
const pick = files.filter((_, i) => i % Math.floor(files.length / 14) === 3).slice(0, 14);
const rows: { f: string; q: string }[] = pick.map((f) => {
  const title = readFileSync(join(ADR, f), "utf8").split("\n").find((l) => l.startsWith("# "))?.replace(/^#\s*(ADR[- ]?\d+[:.]?\s*)?/i, "") ?? f;
  return { f, q: `Why did we decide: ${title}? What was the reasoning and what does it change in the code?` };
});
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
let raw = 0, planned = 0, n = 0;
const lines: string[] = [];
for (const r of rows) {
  const rawHits = await search(r.q);
  const qs = await haiku(r.q);
  const union: string[] = [];
  for (const q of qs.slice(0, 4)) for (const h of await search(q)) if (!union.includes(h)) union.push(h);
  const hit = (hs: string[]) => hs.some((h) => h.endsWith(r.f));
  const a = hit(rawHits), b = hit(union);
  n++; raw += +a; planned += +b;
  lines.push(`${r.f.slice(0, 50).padEnd(50)} raw=${a ? 1 : 0} haiku=${b ? 1 : 0} queries=${qs.length}`);
  console.log(lines.at(-1));
}
console.log(`N=${n} raw@5=${raw} haiku-union=${planned}`);
process.exit(0);
