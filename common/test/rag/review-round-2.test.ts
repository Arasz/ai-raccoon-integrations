/**
 * Six findings CodeRabbit raised on PR #4, deferred then, fixed here
 * (docs/design/0003-phase-3-rag.md). Each test fails on the pre-fix code.
 */
import { describe, expect, test } from "bun:test";
import { createJevScorer, type JevScoreFetchFn } from "../../src/rag/jev-client.ts";
import { runPipeline } from "../../src/rag/pipeline.ts";
import { toMemoryContext } from "../../src/rag/rag-core.ts";
import type {
	PipelineCandidate,
	PipelinePlannerFn,
	PipelineScheduler,
	PipelineScorerFn,
} from "../../src/rag/types.ts";

const BASE_ENV = { OPENROUTER_API_KEY: "test-key" };
const ZERO_USAGE = { input_tokens: 0, output_tokens: 0, cost: 0 };
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function hit(hash: string, path: string, ranking: number, kind: "memory" | "code" = "memory"): PipelineCandidate {
	return { hash, path, ranking, snippet: `snippet ${hash}`, kind };
}

function envelope(mem: PipelineCandidate[], code: PipelineCandidate[] = []): string {
	return JSON.stringify({ data: { results: mem, code } });
}

const OK_PLAN: PipelinePlannerFn = async () => ({
	status: "ok",
	plan: { concepts: [{ name: "c1", queries: ["q1", "q2"] }] },
});

const NULL_SCORES: PipelineScorerFn = async (_p, candidates) => ({
	results: candidates.map((c) => ({ hash: c.hash, score: null })),
	usage: ZERO_USAGE,
	batches: 0,
});

describe("caller abort", () => {
	test("an abort during a hanging search settles the run with reason aborted", async () => {
		const ctl = new AbortController();
		const search = (): Promise<string> => new Promise<string>(() => {});
		const run = runPipeline(
			{ search, plan: OK_PLAN, score: NULL_SCORES, env: BASE_ENV, signal: ctl.signal },
			{ query: "raw" },
		);
		setTimeout(() => ctl.abort(), 5);
		const result = await run;
		expect(result.status).toBe("fallback");
		expect(result.reason).toBe("aborted");
	});

	test("a planner that returns after the abort starts no fallback search", async () => {
		const ctl = new AbortController();
		let searches = 0;
		const plan: PipelinePlannerFn = async () => {
			await sleep(20);
			return { status: "fallback", reason: "no-model" };
		};
		const search = async (): Promise<string> => {
			searches += 1;
			return envelope([hit("a", "docs/a.md", 1)]);
		};
		const run = runPipeline({ search, plan, score: NULL_SCORES, env: BASE_ENV, signal: ctl.signal }, { query: "raw" });
		setTimeout(() => ctl.abort(), 5);
		const result = await run;
		await sleep(40);
		expect(result.reason).toBe("aborted");
		expect(searches).toBe(0);
	});

	test("an abort during search stops the loop and starts no scoring", async () => {
		const ctl = new AbortController();
		let scored = 0;
		const search = async (query: string): Promise<string> => {
			if (query === "q1") ctl.abort();
			return envelope([hit(query, `docs/${query}.md`, 1)]);
		};
		const score: PipelineScorerFn = async (_p, candidates) => {
			scored += 1;
			return NULL_SCORES(_p, candidates, new AbortController().signal, 0);
		};
		const result = await runPipeline({ search, plan: OK_PLAN, score, env: BASE_ENV, signal: ctl.signal }, { query: "raw" });
		await sleep(20);
		expect(result.reason).toBe("aborted");
		expect(scored).toBe(0);
	});
});

describe("scores follow the candidate", () => {
	test("a memory hit and a code hit with one hash keep their own scores", async () => {
		const search = async (): Promise<string> =>
			envelope([hit("same", "docs/a.md", 1, "memory")], [hit("same", "src/a.ts", 2, "code")]);
		const score: PipelineScorerFn = async (_p, candidates) => ({
			results: candidates.map((c) => ({ hash: c.hash, score: c.kind === "memory" ? 2.5 : 0.5 })),
			usage: ZERO_USAGE,
			batches: 1,
		});
		const result = await runPipeline({ search, plan: OK_PLAN, score, env: BASE_ENV }, { query: "raw" });
		expect(result.mem[0]?.score).toBe(2.5);
		expect(result.code[0]?.score).toBe(0.5);
	});
});

describe("zero planner budget", () => {
	test("the planner call does not start when the total budget leaves it no time", async () => {
		let planned = 0;
		const plan: PipelinePlannerFn = async () => {
			planned += 1;
			return { status: "fallback", reason: "no-model" };
		};
		const search = async (): Promise<string> => envelope([hit("a", "docs/a.md", 1)]);
		const result = await runPipeline(
			{
				search,
				plan,
				score: NULL_SCORES,
				env: {
					...BASE_ENV,
					PI_BADGER_QUERY_PIPELINE_TOTAL_MS: "5000",
					PI_BADGER_QUERY_PIPELINE_SEARCH_MS: "60000",
					PI_BADGER_QUERY_PIPELINE_SCORE_MS: "60000",
				},
			},
			{ query: "raw" },
		);
		expect(planned).toBe(0);
		expect(result.reason).toBe("timeout");
	});
});

describe("search response shape", () => {
	test("one malformed planned response does not discard earlier hits", async () => {
		const search = async (query: string): Promise<string> =>
			query === "q1" ? envelope([hit("a", "docs/a.md", 1)]) : JSON.stringify({ data: { results: "oops" } });
		const result = await runPipeline({ search, plan: OK_PLAN, score: NULL_SCORES, env: BASE_ENV }, { query: "raw" });
		expect(result.status).toBe("pipeline");
		expect(result.mem.map((h) => h.hash)).toEqual(["a"]);
	});

	test("a null data envelope and non-object hits are dropped, not thrown", async () => {
		const search = async (query: string): Promise<string> =>
			query === "q1"
				? JSON.stringify({ data: { results: [null, 7, hit("a", "docs/a.md", 1)] } })
				: JSON.stringify({ data: null });
		const result = await runPipeline({ search, plan: OK_PLAN, score: NULL_SCORES, env: BASE_ENV }, { query: "raw" });
		expect(result.mem.map((h) => h.hash)).toEqual(["a"]);
	});
});

describe("Jev body read", () => {
	test("a response body that never arrives ends at the attempt timeout", async () => {
		const pending = new Map<number, () => void>();
		let seq = 0;
		const scheduler: PipelineScheduler = {
			setTimeout: (handler) => {
				seq += 1;
				pending.set(seq, handler);
				return seq;
			},
			clearTimeout: (handle) => {
				pending.delete(handle as number);
			},
		};
		const fetchFn: JevScoreFetchFn = () =>
			Promise.resolve({
				status: 200,
				headers: { get: () => null },
				text: () => new Promise<string>(() => {}),
			});
		const scorer = createJevScorer({ fetchFn, scheduler, now: () => 1_700_000_000_000, env: BASE_ENV });
		const result = scorer("prompt", [hit("a", "docs/a.md", 1)], new AbortController().signal, 1_700_000_060_000);
		for (let attempt = 0; attempt < 3; attempt++) {
			await sleep(1);
			for (const handler of [...pending.values()]) handler();
			pending.clear();
		}
		const settled = await Promise.race([result, sleep(500).then(() => "hung" as const)]);
		expect(settled).not.toBe("hung");
		if (settled !== "hung") expect(settled.results[0]?.score).toBeNull();
	});
});

describe("snippet block", () => {
	test("each memory and code line carries its entry hash", () => {
		const block = toMemoryContext(
			"how does the snippet block name its entries",
			[{ hash: "memhash1", ranking: 1, path: "docs/a.md", snippet: "mem snippet" }],
			[{ hash: "codehash2", ranking: 1, path: "src/a.ts", snippet: "code snippet" }],
		);
		expect(block).toMatch(/\[m1\] docs\/a\.md \(rank 1, hash memhash1\) :: mem snippet/);
		expect(block).toMatch(/\[c1\] src\/a\.ts \(rank 1, hash codehash2\) :: code snippet/);
	});
});
