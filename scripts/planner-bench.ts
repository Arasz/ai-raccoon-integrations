// Shared parts of the planner benchmarks: ADR corpus, question rows, model call, bank client.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RacmemStdioClient, type SpawnPort } from "../common/src/rag/stdio-client.ts";

export const ADR = process.env.ADR_DIR ?? join(import.meta.dir, "../../ai-raccoon", "docs/adr");
export const files = readdirSync(ADR).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
export const fileOf = (id: string) => files.find((f) => f.startsWith(`${id}-`))!;
const title = (f: string) => readFileSync(join(ADR, f), "utf8").split("\n").find((l) => l.startsWith("# "))!.slice(2);
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{5,}/g) ?? []);

export type Row = { set: "single" | "two topics"; ids: string[]; prompt: string; overlap: number };

export function loadRows(path: string): Row[] {
  const questions = JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;
  const overlap = (id: string) => [...words(questions[id]!)].filter((w) => words(title(fileOf(id))).has(w)).length;
  const ids = Object.keys(questions);
  const rows: Row[] = ids.map((id) => ({ set: "single", ids: [id], prompt: questions[id]!, overlap: overlap(id) }));
  const half = Math.floor(ids.length / 2);
  for (let i = 0; i < half; i++) {
    const pair = [ids[i]!, ids[i + half]!];
    rows.push({ set: "two topics", ids: pair, prompt: `Two things before I change this. ${questions[pair[0]!]} Also: ${questions[pair[1]!]}`, overlap: Math.max(...pair.map(overlap)) });
  }
  return rows;
}

export async function ask(model: string, prompt: string, system?: string): Promise<string> {
  const args = ["claude", "-p", "--model", model, "--no-session-persistence", "--tools", "", "--disable-slash-commands", "--setting-sources", "", "--strict-mcp-config"];
  if (system) args.push("--system-prompt", system);
  const proc = Bun.spawn([...args, prompt], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  return await new Response(proc.stdout).text();
}

export async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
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

const spawnChild: SpawnPort = (bin) => {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  return { write: (l) => void p.stdin?.write(l), onStdout: (cb) => void p.stdout?.on("data", (c: Buffer) => cb(c.toString())), onExit: (cb) => void p.on("exit", cb), onError: (cb) => void p.on("error", cb), terminate: () => void p.kill(), isAlive: () => p.exitCode === null };
};

export async function openBank(): Promise<RacmemStdioClient> {
  const client = new RacmemStdioClient(process.env.RAC_BIN!, spawnChild, "measure");
  await client.initialize();
  return client;
}
