import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(import.meta.dir, "..", "harness", "claude", "rag", "hooks", "prompt-context.ts");
const HITS = JSON.stringify({
	data: { results: [{ hash: "h1", ranking: 1, path: "/p/docs/a.md", snippet: "retry limit decision" }], code: [] },
});

let dir: string;
let fakeBin: string;
let project: string;

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "rag-hook-"));
	project = join(dir, "proj");
	mkdirSync(join(project, ".ai-badger"), { recursive: true });
	writeFileSync(join(project, ".ai-badger", "project-id"), "proj-1\n");
	fakeBin = join(dir, "fake-raccoon.ts");
	writeFileSync(
		fakeBin,
		`#!/usr/bin/env bun
const hits = ${JSON.stringify(HITS)};
let buf = "";
process.stdin.on("data", (c) => {
  buf += c.toString();
  for (;;) {
    const i = buf.indexOf("\\n"); if (i < 0) break;
    const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (msg.id === undefined) continue;
    const text = msg.method === "tools/call" ? hits : "{}";
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: msg.method === "tools/call" ? { content: [{ type: "text", text }] } : {} }) + "\\n");
  }
});
`,
	);
	chmodSync(fakeBin, 0o755);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function run(stdin: object | string, env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
	const proc = Bun.spawn(["bun", HOOK], {
		stdin: new Blob([typeof stdin === "string" ? stdin : JSON.stringify(stdin)]),
		stdout: "pipe",
		stderr: "pipe",
		env: { PATH: process.env["PATH"] ?? "", HOME: dir, RACCOON_RAG_BIN: fakeBin, ...env },
	});
	const out = await new Response(proc.stdout).text();
	return { code: await proc.exited, out };
}

const PROMPT = "why does the sync retry loop give up after three attempts in the cloud path";

describe("prompt-context hook", () => {
	test("prints additionalContext for a substantial prompt", async () => {
		const { code, out } = await run({ prompt: PROMPT, session_id: "s1", cwd: project });
		expect(code).toBe(0);
		const body = JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
		expect(body.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
		expect(body.hookSpecificOutput.additionalContext).toContain("retry limit decision");
	});

	test("stays silent for a slash command", async () => {
		const { code, out } = await run({ prompt: "/compact", session_id: "s1", cwd: project });
		expect(code).toBe(0);
		expect(out).toBe("");
	});

	test("RACCOON_RAG=0 turns it off", async () => {
		const { out } = await run({ prompt: PROMPT, session_id: "s1", cwd: project }, { RACCOON_RAG: "0" });
		expect(out).toBe("");
	});

	test("garbage on stdin and a missing binary both exit 0 silently", async () => {
		expect(await run("not json")).toEqual({ code: 0, out: "" });
		const missing = await run({ prompt: PROMPT, session_id: "s1", cwd: project }, { RACCOON_RAG_BIN: join(dir, "nope") });
		expect(missing).toEqual({ code: 0, out: "" });
	});
});
