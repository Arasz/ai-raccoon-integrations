import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodePlan, planKey } from "../common/src/rag/plan-file.ts";

const HOOKS = join(import.meta.dir, "..", "harness", "claude", "rag", "hooks");
const HITS = JSON.stringify({
	data: { results: [{ hash: "h1", ranking: 1, path: "/p/docs/a.md", snippet: "retry limit decision" }], code: [] },
});
const PROMPT = "why does the sync retry loop give up after three attempts in the cloud path";

let dir: string;
let fakeBin: string;
let project: string;
let queryLog: string;

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "rag-handoff-"));
	project = join(dir, "proj");
	mkdirSync(join(project, ".ai-badger"), { recursive: true });
	writeFileSync(join(project, ".ai-badger", "project-id"), "proj-1\n");
	queryLog = join(dir, "queries.log");
	fakeBin = join(dir, "fake-racmem.ts");
	writeFileSync(
		fakeBin,
		`#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const hits = ${JSON.stringify(HITS)};
let buf = "";
process.stdin.on("data", (c) => {
  buf += c.toString();
  for (;;) {
    const i = buf.indexOf("\\n"); if (i < 0) break;
    const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (msg.id === undefined) continue;
    const call = msg.method === "tools/call";
    if (call) appendFileSync(${JSON.stringify(queryLog)}, JSON.stringify(msg.params.arguments.query) + "\\n");
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: call ? { content: [{ type: "text", text: hits }] } : {} }) + "\\n");
  }
});
`,
	);
	chmodSync(fakeBin, 0o755);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function freshData(name: string): string {
	const data = join(dir, name);
	mkdirSync(data, { recursive: true });
	return data;
}

function queries(): string[] {
	return existsSync(queryLog) ? readFileSync(queryLog, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string) : [];
}

async function runHook(script: string, stdin: object, data: string | null): Promise<{ code: number; out: string }> {
	const proc = Bun.spawn(["bun", join(HOOKS, script)], {
		stdin: new Blob([JSON.stringify(stdin)]),
		stdout: "pipe",
		stderr: "pipe",
		env: { PATH: process.env["PATH"] ?? "", HOME: dir, RACMEM_RAG_BIN: fakeBin, ...(data ? { CLAUDE_PLUGIN_DATA: data } : {}) },
	});
	const out = await new Response(proc.stdout).text();
	return { code: await proc.exited, out };
}

function writePlan(data: string, session: string, queriesToRun: string[]): string {
	const file = join(data, "plans", `${planKey(session, PROMPT)}.json`);
	mkdirSync(join(data, "plans"), { recursive: true });
	writeFileSync(file, encodePlan({ concepts: [{ name: "c", queries: queriesToRun }] }));
	return file;
}

describe("plan handoff from the mod", () => {
	test("a plan file sets the searched queries and is consumed", async () => {
		const data = freshData("d1");
		const file = writePlan(data, "s-plan", ["planned one", "planned two"]);
		const before = queries().length;
		const { code, out } = await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-plan", cwd: project }, data);
		expect(code).toBe(0);
		expect(out).toContain("additionalContext");
		expect(queries().slice(before)).toEqual([PROMPT, "planned one", "planned two"]);
		expect(existsSync(file)).toBe(false);
		const record = JSON.parse(readFileSync(join(data, "injected", "s-plan.jsonl"), "utf8").trim()) as { pipeline: string; queries: string[] };
		expect(record.queries).toEqual(["planned one", "planned two"]);
		expect(record.pipeline).toBe("ok");
	});

	test("with no plan file (mods blocked) the hook searches once with the prompt and does not wait", async () => {
		const data = freshData("d2");
		const before = queries().length;
		const started = Date.now();
		const { code, out } = await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-none", cwd: project }, data);
		expect(code).toBe(0);
		expect(out).toContain("additionalContext");
		expect(queries().slice(before)).toEqual([PROMPT]);
		expect(Date.now() - started).toBeLessThan(5000);
	});

	test("a garbage plan file is ignored and removed", async () => {
		const data = freshData("d3");
		const file = join(data, "plans", `${planKey("s-bad", PROMPT)}.json`);
		mkdirSync(join(data, "plans"), { recursive: true });
		writeFileSync(file, "{not a plan");
		const before = queries().length;
		const { out } = await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-bad", cwd: project }, data);
		expect(out).toContain("additionalContext");
		expect(queries().slice(before)).toEqual([PROMPT]);
		expect(existsSync(file)).toBe(false);
	});

	test("a plan for another prompt is not used", async () => {
		const data = freshData("d4");
		const other = join(data, "plans", `${planKey("s-other", "a different prompt entirely here")}.json`);
		mkdirSync(join(data, "plans"), { recursive: true });
		writeFileSync(other, encodePlan({ concepts: [{ name: "c", queries: ["wrong one"] }] }));
		const before = queries().length;
		await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-other", cwd: project }, data);
		expect(queries().slice(before)).toEqual([PROMPT]);
		expect(existsSync(other)).toBe(true);
	});

	test("no plugin data folder still injects", async () => {
		const { out } = await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-nodata", cwd: project }, null);
		expect(out).toContain("additionalContext");
	});
});

describe("injected log and the Stop hook", () => {
	test("the hook logs what it injected, the Stop hook counts the use", async () => {
		const data = freshData("d5");
		await runHook("prompt-context.ts", { prompt: PROMPT, session_id: "s-used", cwd: project }, data);
		const log = join(data, "injected", "s-used.jsonl");
		expect(existsSync(log)).toBe(true);
		const record = JSON.parse(readFileSync(log, "utf8").trim().split("\n")[0]!) as { ts: number; entries: { hash: string; path: string }[] };
		expect(record.entries).toEqual([{ hash: "h1", path: "/p/docs/a.md" }]);

		const transcript = join(dir, "transcript.jsonl");
		writeFileSync(
			transcript,
			`${JSON.stringify({
				type: "assistant",
				timestamp: new Date(record.ts + 1000).toISOString(),
				message: { role: "assistant", content: [{ type: "tool_use", name: "Read", input: { file_path: "/p/docs/a.md" } }] },
			})}\n`,
		);
		const stop = await runHook("stop-used.ts", { session_id: "s-used", transcript_path: transcript }, data);
		expect(stop.code).toBe(0);
		const used = JSON.parse(readFileSync(join(data, "used", "s-used.json"), "utf8")) as { injected: number; used: number; weak: number };
		expect(used).toMatchObject({ injected: 1, used: 1, weak: 0 });
	});

	test("the Stop hook with no injected log writes nothing and exits 0", async () => {
		const data = freshData("d6");
		const { code, out } = await runHook("stop-used.ts", { session_id: "s-empty", transcript_path: join(dir, "missing.jsonl") }, data);
		expect(code).toBe(0);
		expect(out).toBe("");
		expect(existsSync(join(data, "used", "s-empty.json"))).toBe(false);
	});
});
