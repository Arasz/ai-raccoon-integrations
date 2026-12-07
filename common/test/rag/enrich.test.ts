import { describe, expect, test } from "bun:test";
import { enrichPrompt, findProjectId, type EnrichPorts } from "../../src/rag/enrich.ts";

const HITS = JSON.stringify({
	data: {
		results: [{ hash: "aaa", ranking: 1, path: "/p/docs/a.md", snippet: "alpha decision about retries" }],
		code: [{ hash: "bbb", ranking: 1, path: "/p/src/b.ts", snippet: "function retry()" }],
	},
});

function ports(over: Partial<EnrichPorts> = {}): EnrichPorts & { calls: { tool: string; args: Record<string, unknown> }[] } {
	const calls: { tool: string; args: Record<string, unknown> }[] = [];
	return {
		calls,
		env: {},
		readProjectId: () => "proj-1",
		call: async (tool, args) => {
			calls.push({ tool, args });
			return HITS;
		},
		...over,
	};
}

const LONG = "why does the sync retry loop give up after three attempts in the cloud path";

describe("enrichPrompt", () => {
	test("returns a memory block with the hashes for an enrichable prompt", async () => {
		const p = ports();
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p);
		expect(out.status).toBe("enriched");
		if (out.status !== "enriched") return;
		expect(out.context).toContain("alpha decision about retries");
		expect(out.context).toContain("/p/src/b.ts");
		expect(out.hashes).toEqual(["aaa", "bbb"]);
		expect(p.calls[0]).toMatchObject({ tool: "query", args: { projectId: "proj-1", sessionId: "s1" } });
	});

	test("without a registry the outcome names the fallback path and the one query", async () => {
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, ports());
		if (out.status !== "enriched") throw new Error("expected enriched");
		expect(out.pipeline).toBe("no-model");
		expect(out.queries).toEqual([]);
	});

	test("a planner and a scorer give pipeline ok and the planned queries", async () => {
		const registry = {
			find: () => ({ id: "m" }),
			complete: async () => ({ content: [{ type: "text", text: JSON.stringify({ concepts: [{ name: "c", queries: ["retry loop attempts", "cloud sync give up"] }] }) }] }),
		};
		const p = ports({ registry, model: { id: "m" }, env: { OPENROUTER_API_KEY: "k", RACMEM_RAG_JEV_ENDPOINT: "http://127.0.0.1:9/none" } });
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p);
		if (out.status !== "enriched") throw new Error("expected enriched");
		expect(out.pipeline).toBe("ok");
		expect(out.queries).toEqual(["retry loop attempts", "cloud sync give up"]);
		expect(p.calls.map((c) => c.args["query"])).toEqual([LONG, "retry loop attempts", "cloud sync give up"]);
	});

	test("a plan from the caller replaces the planner call and sets the queries", async () => {
		const p = ports({
			plan: async () => ({ status: "ok", plan: { concepts: [{ name: "c", queries: ["from the mod one", "from the mod two"] }] } }),
			env: { OPENROUTER_API_KEY: "k", RACMEM_RAG_JEV_ENDPOINT: "http://127.0.0.1:9/none" },
		});
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p);
		if (out.status !== "enriched") throw new Error("expected enriched");
		expect(out.queries).toEqual(["from the mod one", "from the mod two"]);
		expect(p.calls.map((c) => c.args["query"])).toEqual([LONG, "from the mod one", "from the mod two"]);
	});

	test("the outcome pairs each injected hash with its path", async () => {
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, ports());
		if (out.status !== "enriched") throw new Error("expected enriched");
		expect(out.entries).toEqual([
			{ hash: "aaa", path: "/p/docs/a.md" },
			{ hash: "bbb", path: "/p/src/b.ts" },
		]);
	});

	test("a slash command, a short prompt and a control word never search", async () => {
		for (const prompt of ["/compact", "yes", "ok thanks"]) {
			const p = ports();
			const out = await enrichPrompt({ prompt, sessionId: "s1", cwd: "/p" }, p);
			expect(out.status).toBe("skipped");
			expect(p.calls).toHaveLength(0);
		}
	});

	test("an injected memory block is not enriched again", async () => {
		const p = ports();
		const out = await enrichPrompt({ prompt: `Memory context (racmem query, snippets — query: x):\n${LONG}`, sessionId: "s1", cwd: "/p" }, p);
		expect(out.status).toBe("skipped");
		expect(p.calls).toHaveLength(0);
	});

	test("no project id or no session id skips without a search", async () => {
		const a = ports({ readProjectId: () => null });
		expect((await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, a)).status).toBe("skipped");
		const b = ports();
		expect((await enrichPrompt({ prompt: LONG, sessionId: "", cwd: "/p" }, b)).status).toBe("skipped");
		expect(a.calls.length + b.calls.length).toBe(0);
	});

	test("RACMEM_RAG=0 and the legacy AI_BADGER-free off switch turn it off", async () => {
		const p = ports({ env: { RACMEM_RAG: "0" } });
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p);
		expect(out).toMatchObject({ status: "skipped", reason: "disabled" });
		expect(p.calls).toHaveLength(0);
	});

	test("a failing bank skips and never throws", async () => {
		const p = ports({
			call: async () => {
				throw new Error("bank down");
			},
		});
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p);
		expect(out).toMatchObject({ status: "skipped" });
	});

	test("no hits skips", async () => {
		const p = ports({ call: async () => JSON.stringify({ data: { results: [], code: [] } }) });
		expect(await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p)).toMatchObject({ status: "skipped", reason: "no-hits" });
	});

	test("garbage from the bank skips instead of throwing", async () => {
		const p = ports({ call: async () => "not json" });
		expect((await enrichPrompt({ prompt: LONG, sessionId: "s1", cwd: "/p" }, p)).status).toBe("skipped");
	});
});

describe("findProjectId", () => {
	test("AI_BADGER_PROJECT_ID wins", () => {
		expect(findProjectId("/a/b", { AI_BADGER_PROJECT_ID: "x" }, () => null)).toBe("x");
	});

	test("the nearest .ai-badger/project-id above cwd wins, trimmed", () => {
		const files: Record<string, string> = { "/a/.ai-badger/project-id": " id-a \n" };
		expect(findProjectId("/a/b/c", {}, (p) => files[p] ?? null)).toBe("id-a");
	});

	test("none found is null", () => {
		expect(findProjectId("/a/b", {}, () => null)).toBeNull();
	});
});

describe("enrichPrompt block size", () => {
	test("a planned search puts eight memory documents in the block", async () => {
		let search = 0;
		const p = ports({
			plan: async () => ({ status: "ok", plan: { concepts: [{ name: "c", queries: ["one", "two"] }] } }),
			call: async () => {
				const from = search++;
				const results = [0, 1, 2, 3, 4].map((i) => ({ hash: `h${from}${i}`, ranking: 1, path: `/p/docs/${from}${i}.md`, snippet: `text of ${from}${i}` }));
				return JSON.stringify({ data: { results, code: [] } });
			},
		});
		const out = await enrichPrompt({ prompt: LONG, sessionId: "s", cwd: "/p" }, p);
		if (out.status !== "enriched") throw new Error("expected enriched");
		expect(out.hashes).toHaveLength(8);
	});
});
