import { afterEach, describe, expect, test } from "bun:test";
import { readConfig } from "../src/mem-based-rag.ts";

const KEYS = ["RACCOON_RAG_MIN_WORDS", "PI_BADGER_MEM_RAG_MIN_WORDS", "RACCOON_RAG", "PI_BADGER_MEM_RAG", "RACCOON_RAG_BIN"];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
	for (const k of KEYS) {
		if (saved[k] === undefined) delete process.env[k];
		else process.env[k] = saved[k];
	}
});

describe("pi extension reads RACCOON_RAG_* names", () => {
	test("RACCOON_RAG_MIN_WORDS sets the word floor", () => {
		process.env["RACCOON_RAG_MIN_WORDS"] = "9";
		expect(readConfig(undefined).minWords).toBe(9);
	});

	test("the new name wins over the legacy name", () => {
		process.env["RACCOON_RAG_MIN_WORDS"] = "9";
		process.env["PI_BADGER_MEM_RAG_MIN_WORDS"] = "3";
		expect(readConfig(undefined).minWords).toBe(9);
	});

	test("the legacy name alone still works", () => {
		delete process.env["RACCOON_RAG_MIN_WORDS"];
		process.env["PI_BADGER_MEM_RAG_MIN_WORDS"] = "4";
		expect(readConfig(undefined).minWords).toBe(4);
	});

	test("RACCOON_RAG=0 turns it off and RACCOON_RAG_BIN picks the binary", () => {
		process.env["RACCOON_RAG"] = "0";
		process.env["RACCOON_RAG_BIN"] = "/x/racmem";
		const cfg = readConfig(undefined);
		expect(cfg.enabled).toBe(false);
		expect(cfg.bin).toBe("/x/racmem");
	});
});
