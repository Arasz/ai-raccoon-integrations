/** Env names: `RACMEM_RAG_*` is the public name; the pi-era `PI_BADGER_*` names keep working. */

export type Env = Record<string, string | undefined>;

const LEGACY = [
	"PI_BADGER_MEM_RAG",
	"PI_BADGER_MEM_RAG_ASK_CHILD_TIMEOUT_MS",
	"PI_BADGER_MEM_RAG_BIN",
	"PI_BADGER_MEM_RAG_MIN_CHARS",
	"PI_BADGER_MEM_RAG_MIN_WORDS",
	"PI_BADGER_MEM_RAG_MODE",
	"PI_BADGER_MEM_RAG_SNIPPET_CHARS",
	"PI_BADGER_MEM_RAG_TIMEOUT_MS",
	"PI_BADGER_QUERY_PIPELINE",
	"PI_BADGER_QUERY_PIPELINE_TOTAL_MS",
	"PI_BADGER_QUERY_PIPELINE_PLANNER_MS",
	"PI_BADGER_QUERY_PIPELINE_SEARCH_MS",
	"PI_BADGER_QUERY_PIPELINE_SCORE_MS",
	"PI_BADGER_QUERY_PIPELINE_SEARCH_LIMIT",
	"PI_BADGER_QUERY_PIPELINE_PLANNER_MODEL",
	"PI_BADGER_JEV_SCORE_TIMEOUT_MS",
	"PI_BADGER_JEV_ENDPOINT",
	"PI_BADGER_JEV_MODEL",
] as const;

function racmemName(legacy: string): string {
	return legacy
		.replace(/^PI_BADGER_MEM_RAG/, "RACMEM_RAG")
		.replace(/^PI_BADGER_QUERY_PIPELINE/, "RACMEM_RAG_PIPELINE")
		.replace(/^PI_BADGER_JEV_/, "RACMEM_RAG_JEV_");
}

/** `[RACMEM_RAG name, legacy name]` pairs. */
export function withRacmemEnvAliases(): [string, string][] {
	return LEGACY.map((legacy) => [racmemName(legacy), legacy]);
}

/** Copy of `env` where each set, non-empty `RACMEM_RAG_*` value fills its legacy name; the new name wins. */
export function withRacmemEnv(env: Env): Env {
	const out: Env = { ...env };
	for (const [name, legacy] of withRacmemEnvAliases()) {
		const value = env[name];
		if (value !== undefined && value !== "") out[legacy] = value;
	}
	return out;
}
