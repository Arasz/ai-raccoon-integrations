/**
 * Prompt enrichment for a harness that has no session object: decide, search, build the memory block.
 * Pure: the bank call and the project-id file read are injected ports. Never throws.
 */
import { withRacmemEnv, type Env } from "./env.ts";
import { createQueryPipeline, toEnvelope } from "./pipeline.ts";
import { MERGE_SLOTS } from "./merge.ts";
import type { PipelinePlannerFn } from "./types.ts";
import { pruneHits, shouldEnrich, toMemoryContext, type MemoryHit } from "./rag-core.ts";

export interface EnrichPorts {
	env: Env;
	/** One `tools/call` against the bank; resolves with JSON for `structuredContent`, or the first text part. */
	call: (tool: string, args: Record<string, unknown>, timeoutMs: number) => Promise<string>;
	/** The project id for `cwd`, or null when none resolves. */
	readProjectId: (cwd: string, env: Env) => string | null;
	/** Chat model registry for the planner; absent means one plain query. */
	registry?: unknown;
	model?: unknown;
	/** A plan made elsewhere (the Claude mod). Replaces the registry planner when set. */
	plan?: PipelinePlannerFn;
}

export interface EnrichInput {
	prompt: string;
	sessionId: string;
	cwd: string;
}

export type EnrichOutcome =
	| { status: "enriched"; context: string; hashes: string[]; query: string; entries: Array<{ hash: string; path: string }>; pipeline: string; queries: string[] }
	| { status: "skipped"; reason: string };

const DEFAULT_TIMEOUT_MS = 20_000;

function skip(reason: string): EnrichOutcome {
	return { status: "skipped", reason };
}

function numeric(env: Env, name: string, fallback: number, min: number, max: number): number {
	const raw = env[name]?.trim();
	if (!raw) return fallback;
	const value = Number(raw);
	return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

/** Decide, search and format. Any failure is a skip, so the user's turn is never blocked. */
export async function enrichPrompt(input: EnrichInput, ports: EnrichPorts): Promise<EnrichOutcome> {
	try {
		const env = withRacmemEnv(ports.env);
		if (env["PI_BADGER_MEM_RAG"] === "0") return skip("disabled");
		const decision = shouldEnrich(input.prompt, {
			minWords: numeric(env, "PI_BADGER_MEM_RAG_MIN_WORDS", 6, 1, 100),
			minChars: numeric(env, "PI_BADGER_MEM_RAG_MIN_CHARS", 20, 0, 10_000),
		});
		if (!decision.enrich) return skip(decision.reason);
		const sessionId = input.sessionId.trim();
		if (!sessionId) return skip("no-session-id");
		const projectId = ports.readProjectId(input.cwd, env);
		if (!projectId) return skip("no-project-id");

		const timeoutMs = numeric(env, "PI_BADGER_MEM_RAG_TIMEOUT_MS", DEFAULT_TIMEOUT_MS, 500, 60_000);
		const pipeline = createQueryPipeline({
			search: (query, limit, ms) =>
				ports.call("query", { projectId, sessionId, query, limit }, Math.min(ms, timeoutMs)),
			registry: ports.registry,
			model: ports.model,
			...(ports.plan ? { plan: ports.plan } : {}),
			env,
		});
		const result = await pipeline.retrieveResult({ query: decision.query });
		if (result.status === "fallback" && result.reason === "search-error") {
			return skip(`bank-error: ${result.error ?? "search failed"}`);
		}
		const envelope = JSON.parse(toEnvelope(result)) as { data?: { results?: unknown; code?: unknown } };
		const results = Array.isArray(envelope.data?.results) ? (envelope.data.results as MemoryHit[]) : [];
		const code = Array.isArray(envelope.data?.code) ? (envelope.data.code as MemoryHit[]) : [];
		const pruned = pruneHits(results, code);
		const mem = pruned.mem.slice(0, MERGE_SLOTS);
		const codeHits = pruned.code.slice(0, MERGE_SLOTS);
		if (mem.length === 0 && codeHits.length === 0) return skip("no-hits");
		const snippetChars = numeric(env, "PI_BADGER_MEM_RAG_SNIPPET_CHARS", 300, 50, 2000);
		return {
			status: "enriched",
			context: toMemoryContext(decision.query, mem, codeHits, { snippetChars, projectId }),
			hashes: [...mem, ...codeHits].map((hit) => hit.hash),
			query: decision.query,
			entries: [...mem, ...codeHits].map((hit) => ({ hash: hit.hash, path: (hit.path ?? hit.sourceFile ?? "").trim() })),
			pipeline: result.reason,
			queries: result.queries,
		};
	} catch (error) {
		return skip(`error: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/** `AI_BADGER_PROJECT_ID`, else the first non-empty `.ai-badger/project-id` found walking up from `cwd`. */
export function findProjectId(cwd: string, env: Env, readFile: (path: string) => string | null): string | null {
	const fromEnv = env["AI_BADGER_PROJECT_ID"]?.trim();
	if (fromEnv) return fromEnv;
	let dir = cwd.replace(/\/+$/, "") || "/";
	for (;;) {
		const text = readFile(`${dir === "/" ? "" : dir}/.ai-badger/project-id`);
		const id = text?.trim();
		if (id) return id;
		if (dir === "/") return null;
		dir = dir.slice(0, dir.lastIndexOf("/")) || "/";
	}
}
