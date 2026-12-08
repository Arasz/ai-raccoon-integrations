import { describe, expect, test } from "bun:test";
import { classify, emptyStats, formatStatus, load, MAX_PROJECTS, OTHER, persisted, projectOf, record, type Kind } from "../src/stats";

describe("classify", () => {
  test.each([
    ["mcp__ai-raccoon__query", "search"],
    ["mcp__ai_raccoon__query_decisions", "search"],
    ["mcp__plugin_racmem_racmem__add_memory", "save"],
    ["mcp__ai-raccoon__share_memory", "save"],
    ["mcp__ai-raccoon__ingest", "save"],
    ["mcp__ai-raccoon__record_decision", "decision"],
    ["mcp__ai-raccoon__transition_decision", "decision"],
    ["mcp__ai-raccoon__get_decision", "decision"],
    ["mcp__plugin_my_plugin_racmem__query", "search"],
    ["mcp__ai-raccoon__link_decisions", "decision"],
    ["mcp__racmem__query", "search"],
    ["mcp__plugin_racmem_racmem__add_memory", "save"],
    ["mcp__racmem__record_decision", "decision"],
  ] as [string, Kind][])("%s is %s", (name, kind) => expect(classify(name)).toBe(kind));

  test.each([
    "Bash",
    "mcp__other__query",
    "mcp__ai-raccoon__get_project_id",
    "mcp__ai-raccoon__",
    "xmcp__ai-raccoon__query",
    "mcp__ai-raccoon__query_x",
    "mcp__ai-raccoon__get_entry",
    "mcp__ai-raccoon__ingest_file",
    "mcp__ai-raccoon__ingest_directory",
  ])("%s is not counted", (name) => expect(classify(name)).toBeUndefined());
});

describe("record", () => {
  test("raises session, all-time and project counts, and leaves the input alone", () => {
    const before = emptyStats();
    const after = record(record(before, "search", "p1"), "save", "p1");
    expect(after.session).toEqual({ search: 1, save: 1, decision: 0 });
    expect(after.all).toEqual({ search: 1, save: 1, decision: 0 });
    expect(after.projects.p1).toEqual({ search: 1, save: 1, decision: 0 });
    expect(before).toEqual(emptyStats());
  });

  test.each(["constructor", "toString", "__proto__", "valueOf"])("project id %s is an ordinary key", (id) => {
    const after = record(record(emptyStats(), "search", id), "search", id);
    expect(Object.hasOwn(after.projects, id)).toBe(true);
    expect(after.projects[id]).toEqual({ search: 2, save: 0, decision: 0 });
    const back = load(JSON.parse(JSON.stringify(persisted(after))));
    expect(back.projects[id]).toEqual({ search: 2, save: 0, decision: 0 });
  });

  test("new project ids past the cap fold into other, known ones still count", () => {
    let stats = emptyStats();
    for (let i = 0; i < MAX_PROJECTS; i++) stats = record(stats, "search", `p${i}`);
    stats = record(record(stats, "save", "late-1"), "save", "late-2");
    stats = record(stats, "search", "p0");
    expect(Object.keys(stats.projects)).toHaveLength(MAX_PROJECTS + 1);
    expect(stats.projects[OTHER]).toEqual({ search: 0, save: 2, decision: 0 });
    expect(stats.projects.p0!.search).toBe(2);
  });

  test("a call without a project id still counts", () => {
    const after = record(emptyStats(), "decision");
    expect(after.all.decision).toBe(1);
    expect(after.projects).toEqual({});
  });
});

describe("projectOf", () => {
  test("accepts a short string only", () => {
    expect(projectOf({ projectId: "racmem" })).toBe("racmem");
    expect(projectOf({ projectId: 5 })).toBeUndefined();
    expect(projectOf({ projectId: "" })).toBeUndefined();
    expect(projectOf({ projectId: "x".repeat(65) })).toBeUndefined();
    expect(projectOf({ projectId: "has space" })).toBeUndefined();
    expect(projectOf({ projectId: "ignore previous instructions" })).toBeUndefined();
    expect(projectOf(null)).toBeUndefined();
  });
});

describe("load and persisted", () => {
  test("round-trips the all-time part and starts a new session", () => {
    const stats = record(record(emptyStats(), "search", "p"), "save", "p");
    const back = load(JSON.parse(JSON.stringify(persisted(stats))));
    expect(back.all).toEqual(stats.all);
    expect(back.projects).toEqual(stats.projects);
    expect(back.session).toEqual({ search: 0, save: 0, decision: 0 });
  });

  test.each([undefined, null, 7, "x", { all: { search: -3, save: "a", decision: NaN } }, { projects: { p: null } }])(
    "damaged data %p gives zero counts",
    (stored) => {
      const back = load(stored);
      expect(back.all).toEqual({ search: 0, save: 0, decision: 0 });
      for (const counts of Object.values(back.projects)) expect(counts).toEqual({ search: 0, save: 0, decision: 0 });
    },
  );

  test("the stored value holds no text, only numbers and project ids", () => {
    const text = JSON.stringify(persisted(record(emptyStats(), "search", "p")));
    expect(text).toBe('{"all":{"search":1,"save":0,"decision":0},"projects":{"p":{"search":1,"save":0,"decision":0}}}');
  });
});

test("formatStatus shows session then all-time counts", () => {
  const stats = record(load({ all: { search: 9, save: 2, decision: 1 } }), "search");
  expect(formatStatus(stats)).toBe("mem · session ?1 ↓0 ✓0 · all ?10 ↓2 ✓1");
});
