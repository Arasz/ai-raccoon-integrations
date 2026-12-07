import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { git, plugin, sandbox, type Scenario } from "./helpers.ts";

const script = join(plugin, "skills", "project-id", "scripts", "project-id.ts");
const FILE_ID = "11111111-2222-4333-8444-555555555555";
const notFound: Scenario = {
  "project id check": [{ code: 18, stdout: `unknown ${FILE_ID}\n` }],
  "project id get": [{ code: 18, stderr: "racmem: no project is registered under the name 'example-repo'\n" }],
};
let box: ReturnType<typeof sandbox>;
beforeEach(() => (box = sandbox()));
afterEach(() => rmSync(box.root, { recursive: true, force: true }));

const verbs = () => box.calls().map((call) => call.join(" "));

describe("project-id resolve", () => {
  test("uses the main checkout name inside a linked worktree, never the folder name", () => {
    git(box.repo, "worktree", "add", "-q", join(box.root, "task-42"));
    const result = box.run(script, [], { "project id get": [{ stdout: "example-repo\n" }] }, join(box.root, "task-42"));
    expect(result.code).toBe(0);
    expect(result.out).toContain("projectId: example-repo");
    expect(verbs()).toEqual(["--quiet project id get --name=example-repo"]);
  });

  test("reads .ai-badger/project-id from a subdirectory and prints the canonical name", () => {
    box.put("example-repo/.ai-badger/project-id", `${FILE_ID}\n`);
    box.put("example-repo/src/x", "");
    const result = box.run(script, [], { "project id check": [{ stdout: "known canonical-name\n" }] }, join(box.repo, "src"));
    expect(result.out).toContain("projectId: canonical-name");
    expect(verbs()).toEqual([`--quiet project id check ${FILE_ID}`]);
  });

  test("in a worktree it reads an id file that only the main checkout has", () => {
    git(box.repo, "worktree", "add", "-q", join(box.root, "task-42"));
    box.put("example-repo/.ai-badger/project-id", FILE_ID);
    box.run(script, [], { "project id check": [{ stdout: "known canonical-name\n" }] }, join(box.root, "task-42"));
    expect(verbs()).toEqual([`--quiet project id check ${FILE_ID}`]);
  });

  test("outside git it uses the directory name", () => {
    box.put("plain-dir/x", "");
    box.run(script, [], { "project id get": [{ stdout: "plain-dir\n" }] }, join(box.root, "plain-dir"));
    expect(verbs()).toEqual(["--quiet project id get --name=plain-dir"]);
  });

  test("a bank location goes before the verb of every lookup", () => {
    box.run(script, ["--data-root", box.dataRoot, "--port", "55123"], notFound);
    expect(verbs().length).toBeGreaterThan(0);
    for (const call of verbs()) expect(call).toStartWith(`--quiet --data-root ${box.dataRoot} --port 55123 project id `);
  });

  test("not registered: exit 18, says how, registers nothing", () => {
    const result = box.run(script, [], notFound);
    expect(result.code).toBe(18);
    expect(result.out).toContain("not registered");
    expect(result.out).toContain("--register");
    expect(verbs().some((call) => call.includes("register "))).toBe(false);
  });

  test("--register registers under the repository name", () => {
    box.put("example-repo/.ai-badger/project-id", FILE_ID);
    const result = box.run(script, ["--register"], { ...notFound, "project id register": [{ stdout: `registered ${FILE_ID}\n` }] });
    expect(result.code).toBe(0);
    expect(verbs()).toContain(`--quiet project id register ${FILE_ID} --name=example-repo`);
  });

  test("a missing CLI is reported, with a non-zero exit", () => {
    const result = box.run(script, ["--bin", join(box.root, "nope")], {});
    expect(result.code).toBe(1);
    expect(result.err).toContain("cannot run");
  });
});

describe("project-id alias", () => {
  const mapPath = "data/project-id-map.json";
  const diagnose = { "repair project-ids --diagnose": [{ stdout: "project-ids repair: 2 id(s) censused\n" }] };
  const alias = (...flags: string[]) => ["alias", "old-id", "example-repo", "--data-root", box.dataRoot, ...flags];
  const applying: Scenario = {
    ...diagnose,
    "project id check example-repo": [{ stdout: "known example-repo\n" }],
    "project id check old-id": [{ stdout: "known old-id\n" }, { stdout: "known example-repo\n" }],
    "repair project-ids --apply": [{ stdout: "project-ids repair: summary — converged\n" }],
  };

  test("without flags it prints the entry, diagnoses, and changes nothing", () => {
    const result = box.run(script, alias(), diagnose);
    expect(result.code).toBe(0);
    expect(result.out).toContain('"Alias": "old-id"');
    expect(result.out).toContain("2 id(s) censused");
    expect(result.out).toContain("not written");
    expect(box.exists(mapPath)).toBe(false);
    expect(verbs().length).toBe(1);
    expect(verbs()[0]).toContain("repair project-ids --diagnose --map");
    expect(verbs()[0]).toStartWith(`--quiet --data-root ${box.dataRoot}`);
  });

  test("--write saves the map and keeps a backup, but never applies", () => {
    const before = JSON.stringify({ Aliases: [], Canonicals: ["x"], Dropped: [] });
    box.put(mapPath, before);
    box.run(script, alias("--write"), diagnose);
    expect(JSON.parse(box.read(mapPath)).Aliases).toEqual([{ Alias: "old-id", Canonical: "example-repo" }]);
    expect(box.read(`${mapPath}.bak`)).toBe(before);
    expect(verbs().some((call) => call.includes("--apply"))).toBe(false);
  });

  test("a later --write keeps the first backup and makes another one", () => {
    const first = JSON.stringify({ Aliases: [], Canonicals: ["x"], Dropped: [] });
    box.put(mapPath, first);
    box.run(script, alias("--write"), diagnose);
    const second = box.read(mapPath);
    box.run(script, ["alias", "older-id", "example-repo", "--data-root", box.dataRoot, "--write"], diagnose);
    expect(box.read(`${mapPath}.bak`)).toBe(first);
    const others = readdirSync(box.dataRoot).filter((file) => file.endsWith(".bak") && file !== "project-id-map.json.bak");
    expect(others.map((file) => box.read(`data/${file}`))).toEqual([second]);
  });

  test("--apply refuses a winner that is itself an alias", () => {
    const result = box.run(script, alias("--apply"), { ...applying, "project id check example-repo": [{ stdout: "known other-name\n" }] });
    expect(result.code).toBe(1);
    expect(verbs().some((call) => call.includes("--apply"))).toBe(false);
    expect(box.exists(mapPath)).toBe(false);
  });

  test("a failed repair exits 1 even when the alias became active", () => {
    const result = box.run(script, alias("--apply"), { ...applying, "repair project-ids --apply": [{ code: 44, stderr: "racmem: stuck\n" }] });
    expect(result.code).toBe(1);
    expect(result.out).toContain("alias active");
    expect(result.err).toContain("apply exit 44: racmem: stuck");
  });

  test("--apply writes, applies and confirms the alias with check", () => {
    const result = box.run(script, alias("--apply"), applying);
    expect(result.code).toBe(0);
    expect(result.out).toContain("alias active");
    expect(box.exists(mapPath)).toBe(true);
    expect(verbs().some((call) => call.endsWith("repair project-ids --apply --map " + join(box.dataRoot, "project-id-map.json")))).toBe(true);
  });

  test("--apply that records no alias is reported as a failure", () => {
    const result = box.run(script, alias("--apply"), { ...applying, "project id check old-id": [{ code: 18, stdout: "unknown old-id\n" }] });
    expect(result.code).toBe(1);
    expect(result.out).toContain("alias NOT active");
  });

  test("--apply refuses a winner that racmem does not know", () => {
    const result = box.run(script, alias("--apply"), { ...applying, "project id check example-repo": [{ code: 18, stdout: "unknown example-repo\n" }] });
    expect(result.code).toBe(1);
    expect(verbs().some((call) => call.includes("--apply"))).toBe(false);
    expect(box.exists(mapPath)).toBe(false);
  });

  test("--apply refuses a map with Dropped ids, because applying deletes them", () => {
    box.put(mapPath, JSON.stringify({ Aliases: [], Canonicals: [], Dropped: ["junk"] }));
    const result = box.run(script, alias("--apply"), applying);
    expect(result.code).toBe(1);
    expect(result.err).toContain("Dropped");
    expect(verbs().some((call) => call.includes("--apply"))).toBe(false);
  });

  test("a map it cannot read is left alone", () => {
    box.put(mapPath, "not json");
    const result = box.run(script, alias("--write"), diagnose);
    expect(result.code).toBe(1);
    expect(box.read(mapPath)).toBe("not json");
  });

  test("an unknown flag is refused before any call", () => {
    expect(box.run(script, alias("--aply"), diagnose).code).toBe(1);
    expect(box.calls()).toEqual([]);
  });
});
