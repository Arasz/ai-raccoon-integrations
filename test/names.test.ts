import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

/** Old spellings that name something outside this repository, so they stay. */
const kept = [
  /\.ai-raccoon/g, // the server's data folder
  /mcp__(?:plugin_p_)?ai[-_]raccoon__/g, // the MCP server key in client configs
  /ai\[-_\]raccoon/g, // the matcher for that key
  /server key `ai-raccoon`/g,
  /ai-raccoon:(?:start|end)/g, // blocks already written into users' agent files
  /Memory context \(ai-raccoon/g, // the header ai-badger's hook writes
  /RiderProjects\/ai-raccoon\/|projectId: "ai-raccoon"/g, // a local folder and its project id
  /AIRACCOON_/g, // the server's environment variables
  /src\/AiRaccoon\//g, // source paths in the server repository
  /(?:\.\.\/)+ai-raccoon"/g, // the server checkout's folder name
];

/** The two tests that spell the old name on purpose. */
const exempt = new Set(["test/names.test.ts", "common/test/old-name.test.ts"]);

test("the repository uses only the racmem name", () => {
  const files = Bun.spawnSync(["git", "ls-files"], { cwd: root }).stdout.toString().split("\n");
  const found: string[] = [];
  for (const file of files) {
    if (!file || exempt.has(file)) continue;
    const text = kept.reduce((t, p) => t.replace(p, ""), `${file}\n${readFileSync(join(root, file), "utf8")}`);
    text.split("\n").forEach((line, i) => {
      if (/raccoon/i.test(line)) found.push(`${file}:${i}: ${line.trim().slice(0, 90)}`);
    });
  }
  expect(found).toEqual([]);
});
