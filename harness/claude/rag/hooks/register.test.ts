import { expect, test } from "claude-code/testing";
import { planKey } from "../common/rag/plan-file.ts";

const PROMPT = "why does the sync retry loop give up after three attempts in the cloud path";
const GOOD_PLAN = JSON.stringify({ concepts: [{ name: "c", queries: ["retry loop attempts", "cloud sync give up"] }] });

let writes: Record<string, string> = {};
let modelCalls = 0;
let modelReply: () => Promise<unknown> = async () => ({ isAnswered: true, text: GOOD_PLAN });
let files: Record<string, string> = {};
let statuses: (string | undefined)[] = [];
let sleepEnds = false;
let hookEnv: Record<string, string> | "fail" = { CLAUDE_PLUGIN_DATA: "/data" };

/** Stands for the engine beneath the mod. */
function engine(on: (event: string, hook: (...a: any[]) => unknown) => unknown) {
  on("process.hookEnv", () => (hookEnv === "fail" ? Promise.reject(new Error("no data folder")) : { value: hookEnv }));
  on("session.id", () => ({ value: "sess-1" }));
  on("model.complete", async () => {
    modelCalls += 1;
    return { value: await modelReply() };
  });
  on("fs.write", (_: unknown, e: { path: string; text: string }) => {
    writes[e.path] = e.text;
    return { value: undefined };
  });
  on("fs.read", (_: unknown, e: { path: string }) => {
    const text = files[e.path];
    if (text === undefined) throw new Error("missing");
    return { value: text };
  });
  on("clock.sleep", () => (sleepEnds ? { value: undefined } : new Promise(() => {})));
  on("ui.status", (_: unknown, e: { text?: string }) => {
    statuses.push(e.text);
    return { value: undefined };
  });
  on("prompt.submit", (_: unknown, e: unknown) => e);
  on("turn.complete", () => ({ text: "done" }));
}

function reset($: any, on: any) {
  writes = {};
  modelCalls = 0;
  modelReply = async () => ({ isAnswered: true, text: GOOD_PLAN });
  files = {};
  statuses = [];
  hookEnv = { CLAUDE_PLUGIN_DATA: "/data" };
  sleepEnds = false;
  engine(on);
}

test("a substantial prompt gets a plan file under the key the hook computes", async ($, on) => {
  reset($, on);
  await $.prompt.submit({ text: PROMPT });
  const file = `/data/plans/${planKey("sess-1", PROMPT)}.json`;
  expect(Object.keys(writes)).toEqual([file]);
  expect(JSON.parse(writes[file]!)).toEqual(JSON.parse(GOOD_PLAN));
});

test("a short prompt, a slash command and a control word cost no model call", async ($, on) => {
  reset($, on);
  for (const text of ["yes", "ok thanks", "/compact"]) await $.prompt.submit({ text });
  expect(modelCalls).toBe(0);
  expect(writes).toEqual({});
});

test("a refused, empty or garbled reply writes no plan and the prompt goes on", async ($, on) => {
  reset($, on);
  for (const reply of [{ isAnswered: false, reason: "api-error" }, { isAnswered: true, text: "no json here" }, { isAnswered: true, text: JSON.stringify({ concepts: [] }) }]) {
    modelReply = async () => reply;
    await $.prompt.submit({ text: PROMPT });
  }
  expect(writes).toEqual({});
});

test("a model that throws or a missing data folder writes nothing and does not break the prompt", async ($, on) => {
  reset($, on);
  modelReply = async () => {
    throw new Error("boom");
  };
  await $.prompt.submit({ text: PROMPT });
  modelReply = async () => ({ isAnswered: true, text: GOOD_PLAN });
  hookEnv = "fail";
  await $.prompt.submit({ text: PROMPT });
  expect(writes).toEqual({});
});

test("the turn end shows the used counts", async ($, on) => {
  reset($, on);
  files["/data/used/sess-1.json"] = JSON.stringify({ injected: 5, used: 2, weak: 1 });
  await $.turn.complete({ answer: "done" });
  expect(statuses.at(-1)).toBe("memory 5 injected, 2 used, 1 named");
});

test("the turn end with no counts leaves the status alone", async ($, on) => {
  reset($, on);
  await $.turn.complete({ answer: "done" });
  expect(statuses).toEqual([]);
});

test("a model that answers after the cap writes no plan and the prompt goes on", async ($, on) => {
  reset($, on);
  modelReply = () => new Promise(() => {});
  sleepEnds = true;
  await $.prompt.submit({ text: PROMPT });
  expect(modelCalls).toBe(1);
  expect(writes).toEqual({});
});
