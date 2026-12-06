// Adds, updates or removes the ai-raccoon rules block in an agent instructions file.
//   agent-rules.ts [--dir <path>] [--project-id <id>] [--remove] [--write]
// Prints a diff; writes only with --write.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { removeRules, upsertRules } from "../../../common/agent-rules.ts";
import { findRepo } from "../../../lib/repo.ts";

/** One hunk: the changes this script makes are always one block of lines. */
function diff(path: string, before: string, after: string): string {
  const a = before ? before.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  const b = after ? after.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  const from = Math.max(0, head - 3);
  const context = (lines: string[]) => lines.map((line) => ` ${line}`);
  return [
    `--- ${path}`,
    `+++ ${path}`,
    `@@ line ${from + 1} @@`,
    ...context(a.slice(from, head)),
    ...a.slice(head, a.length - tail).map((line) => `-${line}`),
    ...b.slice(head, b.length - tail).map((line) => `+${line}`),
    ...context(a.slice(a.length - tail, a.length - tail + 3)),
  ].join("\n");
}

function main(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      dir: { type: "string" },
      "project-id": { type: "string" },
      remove: { type: "boolean" },
      write: { type: "boolean" },
    },
  });
  const repo = findRepo(values.dir ?? process.cwd());
  const badger = join(repo.top, ".ai-badger", "CLAUDE.md");
  const inRepo = existsSync(badger);
  const target = inRepo ? badger : join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "CLAUDE.md");
  const projectId = values["project-id"];

  if (!values.remove && inRepo && !projectId) {
    throw new Error(`${badger} is a project file: pass --project-id (the project-id skill finds it)`);
  }
  if (!inRepo && projectId) {
    throw new Error(`no .ai-badger/CLAUDE.md here, so the target is ${target}, which applies to every project: leave out --project-id`);
  }

  const before = existsSync(target) ? readFileSync(target, "utf8") : "";
  const result = values.remove ? removeRules(before) : upsertRules(before, { projectId, keep: inRepo });

  console.log(`target: ${target}`);
  if (result.kind === "present") {
    console.log(`ai-raccoon rules are already in this file ('${result.found}'). Nothing added.`);
    return 0;
  }
  if (result.kind === "unchanged") {
    console.log("no change");
    return 0;
  }
  console.log(diff(target, before, result.text));
  if (!values.write) {
    console.log("not written: run again with --write.");
    return 0;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, result.text);
  console.log("written");
  if (inRepo) {
    console.log("The root CLAUDE.md is a generated copy: it gets this change at the next ai-badger re-scaffold.");
  }
  return 0;
}

try {
  process.exit(main(process.argv.slice(2)));
} catch (error) {
  console.error(`agent-rules: ${(error as Error).message}`);
  process.exit(1);
}
