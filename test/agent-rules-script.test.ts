import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, lstatSync, readdirSync, rmSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { plugin, sandbox } from "./helpers.ts";

const script = join(plugin, "skills", "agent-rules", "scripts", "agent-rules.ts");
const badger = "example-repo/.ai-badger/CLAUDE.md";
const user = "config/CLAUDE.md";
const doc = "# Example\n\nBe brief.\n";
let box: ReturnType<typeof sandbox>;
beforeEach(() => (box = sandbox()));
afterEach(() => rmSync(box.root, { recursive: true, force: true }));

describe("agent-rules script", () => {
  test("by default prints a diff of the ai-badger file and writes nothing", () => {
    box.put(badger, doc);
    const result = box.run(script, ["--project-id", "example-repo"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("+<!-- ai-raccoon:start -->");
    expect(result.out).toContain("+<!-- ai-badger:keep-start -->");
    expect(result.out).toContain(".ai-badger/CLAUDE.md");
    expect(box.read(badger)).toBe(doc);
  });

  test("--write writes once; the second run says nothing changed", () => {
    box.put(badger, doc);
    box.run(script, ["--project-id", "example-repo", "--write"]);
    const written = box.read(badger);
    expect(written).toContain("`example-repo`");
    expect(box.run(script, ["--project-id", "example-repo", "--write"]).out).toContain("no change");
    expect(box.read(badger)).toBe(written);
    expect(box.exists(user)).toBe(false);
  });

  test("the ai-badger file needs a project id", () => {
    box.put(badger, doc);
    const result = box.run(script, ["--write"]);
    expect(result.code).toBe(1);
    expect(box.read(badger)).toBe(doc);
  });

  test("without ai-badger it targets the user file, with no keep markers", () => {
    expect(box.run(script, ["--write"]).code).toBe(0);
    expect(box.read(user)).toStartWith("<!-- ai-raccoon:start -->");
    expect(box.read(user)).not.toContain("ai-badger");
  });

  test("the user file takes no project id, since it applies to every project", () => {
    expect(box.run(script, ["--project-id", "example-repo", "--write"]).code).toBe(1);
    expect(box.exists(user)).toBe(false);
  });

  test("existing ai-badger rules are reported and the file is left alone", () => {
    const section = `${doc}\n<!-- ai-raccoon MCP tools -->\n## MCP Tools: ai-raccoon\n`;
    box.put(badger, section);
    const result = box.run(script, ["--project-id", "example-repo", "--write"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("already");
    expect(box.read(badger)).toBe(section);
  });

  test("--remove --write restores the file", () => {
    box.put(badger, doc);
    box.run(script, ["--project-id", "example-repo", "--write"]);
    expect(box.run(script, ["--remove", "--write"]).code).toBe(0);
    expect(box.read(badger)).toBe(doc);
  });

  test("--write replaces the file in one step and keeps its mode", () => {
    box.put(user, doc);
    chmodSync(join(box.root, user), 0o600);
    const before = statSync(join(box.root, user)).ino;
    expect(box.run(script, ["--write"]).code).toBe(0);
    const after = statSync(join(box.root, user));
    expect(after.ino).not.toBe(before);
    expect(after.mode & 0o777).toBe(0o600);
    expect(readdirSync(box.config)).toEqual(["CLAUDE.md"]);
  });

  test.each([
    ["an existing", true],
    ["a missing", false],
  ])("a symlink to %s file stays a link and its target gets the block", (_, exists) => {
    box.put("dotfiles/keep", "");
    if (exists) box.put("dotfiles/CLAUDE.md", doc);
    symlinkSync("../dotfiles/CLAUDE.md", join(box.root, user));
    expect(box.run(script, ["--write"]).code).toBe(0);
    expect(lstatSync(join(box.root, user)).isSymbolicLink()).toBe(true);
    expect(box.read("dotfiles/CLAUDE.md")).toContain("<!-- ai-raccoon:start -->");
  });

  test("an unpaired marker is refused", () => {
    box.put(user, "<!-- ai-raccoon:start -->\n");
    const result = box.run(script, ["--write"]);
    expect(result.code).toBe(1);
    expect(result.err).toContain("no end marker");
    expect(box.read(user)).toBe("<!-- ai-raccoon:start -->\n");
  });
});
