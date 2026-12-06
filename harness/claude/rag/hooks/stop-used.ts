// Stop command hook: counts how many of the injected memory entries the agent used, for the status display.
// Fail-open: any problem writes nothing and exits 0. Works with mods blocked; the mod only shows the result.
import { readFileSync } from "node:fs";
import { countUsed } from "../common/rag/used.ts";
import { readInjected, writeUsed } from "./store.ts";

async function main(): Promise<void> {
	const dataDir = process.env["CLAUDE_PLUGIN_DATA"];
	if (!dataDir) return;
	const input = JSON.parse(await Bun.stdin.text()) as { session_id?: unknown; transcript_path?: unknown };
	if (typeof input.session_id !== "string" || typeof input.transcript_path !== "string") return;
	const records = readInjected(dataDir, input.session_id);
	if (records.length === 0) return;
	let lines: string[];
	try {
		lines = readFileSync(input.transcript_path, "utf8").split("\n");
	} catch {
		return;
	}
	writeUsed(dataDir, input.session_id, countUsed(records, lines));
}

setTimeout(() => process.exit(0), 10_000).unref();

main().then(
	() => process.exit(0),
	() => process.exit(0),
);
