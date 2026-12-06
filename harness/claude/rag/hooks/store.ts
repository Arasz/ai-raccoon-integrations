// The hook side of the plugin data folder: plan files in, injected log and used counts out.
// Every function is fail-open: a problem returns null or does nothing.
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePlan } from "../common/rag/plan-file.ts";
import type { InjectedRecord, UsedCount } from "../common/rag/used.ts";
import type { PipelinePlan } from "../common/rag/types.ts";

/** A session id is safe to use in a file name only after this. */
export function safeName(value: string): string {
	return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "session";
}

/** Reads and deletes the plan file for `key`; null when it is missing or invalid. */
export function takePlan(dataDir: string, key: string): PipelinePlan | null {
	const file = join(dataDir, "plans", `${key}.json`);
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return null;
	}
	try {
		rmSync(file, { force: true });
	} catch {
		// a leftover file is harmless: the key is for one prompt
	}
	return decodePlan(text);
}

export function logInjected(dataDir: string, sessionId: string, record: InjectedRecord): void {
	try {
		const dir = join(dataDir, "injected");
		mkdirSync(dir, { recursive: true });
		appendFileSync(join(dir, `${safeName(sessionId)}.jsonl`), `${JSON.stringify(record)}\n`);
	} catch {
		// logging must never block the prompt
	}
}

export function readInjected(dataDir: string, sessionId: string): InjectedRecord[] {
	try {
		return readFileSync(join(dataDir, "injected", `${safeName(sessionId)}.jsonl`), "utf8")
			.split("\n")
			.filter((line) => line.trim() !== "")
			.map((line) => JSON.parse(line) as InjectedRecord);
	} catch {
		return [];
	}
}

export function writeUsed(dataDir: string, sessionId: string, count: UsedCount): void {
	try {
		const dir = join(dataDir, "used");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, `${safeName(sessionId)}.json`);
		writeFileSync(`${file}.tmp`, `${JSON.stringify({ ...count, updatedAt: Date.now() })}\n`);
		renameSync(`${file}.tmp`, file);
	} catch {
		// the display is optional
	}
}
