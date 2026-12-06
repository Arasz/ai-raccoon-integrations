import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("every tracked test file is run by a step of the PR check", () => {
	const ci = read(".github/workflows/ci.yml");
	expect(ci).toContain("pull_request:");
	expect(ci).toContain("bun run test");

	const bunDirs = [...(JSON.parse(read("package.json")).scripts.test as string).matchAll(/\.\/(\S+)/g)].map((m) => `${m[1]}/`);
	const modDirs = [...ci.matchAll(/^\s*claude plugin test (\S+)\s*$/gm)].map((m) => `${m[1]}/`);
	const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.test.ts", "*.test.tsx"], { cwd: root, encoding: "utf8" })
		.split("\n")
		.filter(Boolean);

	expect(files.length).toBeGreaterThan(0);
	expect(files.filter((f) => ![...bunDirs, ...modDirs].some((dir) => f.startsWith(dir)))).toEqual([]);
});
