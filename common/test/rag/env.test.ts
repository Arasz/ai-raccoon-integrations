import { describe, expect, test } from "bun:test";
import { withRaccoonEnv, withRaccoonEnvAliases } from "../../src/rag/env.ts";

describe("withRaccoonEnv", () => {
	test("a RACCOON_RAG name fills the legacy name the core reads", () => {
		const out = withRaccoonEnv({ RACCOON_RAG_MIN_WORDS: "9", RACCOON_RAG_PIPELINE: "1", RACCOON_RAG_JEV_MODEL: "m" });
		expect(out.PI_BADGER_MEM_RAG_MIN_WORDS).toBe("9");
		expect(out.PI_BADGER_QUERY_PIPELINE).toBe("1");
		expect(out.PI_BADGER_JEV_MODEL).toBe("m");
	});

	test("the new name wins over the legacy name", () => {
		const out = withRaccoonEnv({ RACCOON_RAG_MIN_WORDS: "9", PI_BADGER_MEM_RAG_MIN_WORDS: "3" });
		expect(out.PI_BADGER_MEM_RAG_MIN_WORDS).toBe("9");
	});

	test("a legacy name alone still works", () => {
		expect(withRaccoonEnv({ PI_BADGER_MEM_RAG_MODE: "off" }).PI_BADGER_MEM_RAG_MODE).toBe("off");
	});

	test("an empty new name does not mask a legacy value", () => {
		expect(withRaccoonEnv({ RACCOON_RAG_MODE: "", PI_BADGER_MEM_RAG_MODE: "off" }).PI_BADGER_MEM_RAG_MODE).toBe("off");
	});

	test("unrelated keys pass through and the input is not mutated", () => {
		const input = { RACCOON_RAG_MODE: "on", OPENROUTER_API_KEY: "k" };
		const out = withRaccoonEnv(input);
		expect(out.OPENROUTER_API_KEY).toBe("k");
		expect(Object.keys(input)).toEqual(["RACCOON_RAG_MODE", "OPENROUTER_API_KEY"]);
	});

	test("every legacy name in the core has a RACCOON_RAG alias", async () => {
		const types = await import("../../src/rag/types.ts");
		const legacy = Object.values(types).filter((v) => typeof v === "string" && v.startsWith("PI_BADGER_")) as string[];
		const probe = Object.fromEntries(withRaccoonEnvAliases().map(([n]) => [n, "x"]));
		const out = withRaccoonEnv(probe);
		for (const name of legacy) expect(out[name]).toBe("x");
	});
});
