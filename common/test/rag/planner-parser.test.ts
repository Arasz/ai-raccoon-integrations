/**
 * Planner parser rows (P1–P10) and the prompt contract. The measured F4 bytes are
 * pasted verbatim: an unterminated fragment first, then the complete object.
 */

import { describe, expect, test } from "bun:test";
import { PLANNER_SYSTEM, buildPlannerUserPrompt, parsePlan } from "../../src/rag/planner.ts";

// The exact bytes of the one F4 run that emitted a partial JSON fragment before
// the complete object (log d-1353). The fragment is unterminated; the complete
// object starts while it is still open, so a brace-depth scanner must find the
// nested candidate, and the last parseable+valid object must win.
const F4_FRAGMENT_THEN_OBJECT = `{"concepts":[{"name":"cursor bookkeeping","queries":["pi message bus cursor storage location per session project and when cursor advances on list check","message bus concurrent poll delivery check race causing duplicate delivery"]

{"concepts":[{"name":"cursor bookkeeping","queries":["pi message bus cursor storage per session project when cursor advances on list check","message bus ack reply unread count semantics across sessions sharing project id"]},{"name":"broadcast routing","queries":["project broadcast fan-out vs direct session send delivery duplication differences","message bus delivery check polling interval concurrent poll race duplicate delivery"]},{"name":"session resume replay","queries":["session resume idle wait-blocked wake one-second internal check replaying already consumed mail"]}]}
`;

const twoConceptPlan = (a: string, b: string): string =>
	JSON.stringify({
		concepts: [
			{ name: "first", queries: [a] },
			{ name: "second", queries: [b] },
		],
	});

describe("parsePlan — last complete JSON object wins", () => {
	test("P1 fragment-then-complete-object: the last complete JSON object wins", () => {
		// (i) the measured F4 bytes: fragment first, complete object later.
		const fromF4 = parsePlan(F4_FRAGMENT_THEN_OBJECT);
		expect(fromF4.status).toBe("ok");
		if (fromF4.status !== "ok") return;
		expect(fromF4.plan.concepts).toHaveLength(3);
		// The later object's wording must win over the fragment's near-identical one.
		expect(fromF4.plan.concepts[0]?.queries[0]).toBe(
			"pi message bus cursor storage per session project when cursor advances on list check",
		);
		expect(fromF4.plan.concepts[1]?.name).toBe("broadcast routing");

		// (ii) two complete valid objects: the later one wins.
		const laterWins = parsePlan(`${twoConceptPlan("early-a", "early-b")}\n${twoConceptPlan("late-a", "late-b")}`);
		expect(laterWins.status).toBe("ok");
		if (laterWins.status !== "ok") return;
		expect(laterWins.plan.concepts[0]?.name).toBe("first");
		expect(laterWins.plan.concepts[0]?.queries).toEqual(["late-a"]);
		expect(laterWins.plan.concepts[1]?.queries).toEqual(["late-b"]);

		// (iii) a valid object followed by a later complete-but-shape-invalid object:
		// the earlier valid object wins (the only input pinning "parses AND validates").
		const earlierWins = parsePlan(`${twoConceptPlan("kept-a", "kept-b")}\n{"concepts":[]}`);
		expect(earlierWins.status).toBe("ok");
		if (earlierWins.status !== "ok") return;
		expect(earlierWins.plan.concepts[0]?.queries).toEqual(["kept-a"]);
	});

	test("P2 trailing prose after the last complete object is ignored", () => {
		const result = parsePlan(`${twoConceptPlan("q1", "q2")}\n\nHope that helps!`);
		expect(result.status).toBe("ok");
		if (result.status !== "ok") return;
		expect(result.plan.concepts).toHaveLength(2);
	});

	test("P3 an unterminated object is invalid, never throws", () => {
		expect(parsePlan('{"concepts":[{"name":"a","queries":["q1')).toEqual({
			status: "fallback",
			reason: "no-json-object",
		});
	});

	test("P4 empty or whitespace-only output is invalid with reason empty-text", () => {
		expect(parsePlan("")).toEqual({ status: "fallback", reason: "empty-text" });
		expect(parsePlan("   ")).toEqual({ status: "fallback", reason: "empty-text" });
		expect(parsePlan("\n\t  ")).toEqual({ status: "fallback", reason: "empty-text" });
	});

	test("P5 missing concepts, non-array concepts, missing queries and non-string queries are invalid or dropped (MG-2 amendment)", () => {
		for (const entry of ["{}", '{"concepts":"x"}', '{"concepts":[{"name":"a"}]}']) {
			expect(parsePlan(entry)).toEqual({ status: "fallback", reason: "invalid-shape" });
		}
		// Isolated broken entry: the non-string query is dropped, the concept's valid query survives.
		const dropped = parsePlan('{"concepts":[{"name":"a","queries":[1,"q2"]},{"name":"b","queries":["q3","q4"]}]}');
		expect(dropped.status).toBe("ok");
		if (dropped.status !== "ok") return;
		expect(dropped.plan.concepts.flatMap((concept) => concept.queries)).toEqual(["q2", "q3", "q4"]);
	});

	test("P6 empty concepts is invalid; an empty queries array is dropped (MG-2 amendment)", () => {
		expect(parsePlan('{"concepts":[]}')).toEqual({ status: "fallback", reason: "invalid-shape" });
		const dropped = parsePlan('{"concepts":[{"name":"a","queries":[]},{"name":"b","queries":["q2","q3"]}]}');
		expect(dropped.status).toBe("ok");
		if (dropped.status !== "ok") return;
		expect(dropped.plan.concepts.flatMap((concept) => concept.queries)).toEqual(["q2", "q3"]);
	});

	test("P7 a query over 300 chars is dropped; exactly 300 is kept (MG-2 amendment)", () => {
		const exactly300 = "x".repeat(300);
		const over300 = "x".repeat(301);
		const plan = (query: string): string =>
			JSON.stringify({ concepts: [{ name: "a", queries: [query, "q1"] }, { name: "b", queries: ["q2"] }] });
		const valid = parsePlan(plan(exactly300));
		expect(valid.status).toBe("ok");
		if (valid.status !== "ok") return;
		expect(valid.plan.concepts[0]?.queries[0]).toHaveLength(300);
		const dropped = parsePlan(plan(over300));
		expect(dropped.status).toBe("ok");
		if (dropped.status !== "ok") return;
		expect(dropped.plan.concepts.flatMap((concept) => concept.queries)).toEqual(["q1", "q2"]);
	});

	test("P8 more than six queries are truncated to six (MG-2 amendment)", () => {
		const eight = JSON.stringify({
			concepts: [1, 2, 3, 4].map((n) => ({ name: `c${n}`, queries: [`q${n}a`, `q${n}b`] })),
		});
		const six = JSON.stringify({
			concepts: [1, 2, 3].map((n) => ({ name: `c${n}`, queries: [`q${n}a`, `q${n}b`] })),
		});
		const truncated = parsePlan(eight);
		expect(truncated.status).toBe("ok");
		if (truncated.status !== "ok") return;
		expect(truncated.plan.concepts.flatMap((concept) => concept.queries)).toHaveLength(6);
		expect(truncated.plan.concepts.map((concept) => concept.name)).toEqual(["c1", "c2", "c3"]);
		const result = parsePlan(six);
		expect(result.status).toBe("ok");
		if (result.status !== "ok") return;
		expect(result.plan.concepts.flatMap((concept) => concept.queries)).toHaveLength(6);
	});

	test("P9 queries are trimmed and a whitespace-only query is dropped (MG-2 amendment)", () => {
		const trimmed = parsePlan('{"concepts":[{"name":"  a  ","queries":["  q1  "]},{"name":"b","queries":["q2"]}]}');
		expect(trimmed.status).toBe("ok");
		if (trimmed.status !== "ok") return;
		expect(trimmed.plan.concepts[0]?.name).toBe("a");
		expect(trimmed.plan.concepts[0]?.queries[0]).toBe("q1");
		// Isolated whitespace-only query: dropped, the remaining concepts survive.
		const dropped = parsePlan('{"concepts":[{"name":"a","queries":["   "]},{"name":"b","queries":["q2","q3"]}]}');
		expect(dropped.status).toBe("ok");
		if (dropped.status !== "ok") return;
		expect(dropped.plan.concepts.flatMap((concept) => concept.queries)).toEqual(["q2", "q3"]);
	});

	test("P10 every malformed corpus entry returns a typed result, never throws", () => {
		const corpus = [
			"",
			"   ",
			"no json here",
			"{",
			"{}",
			"[]",
			"null",
			"42",
			'{"concepts":"x"}',
			'{"concepts":[{"name":"a","queries":[1]}]}',
			'{"concepts":[{"name":"a","queries":["q1',
			'{"concepts":[{"name":"a","queries":["q1","q2"]},{"name":"b","queries":["q3"]}],"unexpected":',
		];
		for (const entry of corpus) {
			let result: ReturnType<typeof parsePlan> | undefined;
			try {
				result = parsePlan(entry);
			} catch (error) {
				throw new Error(`parsePlan threw on ${JSON.stringify(entry)}: ${String(error)}`);
			}
			expect(["ok", "fallback"]).toContain(result.status);
			if (result.status === "fallback") {
				expect(["empty-text", "no-json-object", "invalid-shape"]).toContain(result.reason);
			}
		}
	});
});

describe("planner prompts", () => {
	test("P12 buildPlannerUserPrompt inserts the raw query between <<< and >>> verbatim", () => {
		// No trimming, no escaping: quotes, backslashes and markers survive verbatim.
		const query = '  a "quoted" \\ backslash >>> marker\nand a second line  ';
		expect(buildPlannerUserPrompt(query)).toBe(`USER REQUEST:\n<<<\n${query}\n>>>`);
	});

	test("P13 the system prompt keeps the JSON-only contract and stays inside the parser's limits", () => {
		expect(PLANNER_SYSTEM).toContain('{"concepts":[{"name":"<short concept name>","queries":["<query>","<query>"]}]}');
		expect(PLANNER_SYSTEM).toContain("no tools");
		// The parser drops a plan with more than 6 queries, so the prompt must say so.
		expect(PLANNER_SYSTEM).toContain("at most 6 queries in total, each at most 300 characters");
	});
});
