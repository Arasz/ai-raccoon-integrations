import { describe, expect, test } from "bun:test";
import { removeRules, rulesBlock, upsertRules } from "../src/agent-rules.ts";

const START = "<!-- ai-raccoon:start -->";
const END = "<!-- ai-raccoon:end -->";
const KEEP_START = "<!-- ai-badger:keep-start -->";
const KEEP_END = "<!-- ai-badger:keep-end -->";
const doc = "# Rules\n\nBe brief.\n";
const count = (text: string, part: string) => text.split(part).length - 1;
const changed = (result: ReturnType<typeof upsertRules>) => {
  if (result.kind !== "changed") throw new Error(`expected a change, got ${result.kind}`);
  return result.text;
};

describe("rulesBlock", () => {
  test("names the project id only when one is given", () => {
    expect(rulesBlock("example-repo")).toContain("`example-repo`");
    expect(rulesBlock()).not.toContain("example-repo");
    expect(rulesBlock()).toContain("raccoon:project-id");
  });

  test("starts and ends with the markers", () => {
    expect(rulesBlock().startsWith(`${START}\n`)).toBe(true);
    expect(rulesBlock().endsWith(`\n${END}`)).toBe(true);
  });

  test.each(["a b", "`x`", "x\ny", "<!-- ai-raccoon:end -->", ""])("refuses the project id %j", (id) => {
    expect(() => rulesBlock(id)).toThrow();
  });
});

describe("upsertRules", () => {
  test("appends the block and keeps the text before it", () => {
    const text = changed(upsertRules(doc));
    expect(text.startsWith(doc)).toBe(true);
    expect(text).toBe(`${doc}\n${rulesBlock()}\n`);
  });

  test("a second run changes nothing", () => {
    const once = changed(upsertRules(doc, { projectId: "p", keep: true }));
    expect(upsertRules(once, { projectId: "p", keep: true })).toEqual({ kind: "unchanged" });
  });

  test("an empty file gets the block alone", () => {
    expect(changed(upsertRules(""))).toBe(`${rulesBlock()}\n`);
  });

  test("replaces an old block where it is", () => {
    const old = `# A\n\n${START}\nstale\n${END}\n\n# B\n`;
    expect(changed(upsertRules(old))).toBe(`# A\n\n${rulesBlock()}\n\n# B\n`);
  });

  test("keep wraps the block in one pair of keep markers", () => {
    const text = changed(upsertRules(doc, { keep: true }));
    expect(text).toBe(`${doc}\n${KEEP_START}\n${rulesBlock()}\n${KEEP_END}\n`);
  });

  test("updating a kept block adds no second keep pair", () => {
    const first = changed(upsertRules(doc, { projectId: "one", keep: true }));
    const second = changed(upsertRules(first, { projectId: "two", keep: true }));
    expect(count(second, KEEP_START)).toBe(1);
    expect(count(second, KEEP_END)).toBe(1);
    expect(count(second, START)).toBe(1);
    expect(second).toContain("`two`");
    expect(second).not.toContain("`one`");
  });

  test("an existing block outside a keep region is wrapped", () => {
    const text = changed(upsertRules(changed(upsertRules(doc)), { keep: true }));
    expect(text).toBe(`${doc}\n${KEEP_START}\n${rulesBlock()}\n${KEEP_END}\n`);
  });

  test("keeps CRLF line endings", () => {
    const text = changed(upsertRules("# A\r\n"));
    expect(count(text, "\r\n")).toBe(count(text, "\n"));
    expect(upsertRules(text)).toEqual({ kind: "unchanged" });
  });

  test("markers shown inside a code fence are not a block", () => {
    const shown = `\`\`\`\n${START}\nexample\n${END}\n\`\`\`\n`;
    const text = changed(upsertRules(shown));
    expect(text.startsWith(shown)).toBe(true);
  });

  test.each([
    ["the ai-badger marker comment", "<!-- ai-raccoon MCP tools -->\ntext\n"],
    ["the ai-badger heading", "## MCP Tools: ai-raccoon\ntext\n"],
  ])("reports rules that are already there by %s and adds nothing", (_, section) => {
    expect(upsertRules(`${doc}${section}`, { keep: true })).toMatchObject({ kind: "present" });
    expect(upsertRules(`${section}\n${START}\nold\n${END}\n`)).toMatchObject({ kind: "present" });
  });

  test.each([
    ["a start without an end", `${START}\ntext\n`],
    ["an end without a start", `text\n${END}\n`],
    ["an end before the start", `${END}\n${START}\n`],
    ["two blocks", `${START}\n${END}\n${START}\n${END}\n`],
    ["a nested start", `${START}\n${START}\n${END}\n`],
    ["an unpaired keep marker", `${KEEP_START}\nmine\n`],
    ["a block inside someone else's keep region", `${KEEP_START}\nmine\n${START}\nx\n${END}\n${KEEP_END}\n`],
    ["a keep marker inside the block", `${START}\n${KEEP_START}\n${KEEP_END}\n${END}\n`],
  ])("refuses a file with %s, for upsert and removal", (_, text) => {
    expect(() => upsertRules(text, { keep: true })).toThrow();
    expect(() => removeRules(text)).toThrow();
  });
});

describe("code fences", () => {
  test.each([
    ["a backtick fence", "# A\n```\nopen\n"],
    ["a tilde fence", "# A\n~~~\nopen\n"],
    ["a longer fence that a shorter run does not close", "````\n```\n"],
    ["a fence that a run with text does not close", "```\n```ts\n"],
  ])("a file that ends inside %s is refused, so no run can add a block in it", (_, text) => {
    expect(() => upsertRules(text)).toThrow(/code fence/);
    expect(() => removeRules(text)).toThrow(/code fence/);
  });

  test.each([
    ["a shorter run inside a longer fence", "````\n```\n" + START + "\n````\n"],
    ["another fence character inside", "```\n~~~\n" + START + "\n```\n"],
    ["a longer closing run", "```\ncode\n`````\n"],
    ["inline backticks at the start of a line", "```a``` is inline\n"],
  ])("%s: the block goes after it, and a second run changes nothing", (_, shown) => {
    const once = changed(upsertRules(shown));
    expect(once).toBe(`${shown}\n${rulesBlock()}\n`);
    expect(upsertRules(once)).toEqual({ kind: "unchanged" });
    expect(removeRules(once)).toEqual({ kind: "changed", text: shown });
  });
});

describe("line endings and byte order mark", () => {
  test.each([
    ["\n", "a\r\nb\nc\nd\n"],
    ["\r\n", "a\nb\r\nc\r\nd\r\n"],
  ])("new lines take the majority ending %j and other lines keep their own", (ending, text) => {
    const once = changed(upsertRules(text));
    expect(once).toBe(`${text}${ending}${rulesBlock().split("\n").join(ending)}${ending}`);
    expect(upsertRules(once)).toEqual({ kind: "unchanged" });
    expect(removeRules(once)).toEqual({ kind: "changed", text });
  });

  test("a byte order mark before a block on line 1 survives update, wrap and removal", () => {
    const old = `\uFEFF${START}\nstale\n${END}\n\n# B\n`;
    expect(changed(upsertRules(old))).toBe(`\uFEFF${rulesBlock()}\n\n# B\n`);
    expect(changed(upsertRules(old, { keep: true }))).toStartWith(`\uFEFF${KEEP_START}\n`);
    expect(removeRules(old)).toEqual({ kind: "changed", text: "\uFEFF# B\n" });
  });
});

describe("removeRules", () => {
  test.each([false, true])("removal restores the original text (keep: %p)", (keep) => {
    expect(removeRules(changed(upsertRules(doc, { keep })))).toEqual({ kind: "changed", text: doc });
  });

  test("removal from the middle leaves one blank line", () => {
    expect(removeRules(`# A\n\n${rulesBlock()}\n\n# B\n`)).toEqual({ kind: "changed", text: "# A\n\n# B\n" });
  });

  test("nothing to remove is unchanged", () => {
    expect(removeRules(doc)).toEqual({ kind: "unchanged" });
  });

  test("an unrelated keep region stays", () => {
    const mine = `${KEEP_START}\nmine\n${KEEP_END}\n`;
    const text = changed(upsertRules(mine, { keep: true }));
    expect(removeRules(text)).toEqual({ kind: "changed", text: mine });
  });
});
