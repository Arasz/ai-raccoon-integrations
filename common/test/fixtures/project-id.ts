import type { CliResult } from "../../src/project-id.ts";

// Every call passes --quiet: the result line is on stdout, an "ai-raccoon:" error line is on stderr,
// and there are no log lines.
// checkKnown, checkUnknown, checkRetired, getFound, getNone: captured from ai-raccoon 2.10.4
// read-only runs, with ids and names replaced by placeholders.
const result = (code: number, stdout: string, stderr = ""): CliResult => ({ code, stdout, stderr });

export const checkKnown = result(0, "known example-repo\n");
export const checkUnknown = result(18, "unknown 11111111-2222-4333-8444-555555555555\n");
export const checkRetired = result(18, "retired 00000000-0000-4000-8000-000000000000\n");
export const getFound = result(0, "example-repo\n");
export const getNone = result(18, "", "ai-raccoon: no project is registered under the name 'example-repo'\n");

// Not captured, because no ambiguous name was available: shape read from the ai-raccoon source.
export const getSeveral = result(
  19,
  "",
  "ai-raccoon: 2 projects are registered under the name 'example-repo'; pick one of:\n" +
    "aaaaaaaa-0000-4000-8000-000000000001\nbbbbbbbb-0000-4000-8000-000000000002\n",
);
// Not captured, because register writes to the bank: shapes read from the ai-raccoon source.
export const registered = (id: string) => result(0, `registered ${id}\n`);
export const alreadyRegistered = (id: string) => result(0, `already registered ${id}\n`);
// Not captured: exit code 57 is from the ai-raccoon source, the message text is invented.
export const serverTooOld = result(57, "", "ai-raccoon: the server has no /projects endpoint\n");
