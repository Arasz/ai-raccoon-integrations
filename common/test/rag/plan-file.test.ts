import { describe, expect, test } from "bun:test";
import { decodePlan, encodePlan, planKey } from "../../src/rag/plan-file.ts";

const PLAN = { concepts: [{ name: "c", queries: ["retry loop attempts", "cloud sync give up"] }] };

describe("planKey", () => {
	test("is stable for one session and prompt, and ignores outer whitespace", () => {
		expect(planKey("s1", "why does sync retry")).toBe(planKey("s1", "  why does sync retry \n"));
	});
	test("differs by session and by prompt", () => {
		const base = planKey("s1", "why does sync retry");
		expect(planKey("s2", "why does sync retry")).not.toBe(base);
		expect(planKey("s1", "why does sync stop")).not.toBe(base);
	});
	test("is a safe file name", () => {
		expect(planKey("a/b:c", "x ../../etc")).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe("plan file text", () => {
	test("a plan survives encode and decode", () => {
		expect(decodePlan(encodePlan(PLAN))).toEqual(PLAN);
	});
	test("garbage, an empty plan and a wrong shape decode to null", () => {
		expect(decodePlan("not json")).toBeNull();
		expect(decodePlan("")).toBeNull();
		expect(decodePlan(JSON.stringify({ concepts: [] }))).toBeNull();
		expect(decodePlan(JSON.stringify({ concepts: [{ name: 3, queries: "x" }] }))).toBeNull();
	});
});
