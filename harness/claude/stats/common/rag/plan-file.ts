/**
 * The handoff between the Claude mod (plans queries) and the command hook (runs them).
 * Pure: no file or process access, so the mod can import it.
 */
import { parsePlan } from "./planner.ts";
import type { PipelinePlan } from "./types.ts";

/** 32-bit FNV-1a over `text`, seeded so two seeds make two independent halves. */
function fnv(text: string, seed: number): number {
	let hash = seed >>> 0;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash;
}

/** A 16-hex file name for one session and prompt; both sides compute it the same way. */
export function planKey(sessionId: string, prompt: string): string {
	const text = `${sessionId}\u0000${prompt.trim()}`;
	const high = fnv(text, 0x811c9dc5).toString(16).padStart(8, "0");
	const low = fnv(text, 0x9e3779b1).toString(16).padStart(8, "0");
	return `${high}${low}`;
}

export function encodePlan(plan: PipelinePlan): string {
	return JSON.stringify(plan);
}

/** The plan in `text`, or null when it is not a valid plan. */
export function decodePlan(text: string): PipelinePlan | null {
	const parsed = parsePlan(text);
	return parsed.status === "ok" ? parsed.plan : null;
}
