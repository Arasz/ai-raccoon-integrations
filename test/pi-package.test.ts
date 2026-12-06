import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { pi?: { extensions?: string[] } };

test("the pi manifest names extension files that exist", () => {
  const extensions = manifest.pi?.extensions ?? [];
  expect(extensions.length).toBeGreaterThan(0);
  for (const path of extensions) expect(existsSync(join(root, path))).toBe(true);
});

test("the pi manifest lists both extensions the README documents", () => {
  expect(manifest.pi?.extensions).toEqual([
    "./harness/pi/src/mem-based-rag.ts",
    "./harness/pi/src/query-pipeline.ts",
  ]);
});
