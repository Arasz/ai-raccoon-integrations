// Turns off ai-badger's memory-context hook in one project, so raccoon-rag is the only injector.
// Usage: bun setup.ts [--project <dir>] [--check]
// Removes the hook entry from .claude/settings.json and sets AI_BADGER_MEMORY_CONTEXT=0 in .claude/settings.local.json.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { applySetup } from "../common/rag/setup.ts";

function readJson(path: string): Record<string, unknown> {
	if (!existsSync(path)) return {};
	const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${path} is not a JSON object`);
	return parsed as Record<string, unknown>;
}

function writeJson(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true });
	const temp = `${path}.tmp-${process.pid}`;
	writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
	renameSync(temp, path);
}

const { values } = parseArgs({ options: { project: { type: "string" }, check: { type: "boolean" } } });
const project = resolve(values.project ?? process.cwd());
const sharedPath = join(project, ".claude", "settings.json");
const localPath = join(project, ".claude", "settings.local.json");

const result = applySetup(readJson(sharedPath), readJson(localPath));
if (values.check) {
	console.log(result.changed ? "setup needed: ai-badger's memory-context hook is still active here." : "setup done: nothing to change.");
	process.exit(result.changed ? 1 : 0);
}
if (result.removed > 0) writeJson(sharedPath, result.shared);
if (result.changed) writeJson(localPath, result.local);

console.log(`removed ${result.removed} ai-badger memory-context hook entr${result.removed === 1 ? "y" : "ies"} from ${sharedPath}`);
console.log(`AI_BADGER_MEMORY_CONTEXT=0 is set in ${localPath} (per machine, do not commit it)`);
if (existsSync(join(homedir(), ".claude", "plugins", "cache", "ai-badger"))) {
	console.log("note: the ai-badger plugin also registers this hook from its own manifest. The env switch silences that copy.");
}
console.log("note: den-refresh can restore the removed entry. Run this again after a refresh, or use --check.");
