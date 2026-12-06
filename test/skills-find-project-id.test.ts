// A small model does not chain to a second skill, so each skill runs the id script itself.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const skills = join(import.meta.dir, "..", "harness", "claude", "skills", "skills");
const COMMAND = 'bun "${CLAUDE_SKILL_DIR}/../project-id/scripts/project-id.ts"';

test.each(["search", "save", "record-decision"])("%s runs the project id script directly", (name) => {
  expect(readFileSync(join(skills, name, "SKILL.md"), "utf8")).toContain(COMMAND);
  expect(existsSync(join(skills, name, "..", "project-id", "scripts", "project-id.ts"))).toBe(true);
});
