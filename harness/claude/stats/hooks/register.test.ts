import { expect, test } from "claude-code/testing";

const kv = new Map<string, unknown>();

function engine(on: (event: string, hook: (...a: any[]) => unknown) => unknown) {
  on("store.get", (_: unknown, e: { key: string }) => ({ value: kv.get(e.key) }));
  on("store.set", (_: unknown, e: { key: string; value: unknown }) => {
    kv.set(e.key, e.value);
    return { value: undefined };
  });
  on("command.register", () => ({ value: { command: "raccoon-stats" } }));
  on("ui.status", () => ({ value: undefined }));
  on("session.start", (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }));
  on("tool.call", () => ({ result: {} }));
}

test("counts a search and a save, ignores other tools, stores numbers only", async ($, on) => {
  kv.clear();
  engine(on as never);
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: "mcp__ai-raccoon__query", projectId: "p1", query: "secret words" });
  await $.tool.call({ tool: "mcp__ai-raccoon__add_memory", projectId: "p1", content: "secret note" });
  await $.tool.call({ tool: "Bash", command: "ls" });

  const stored = JSON.stringify([...kv.values()]);
  expect(stored).toContain('"search":1');
  expect(stored).toContain('"save":1');
  expect(stored).not.toContain("secret");
});
