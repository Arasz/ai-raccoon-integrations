import { describe, expect, test } from "bun:test";
import { type CliResult, type ProjectIdCli, resolveProjectId } from "../src/project-id.ts";
import * as fx from "./fixtures/project-id.ts";

const FILE_ID = "11111111-2222-4333-8444-555555555555";
const NEW_ID = "99999999-2222-4333-8444-555555555555";

/** A fake CLI that records every call; a call with no scripted answer fails the test. */
function fake(answers: { check?: CliResult; get?: CliResult; register?: CliResult }) {
  const calls: string[] = [];
  const answer = (call: string, value?: CliResult) => {
    calls.push(call);
    if (!value) throw new Error(`unexpected call: ${call}`);
    return Promise.resolve(value);
  };
  const cli: ProjectIdCli = {
    check: (id) => answer(`check ${id}`, answers.check),
    getByName: (name) => answer(`get ${name}`, answers.get),
    register: (id, name) => answer(`register ${id} ${name}`, answers.register),
  };
  return { cli, calls };
}

const input = { repoName: "example-repo", register: false, newId: () => NEW_ID };

describe("resolveProjectId", () => {
  test("a known file id gives the canonical name that check prints, with no further call", async () => {
    const { cli, calls } = fake({ check: fx.checkKnown });
    expect(await resolveProjectId({ ...input, fileId: `${FILE_ID}\n` }, cli)).toEqual({
      kind: "resolved",
      projectId: "example-repo",
      source: "file",
    });
    expect(calls).toEqual([`check ${FILE_ID}`]);
  });

  test("an unknown file id falls back to the repository name and reports the stale id", async () => {
    const { cli, calls } = fake({ check: fx.checkUnknown, get: fx.getFound });
    expect(await resolveProjectId({ ...input, fileId: FILE_ID }, cli)).toEqual({
      kind: "resolved",
      projectId: "example-repo",
      source: "name",
      fileId: { id: FILE_ID, status: "unknown" },
    });
    expect(calls).toEqual([`check ${FILE_ID}`, "get example-repo"]);
  });

  test("without a file id it looks up the name", async () => {
    const { cli } = fake({ get: fx.getFound });
    expect(await resolveProjectId(input, cli)).toMatchObject({ kind: "resolved", source: "name" });
  });

  test("several projects under one name are listed, never picked, even with --register", async () => {
    const { cli, calls } = fake({ get: fx.getSeveral });
    expect(await resolveProjectId({ ...input, register: true }, cli)).toEqual({
      kind: "ambiguous",
      name: "example-repo",
      candidates: ["aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"],
    });
    expect(calls).toEqual(["get example-repo"]);
  });

  test("nothing found is 'unregistered' and nothing is registered without the flag", async () => {
    const { cli, calls } = fake({ check: fx.checkUnknown, get: fx.getNone });
    expect(await resolveProjectId({ ...input, fileId: FILE_ID }, cli)).toEqual({
      kind: "unregistered",
      name: "example-repo",
      fileId: { id: FILE_ID, status: "unknown" },
    });
    expect(calls.some((call) => call.startsWith("register"))).toBe(false);
  });

  test("register reuses the unregistered uuid from the file", async () => {
    const { cli, calls } = fake({ check: fx.checkUnknown, get: fx.getNone, register: fx.registered(FILE_ID) });
    expect(await resolveProjectId({ ...input, fileId: FILE_ID, register: true }, cli)).toEqual({
      kind: "registered",
      projectId: FILE_ID,
      already: false,
    });
    expect(calls).toContain(`register ${FILE_ID} example-repo`);
  });

  test.each([
    ["retired", fx.checkRetired, FILE_ID],
    ["not a uuid", fx.checkUnknown, "old-folder-name"],
  ])("register mints a new uuid when the file id is %s", async (_, check, fileId) => {
    const { cli, calls } = fake({ check, get: fx.getNone, register: fx.registered(NEW_ID) });
    await resolveProjectId({ ...input, fileId, register: true }, cli);
    expect(calls).toContain(`register ${NEW_ID} example-repo`);
  });

  test("register reports an id that was already there", async () => {
    const { cli } = fake({ get: fx.getNone, register: fx.alreadyRegistered("example-repo") });
    expect(await resolveProjectId({ ...input, register: true }, cli)).toEqual({
      kind: "registered",
      projectId: "example-repo",
      already: true,
    });
  });

  test("a file value that could be read as an option is not passed to the CLI", async () => {
    const { cli, calls } = fake({ get: fx.getFound });
    await resolveProjectId({ ...input, fileId: "--help" }, cli);
    expect(calls).toEqual(["get example-repo"]);
  });

  test.each([
    ["check", { check: fx.serverTooOld }],
    ["get", { check: fx.checkUnknown, get: fx.serverTooOld }],
    ["register", { check: fx.checkUnknown, get: fx.getNone, register: fx.serverTooOld }],
  ])("an unexpected exit code from %s stops with the error line, without log noise", async (_, answers) => {
    const { cli } = fake(answers);
    expect(await resolveProjectId({ ...input, fileId: FILE_ID, register: true }, cli)).toEqual({
      kind: "error",
      code: 57,
      message: "ai-raccoon: the server has no /projects endpoint",
    });
  });

  test("exit 0 with output it cannot read is an error, not a project id", async () => {
    const { cli } = fake({ check: { code: 0, stdout: "something else\n", stderr: "" } });
    expect(await resolveProjectId({ ...input, fileId: FILE_ID }, cli)).toMatchObject({ kind: "error" });
  });
});
