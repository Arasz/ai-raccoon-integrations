import { describe, expect, test } from "bun:test";
import { countUsed, type InjectedRecord } from "../../src/rag/used.ts";

const T0 = Date.parse("2026-12-06T12:00:00Z");
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const RECORD: InjectedRecord = {
	ts: T0,
	entries: [
		{ hash: HASH_A, path: "/repo/docs/adr/0089-the-project-id.md" },
		{ hash: HASH_B, path: "/repo/docs/README.md" },
	],
};

function assistant(offsetMs: number, content: unknown[]): string {
	return JSON.stringify({ type: "assistant", timestamp: new Date(T0 + offsetMs).toISOString(), message: { role: "assistant", content } });
}
const toolUse = (name: string, input: Record<string, unknown>) => ({ type: "tool_use", name, input });
const text = (value: string) => ({ type: "text", text: value });

describe("countUsed", () => {
	test("nothing after the injection means nothing used", () => {
		expect(countUsed([RECORD], [])).toEqual({ injected: 2, used: 0, weak: 0 });
	});

	test("get_entry with an injected hash is a strong use", () => {
		const lines = [assistant(1000, [toolUse("mcp__racmem__get_entry", { hash: HASH_A })])];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 1, weak: 0 });
	});

	test("a Read of an injected path is a strong use, by absolute or by relative path", () => {
		const lines = [
			assistant(1000, [toolUse("Read", { file_path: "/repo/docs/adr/0089-the-project-id.md" })]),
			assistant(2000, [toolUse("Grep", { pattern: "x", path: "docs/README.md" })]),
		];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 2, weak: 0 });
	});

	test("a path only named in prose is weak, not used", () => {
		const lines = [assistant(1000, [text("See docs/README.md for the overview.")])];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 0, weak: 1 });
	});

	test("tool use before the injection does not count", () => {
		const lines = [assistant(-5000, [toolUse("Read", { file_path: "/repo/docs/README.md" })])];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 0, weak: 0 });
	});

	test("the injected block itself, in a user line, is not a use", () => {
		const user = JSON.stringify({ type: "user", timestamp: new Date(T0 + 10).toISOString(), message: { role: "user", content: `[m1] /repo/docs/README.md hash ${HASH_A}` } });
		expect(countUsed([RECORD], [user])).toMatchObject({ used: 0, weak: 0 });
	});

	test("a lookalike file name is not a use", () => {
		const lines = [assistant(1000, [toolUse("Read", { file_path: "/other/docs/README.md.bak" }), toolUse("Read", { file_path: "/x/README.md" })])];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 0 });
	});

	test("a strong use outranks weak mentions of the same entry; bad lines are skipped", () => {
		const lines = ["not json", "", assistant(1000, [text("docs/README.md"), toolUse("Read", { file_path: "/repo/docs/README.md" })])];
		expect(countUsed([RECORD], lines)).toMatchObject({ used: 1, weak: 0 });
	});

	test("an entry injected twice counts once", () => {
		const again: InjectedRecord = { ts: T0 + 500, entries: [{ hash: HASH_A, path: "/repo/docs/adr/0089-the-project-id.md" }] };
		const lines = [assistant(1000, [toolUse("Read", { file_path: "/repo/docs/adr/0089-the-project-id.md" })])];
		expect(countUsed([RECORD, again], lines)).toMatchObject({ injected: 2, used: 1 });
	});
});
