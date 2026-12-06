// UserPromptSubmit command hook: adds ai-raccoon memory context to a substantial prompt.
// Fail-open: any problem prints nothing and exits 0. Off with RACCOON_RAG=0 (or the legacy PI_BADGER_MEM_RAG=0).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { enrichPrompt, findProjectId } from "../common/rag/enrich.ts";
import { withRaccoonEnv } from "../common/rag/env.ts";
import { planKey } from "../common/rag/plan-file.ts";
import { RaccoonStdioClient, type SpawnPort } from "../common/rag/stdio-client.ts";
import { logInjected, takePlan } from "./store.ts";

const spawnChild: SpawnPort = (bin) => {
	const proc = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
	return {
		write: (line) => void proc.stdin?.write(line),
		onStdout: (cb) => void proc.stdout?.on("data", (chunk: Buffer) => cb(chunk.toString("utf8"))),
		onExit: (cb) => void proc.on("exit", cb),
		onError: (cb) => void proc.on("error", cb),
		terminate: () => void proc.kill(),
		isAlive: () => proc.exitCode === null,
	};
};

/** `RACCOON_RAG_BIN`, else `racmem` or `ai-raccoon` on PATH, else the dotnet tools directory. */
function findBinary(env: Record<string, string | undefined>): string | null {
	const fromEnv = env["PI_BADGER_MEM_RAG_BIN"]?.trim();
	if (fromEnv) return fromEnv;
	for (const name of ["racmem", "ai-raccoon"]) {
		const found = Bun.which(name);
		if (found) return found;
	}
	const tools = join(homedir(), ".dotnet", "tools");
	for (const name of ["racmem", "ai-raccoon"]) {
		if (existsSync(join(tools, name))) return join(tools, name);
	}
	return null;
}

function readTextFile(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
}

async function main(): Promise<void> {
	if (process.platform === "win32") return;
	const input = JSON.parse(await Bun.stdin.text()) as { prompt?: unknown; session_id?: unknown; cwd?: unknown };
	if (typeof input.prompt !== "string") return;
	const env = withRaccoonEnv(process.env);
	const bin = findBinary(env);
	if (!bin) return;
	const client = new RaccoonStdioClient(bin, spawnChild, "raccoon-rag");
	try {
		await client.initialize();
		const sessionId = typeof input.session_id === "string" ? input.session_id : "";
		const dataDir = process.env["CLAUDE_PLUGIN_DATA"];
		// The mod writes its plan before this hook runs (measured, design 0003). No file: one plain query.
		const planned = dataDir && sessionId ? takePlan(dataDir, planKey(sessionId, input.prompt)) : null;
		const outcome = await enrichPrompt(
			{
				prompt: input.prompt,
				sessionId,
				cwd: typeof input.cwd === "string" ? input.cwd : process.cwd(),
			},
			{
				env,
				call: (tool, args, ms) => client.call(tool, args, ms),
				readProjectId: (cwd, e) => findProjectId(cwd, e, readTextFile),
				...(planned ? { plan: async () => ({ status: "ok" as const, plan: planned }) } : {}),
			},
		);
		if (outcome.status === "enriched") {
			if (dataDir && sessionId) logInjected(dataDir, sessionId, { ts: Date.now(), entries: outcome.entries, pipeline: outcome.pipeline, queries: outcome.queries });
			process.stdout.write(
				`${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: outcome.context } })}\n`,
			);
		}
	} finally {
		client.stop();
	}
}

// The hook's own timeout is 30s: give up quietly before it, so a slow bank never shows an error.
setTimeout(() => process.exit(0), 25_000).unref();

main().then(
	() => process.exit(0),
	() => process.exit(0),
);
