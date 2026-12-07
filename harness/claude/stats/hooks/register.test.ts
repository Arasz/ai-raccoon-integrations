import { expect, test } from "claude-code/testing";

type Entry = { value: unknown; version: number };
let kv = new Map<string, Entry>();
let failSet = false;
let outcome: Record<string, unknown> = { result: {} };
let statuses: (string | undefined)[] = [];
let drawn: (string | null)[] = [];
let ragFiles: Record<string, string> | null = null; // null: raccoon-rag has never run
let hookWrites: Record<string, string> = {}; // files raccoon-rag's prompt hook writes during the submit

/** Stands for the engine beneath the mod: a versioned store, the status line, the command table. */
function engine(on: (event: string, hook: (...a: any[]) => unknown) => unknown) {
  on("store.get", (_: unknown, e: any) => {
    const held = kv.get(e.key);
    return e.isVersioned ? { value: held?.value, version: held?.version ?? 0 } : { value: held?.value };
  });
  on("store.set", async (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    if (failSet) throw new Error("store locked");
    await Promise.resolve();
    const held = kv.get(e.key);
    const version = held?.version ?? 0;
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } };
    kv.set(e.key, { value: e.value, version: version + 1 });
    return { value: { isSet: true, version: version + 1 } };
  });
  on("command.register", () => ({ value: { command: "raccoon-stats" } }));
  on("ui.status", (_: unknown, e: { text?: string }) => {
    statuses.push(e.text);
    return { value: undefined };
  });
  on("process.hookEnv", () => ({ value: { CLAUDE_PLUGIN_DATA: "/data/raccoon-stats-m" } }));
  on("session.id", () => ({ value: "sess-1" }));
  on("fs.exists", (_: unknown, e: { path: string }) => ({
    value: ragFiles !== null && (e.path === "/data/raccoon-rag-m" || e.path in ragFiles),
  }));
  on("fs.read", (_: unknown, e: { path: string }) => ({ value: ragFiles![e.path] }));
  on("turn.complete", () => ({ text: "" }));
  on("prompt.submit", (_: unknown, e: { text: string }) => {
    if (ragFiles !== null) Object.assign(ragFiles, hookWrites);
    return { text: e.text };
  });
  on("session.start", (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }));
  on("tool.call", () => outcome);
  // Stands for the engine's own drawing of the status line.
  on("ui.render", ($: any, e: any) => {
    drawn.push(e.props.text);
    // Escape codes belong to `text` alone; an element child that holds one is refused.
    return h($.ui.resolve(e).Text, {}, "");
  });
}

async function start($: any, on: any) {
  kv = new Map();
  failSet = false;
  outcome = { result: {} };
  statuses = [];
  drawn = [];
  ragFiles = null;
  hookWrites = {};
  engine(on);
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
}

/** What the engine is asked to draw, under a statusLine command that printed `command`. */
async function statusLine($: any, command: string | null = null): Promise<string | null | undefined> {
  const ui = await $.ui.mount({
    plugin: "raccoon-stats",
    component: "StatusLine",
    surface: "terminal",
    props: { text: command, isManaged: false, isWorking: false, maxRows: 5, columns: 120 },
  });
  await ui.unmount();
  return drawn.at(-1);
}

const stored = () => JSON.parse(JSON.stringify(kv.get("raccoon-stats:v1")?.value));

test("counts ai-raccoon calls only, stores numbers and project ids only", async ($, on) => {
  await start($, on);

  await $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "secret words" });
  await $.tool.call({ tool: "mcp__ai-raccoon__add_memory", projectId: "p1", content: "secret note" });
  await $.tool.call({ tool: "Bash", command: "ls" });

  expect(stored()).toEqual({
    all: { search: 1, save: 1, decision: 0 },
    projects: { p1: { search: 1, save: 1, decision: 0 } },
  });
  expect(JSON.stringify(stored())).not.toContain("secret");
  expect(await statusLine($)).toBe("\x1b[94mmem\x1b[39m · session \x1b[22;97m?1 ↓1 ✓0\x1b[39;2m · all \x1b[22;97m?1 ↓1 ✓0\x1b[39;2m");
});

test("a denied call and a failed call are not counted", async ($, on) => {
  await start($, on);

  outcome = { deny: "no" };
  await $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "x" });
  outcome = { result: {}, isError: true };
  await $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "x" });

  expect(kv.has("raccoon-stats:v1")).toBe(false);
});

test("two calls at once both count", async ($, on) => {
  await start($, on);

  await Promise.all([
    $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "a" }),
    $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "b" }),
  ]);

  expect(stored().all.search).toBe(2);
});

test("a store that cannot be written leaves the tool result alone", async ($, on) => {
  await start($, on);
  failSet = true;
  outcome = { result: { ok: 1 } };

  const result = await $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "a" });

  expect(result).toMatchObject({ result: { ok: 1 } });
});

test("the line goes under a statusLine command's output, never into a pinned notice", async ($, on) => {
  await start($, on);

  expect(await statusLine($, "main | 12%")).toBe("main | 12%\n\x1b[94mmem\x1b[39m · session \x1b[22;97m?0 ↓0 ✓0\x1b[39;2m · all \x1b[22;97m?0 ↓0 ✓0\x1b[39;2m");
  expect(statuses).toEqual([]);
});

const USED = "/data/raccoon-rag-m/used/sess-1.json";
const INJECTED = "/data/raccoon-rag-m/injected/sess-1.jsonl";

/** One injection record as raccoon-rag logs it. */
const injection = (...hashes: string[]) => JSON.stringify({ ts: 1, entries: hashes.map((hash) => ({ hash, path: "" })) }) + "\n";

test("the line ends with this session's rag entries and the share used", async ($, on) => {
  await start($, on);
  ragFiles = { [INJECTED]: injection("a", "b", "c", "d", "e", "f", "g", "h"), [USED]: JSON.stringify({ injected: 8, used: 2, weak: 1 }) };
  await $.turn.complete({ answer: "done" });
  expect(await statusLine($, "")).toContain("· rag \x1b[22;97m8 25%\x1b[39;2m");
});

test("raccoon-rag with nothing injected yet reads rag 0", async ($, on) => {
  await start($, on);
  ragFiles = {};
  await $.turn.complete({ answer: "done" });
  expect(await statusLine($, "")).toContain("· rag \x1b[22;97m0\x1b[39;2m");
  expect(await statusLine($, "")).not.toContain("%");
});

test("before the used count exists the line shows the distinct entries injected, with no share", async ($, on) => {
  await start($, on);
  // Two records share a hash, and a write cut short sits between them.
  ragFiles = { [INJECTED]: injection("a", "b") + '{"ts":2,"ent\n' + injection("b", "c") };
  await $.turn.complete({ answer: "done" });
  expect(await statusLine($, "")).toContain("· rag \x1b[22;97m3\x1b[39;2m");
  expect(await statusLine($, "")).not.toContain("%");
});

test("the entry count follows the injected log when the used count is older", async ($, on) => {
  await start($, on);
  ragFiles = { [INJECTED]: injection("a", "b", "c"), [USED]: JSON.stringify({ injected: 2, used: 1, weak: 0 }) };
  await $.turn.complete({ answer: "done" });
  expect(await statusLine($, "")).toContain("· rag \x1b[22;97m3 50%\x1b[39;2m");
});

test("a prompt shows the entries its own hook injected", async ($, on) => {
  await start($, on);
  ragFiles = {};
  hookWrites = { [INJECTED]: injection("a", "b") };
  await $.prompt.submit({ text: "how does the bank work" });
  expect(await statusLine($, "")).toContain("· rag \x1b[22;97m2\x1b[39;2m");
});

test("without raccoon-rag the line has no rag part", async ($, on) => {
  await start($, on);
  await $.turn.complete({ answer: "done" });
  expect(await statusLine($, "")).not.toContain("rag");
});
