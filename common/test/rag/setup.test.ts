import { describe, expect, test } from "bun:test";
import { applySetup } from "../../src/rag/setup.ts";

const BADGER = { type: "command", command: "python3 .ai-badger/skills/ai-raccoon-memory/scripts/memory_context_hook.py", timeout: 100 };
const MARKERS = { type: "command", command: "python3 .ai-badger/skills/prompt-markers/scripts/user_prompt_hook.py" };

describe("applySetup", () => {
	test("removes the ai-badger memory hook and keeps every other hook", () => {
		const shared = { hooks: { UserPromptSubmit: [{ hooks: [MARKERS] }, { hooks: [BADGER] }], PreToolUse: [{ matcher: "Bash", hooks: [MARKERS] }] }, other: 1 };
		const out = applySetup(shared, {});
		expect(out.removed).toBe(1);
		expect(out.shared).toEqual({ hooks: { UserPromptSubmit: [{ hooks: [MARKERS] }], PreToolUse: [{ matcher: "Bash", hooks: [MARKERS] }] }, other: 1 });
	});

	test("a group that also holds another hook keeps that hook", () => {
		const out = applySetup({ hooks: { UserPromptSubmit: [{ hooks: [BADGER, MARKERS] }] } }, {});
		expect((out.shared as any).hooks.UserPromptSubmit).toEqual([{ hooks: [MARKERS] }]);
	});

	test("an event left empty is dropped", () => {
		const out = applySetup({ hooks: { UserPromptSubmit: [{ hooks: [BADGER] }] } }, {});
		expect((out.shared as any).hooks).toEqual({});
	});

	test("sets the env switch in the local settings, keeping existing env", () => {
		const out = applySetup({}, { env: { KEEP: "1" }, permissions: { allow: ["x"] } });
		expect(out.local).toEqual({ env: { KEEP: "1", AI_BADGER_MEMORY_CONTEXT: "0" }, permissions: { allow: ["x"] } });
	});

	test("is idempotent: a second run changes nothing", () => {
		const first = applySetup({ hooks: { UserPromptSubmit: [{ hooks: [BADGER] }] } }, {});
		const second = applySetup(first.shared, first.local);
		expect(second.removed).toBe(0);
		expect(second.changed).toBe(false);
		expect(second.shared).toEqual(first.shared);
		expect(second.local).toEqual(first.local);
	});

	test("settings without hooks pass through and do not crash", () => {
		const out = applySetup({ model: "x" }, { env: "not an object" } as never);
		expect(out.shared).toEqual({ model: "x" });
		expect((out.local as any).env).toEqual({ AI_BADGER_MEMORY_CONTEXT: "0" });
	});

	test("does not mutate its input", () => {
		const shared = { hooks: { UserPromptSubmit: [{ hooks: [BADGER] }] } };
		const copy = JSON.parse(JSON.stringify(shared));
		applySetup(shared, {});
		expect(shared).toEqual(copy);
	});
});
