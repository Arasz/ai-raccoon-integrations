/**
 * Pure planner half: the system prompt, the user-prompt builder and the
 * last-complete-JSON-object parser.
 *
 * Purity rules (house convention, decision-router-client.ts precedent): zero
 * imports; no clock, no I/O, no env. `PlannerPlan` / `PlannerParseResult` below
 * are structural twins of types.ts's `PipelinePlan` / `PlannerResult`, copied by
 * contract so this file stays import-free. Nothing in this file throws.
 */

// ------------------------------------------------------------------ frozen prompts

/** The planner's whole system prompt; measured with `scripts/tune-planner.ts`. */
export const PLANNER_SYSTEM = `You write search queries for a software project's memory bank. The bank holds notes, decision records, docs and code, searched by keyword and embedding. You have no tools.

First split the request into its separate topics. One concept per topic.
For each topic write 2 queries:
1. The user's question restated in one sentence, keeping their concrete nouns.
2. The title the note or decision record answering it would have, in the technical terms a maintainer would use.

Never merge two topics into one query. Skip greetings and framing that name no topic.
Write at most 6 queries in total, each at most 300 characters.
Output only one JSON object, no prose and no code fences:
{"concepts":[{"name":"<short concept name>","queries":["<query>","<query>"]}]}`;

export const PLANNER_USER_PREFIX = `USER REQUEST:
<<<
`;

/** User prompt: the raw query between `<<<` and `>>>`. */
export function buildPlannerUserPrompt(query: string): string {
	return `${PLANNER_USER_PREFIX}${query}\n>>>`;
}

// ------------------------------------------------------------------ parse result types

export interface PlannerPlan {
	concepts: Array<{ name: string; queries: string[] }>;
}

export type PlannerParseReason = "empty-text" | "no-json-object" | "invalid-shape";

export type PlannerParseResult =
	| { status: "ok"; plan: PlannerPlan }
	| { status: "fallback"; reason: PlannerParseReason };

// ------------------------------------------------------------------ shape limits (plan §3, MG-2 amendment)

const CONCEPT_NAME_MAX = 120;
const CONCEPT_QUERIES_MIN = 1;
const CONCEPT_QUERIES_MAX = 4;
const QUERY_MAX = 300;
const TOTAL_QUERIES_MIN = 2;
const TOTAL_QUERIES_MAX = 6;

// ------------------------------------------------------------------ parsing

interface ObjectSpan {
	start: number;
	end: number;
}

/**
 * Every brace-balanced `{...}` span in the text, by start position. A `{` at
 * any depth starts a candidate: the measured F4 output opens a complete object
 * while an earlier fragment is still unterminated, so a depth-0-only scan would
 * find nothing. String state is tracked so braces inside strings are inert.
 */
function collectObjectSpans(text: string): ObjectSpan[] {
	const stack: number[] = [];
	const matches: ObjectSpan[] = [];
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (inString) {
			if (escaped) {
				escaped = false;
				continue;
			}
			if (ch === "\\") {
				escaped = true;
				continue;
			}
			if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			continue;
		}
		if (ch === "{") {
			stack.push(i);
			continue;
		}
		if (ch === "}") {
			const start = stack.pop();
			if (start !== undefined) matches.push({ start, end: i });
		}
	}
	matches.sort((a, b) => a.start - b.start);
	return matches;
}

/**
 * Normalize a parsed object into a plan: keep concepts in order, take at most
 * TOTAL_QUERIES_MAX queries in total, drop malformed concepts/queries and
 * ignore unknown keys. Returns null when fewer than TOTAL_QUERIES_MIN usable
 * queries remain.
 *
 * MG-2 amendment (2026-09-22): the direct planner measured on
 * deepseek-v4.1-flash reliably emits 4 concepts / 7-9 queries — structurally
 * valid but over the "2 to 6 queries total" contract. Strict rejection
 * discarded ~50% of usable plans (5/10 runs fell back to the single query), so
 * the parser now truncates to the contract instead of rejecting.
 */
function normalizePlan(value: unknown): PlannerPlan | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const conceptsRaw = (value as Record<string, unknown>)["concepts"];
	if (!Array.isArray(conceptsRaw)) return null;
	const concepts: Array<{ name: string; queries: string[] }> = [];
	let totalQueries = 0;
	for (const entry of conceptsRaw) {
		if (totalQueries >= TOTAL_QUERIES_MAX) break;
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
		const record = entry as Record<string, unknown>;
		const nameRaw = record["name"];
		const queriesRaw = record["queries"];
		if (typeof nameRaw !== "string" || !Array.isArray(queriesRaw)) continue;
		const name = nameRaw.trim();
		if (name.length < 1 || name.length > CONCEPT_NAME_MAX) continue;
		const queries: string[] = [];
		for (const queryRaw of queriesRaw) {
			if (queries.length >= CONCEPT_QUERIES_MAX || totalQueries + queries.length >= TOTAL_QUERIES_MAX) break;
			if (typeof queryRaw !== "string") continue;
			const query = queryRaw.trim();
			if (query.length < 1 || query.length > QUERY_MAX) continue;
			queries.push(query);
		}
		if (queries.length < CONCEPT_QUERIES_MIN) continue;
		concepts.push({ name, queries });
		totalQueries += queries.length;
	}
	if (concepts.length === 0 || totalQueries < TOTAL_QUERIES_MIN) return null;
	return { concepts };
}

/**
 * Extract and validate the last complete JSON object in the text. Scans every
 * brace-balanced span, tries them last → first, and returns the first that both
 * parses and validates (the F4 fragment-then-object shape). Never throws:
 * `empty-text` for blank output, `no-json-object` when nothing parses,
 * `invalid-shape` when an object parses but fails validation.
 */
export function parsePlan(text: string): PlannerParseResult {
	if (typeof text !== "string" || text.trim() === "") return { status: "fallback", reason: "empty-text" };
	const spans = collectObjectSpans(text);
	if (spans.length === 0) return { status: "fallback", reason: "no-json-object" };
	let parsedAny = false;
	for (let i = spans.length - 1; i >= 0; i--) {
		const span = spans[i];
		if (span === undefined) continue;
		let value: unknown;
		try {
			value = JSON.parse(text.slice(span.start, span.end + 1));
		} catch {
			continue;
		}
		parsedAny = true;
		const plan = normalizePlan(value);
		if (plan !== null) return { status: "ok", plan };
	}
	return { status: "fallback", reason: parsedAny ? "invalid-shape" : "no-json-object" };
}
