// Copies common/src into each Claude plugin; the plugin cache holds only the plugin directory.
// Usage: bun scripts/sync-common.ts [--check] [--root <repository>]
import { cpSync, existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const SOURCE = "common/src";
const COPIES = ["harness/claude/skills/common", "harness/claude/stats/common", "harness/claude/rag/common"];

/** Every non-directory entry below `dir`, as sorted relative paths. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => !lstatSync(join(dir, path)).isDirectory())
    .sort();
}

function drift(source: string, copy: string): string[] {
  const wanted = files(source);
  const present = new Set(files(copy));
  const lines: string[] = [];
  for (const path of wanted) {
    if (!present.delete(path)) lines.push(`missing: ${path}`);
    else if (
      !lstatSync(join(copy, path)).isFile() ||
      !readFileSync(join(source, path)).equals(readFileSync(join(copy, path)))
    ) lines.push(`changed: ${path}`);
  }
  for (const path of present) lines.push(`extra: ${path}`);
  return lines;
}

function main(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    options: { check: { type: "boolean" }, root: { type: "string" } },
  });
  const root = resolve(values.root ?? join(import.meta.dir, ".."));
  const source = join(root, SOURCE);

  if (files(source).length === 0) throw new Error(`nothing to copy: ${SOURCE} is empty or missing`);

  if (values.check) {
    let drifted = 0;
    for (const target of COPIES) {
      const lines = drift(source, join(root, target));
      for (const line of lines) console.log(`${target}: ${line}`);
      if (lines.length > 0) {
        console.log(`${target} differs from ${SOURCE}; run: bun run sync`);
        drifted = 1;
      }
    }
    return drifted;
  }

  for (const target of COPIES) {
    const copy = join(root, target);
    rmSync(copy, { recursive: true, force: true });
    cpSync(source, copy, { recursive: true });
  }
  return 0;
}

try {
  process.exit(main(process.argv.slice(2)));
} catch (error) {
  console.error(`sync-common: ${(error as Error).message}`);
  process.exit(2);
}
