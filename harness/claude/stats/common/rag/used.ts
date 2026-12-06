/**
 * Did the agent use what the hook injected? Pure: the caller reads the injected log and the transcript.
 *
 * Strong use: after the injection, a tool call carries the entry's hash, or names its path.
 * Weak use: only the assistant's prose names the path or the hash prefix.
 */

export interface InjectedEntry {
	hash: string;
	path: string;
}

export interface InjectedRecord {
	/** Epoch ms when the hook injected. */
	ts: number;
	entries: InjectedEntry[];
	/** How the entries were found: the pipeline reason, and the queries that ran. For the log only. */
	pipeline?: string;
	queries?: string[];
}

export interface UsedCount {
	/** Distinct injected entries. */
	injected: number;
	/** Entries with a strong use. */
	used: number;
	/** Entries with only a weak use. */
	weak: number;
}

const HASH_PREFIX = 12;

/** The last two path segments: `adr/0089-x.md`. A bare file name is too common to match on. */
function tail(path: string): string {
	const parts = path.split("/").filter((part) => part !== "");
	return parts.slice(-2).join("/");
}

/** True when `haystack` holds `needle` and the character before it is not part of a longer path. */
function names(haystack: string, needle: string): boolean {
	if (needle === "") return false;
	let from = 0;
	for (;;) {
		const at = haystack.indexOf(needle, from);
		if (at < 0) return false;
		const before = haystack[at - 1];
		const after = haystack[at + needle.length];
		const startsClean = before === undefined || !/[A-Za-z0-9_.-]/.test(before);
		const endsClean = after === undefined || !/[A-Za-z0-9_-]/.test(after) && !(after === "." && /[A-Za-z0-9]/.test(haystack[at + needle.length + 1] ?? ""));
		if (startsClean && endsClean) return true;
		from = at + 1;
	}
}

interface Turn {
	ts: number;
	toolInputs: string[];
	text: string;
}

function turnOf(line: string): Turn | null {
	let row: { type?: unknown; timestamp?: unknown; message?: { content?: unknown } };
	try {
		row = JSON.parse(line) as typeof row;
	} catch {
		return null;
	}
	if (row.type !== "assistant" || !Array.isArray(row.message?.content)) return null;
	const ts = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : Number.NaN;
	if (!Number.isFinite(ts)) return null;
	const turn: Turn = { ts, toolInputs: [], text: "" };
	for (const block of row.message.content as Array<{ type?: string; text?: string; input?: unknown }>) {
		if (block.type === "tool_use") turn.toolInputs.push(JSON.stringify(block.input ?? {}));
		else if (block.type === "text" && typeof block.text === "string") turn.text += `${block.text}\n`;
	}
	return turn;
}

export function countUsed(records: InjectedRecord[], transcriptLines: string[]): UsedCount {
	const turns = transcriptLines.map(turnOf).filter((turn): turn is Turn => turn !== null);
	const firstSeen = new Map<string, { entry: InjectedEntry; ts: number }>();
	for (const record of records) {
		for (const entry of record.entries) {
			const held = firstSeen.get(entry.hash);
			if (held === undefined || record.ts < held.ts) firstSeen.set(entry.hash, { entry, ts: record.ts });
		}
	}
	let used = 0;
	let weak = 0;
	for (const { entry, ts } of firstSeen.values()) {
		const later = turns.filter((turn) => turn.ts >= ts);
		const path = entry.path.trim();
		const short = tail(path);
		const strong = later.some((turn) =>
			turn.toolInputs.some((input) => input.includes(entry.hash) || names(input, path) || (short.includes("/") && names(input, short))),
		);
		if (strong) {
			used += 1;
			continue;
		}
		const mentioned = later.some(
			(turn) => names(turn.text, path) || (short.includes("/") && names(turn.text, short)) || turn.text.includes(entry.hash.slice(0, HASH_PREFIX)),
		);
		if (mentioned) weak += 1;
	}
	return { injected: firstSeen.size, used, weak };
}
