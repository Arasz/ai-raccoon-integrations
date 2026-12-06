import { describe, expect, test } from "bun:test";
import { addAlias } from "../src/alias-map.ts";

const empty = { Aliases: [], Canonicals: [], Dropped: [] };

describe("addAlias", () => {
  test("a new map has the three PascalCase keys ai-raccoon reads", () => {
    expect(JSON.parse(addAlias(undefined, "old-id", "new-id"))).toEqual({
      Aliases: [{ Alias: "old-id", Canonical: "new-id" }],
      Canonicals: ["new-id"],
      Dropped: [],
    });
  });

  test("keeps existing entries and is a no-op the second time", () => {
    const first = addAlias(
      JSON.stringify({ ...empty, Aliases: [{ Alias: "a", Canonical: "x" }], Canonicals: ["x"], Dropped: ["junk"] }),
      "b",
      "x",
    );
    expect(JSON.parse(first)).toEqual({
      Aliases: [{ Alias: "a", Canonical: "x" }, { Alias: "b", Canonical: "x" }],
      Canonicals: ["x"],
      Dropped: ["junk"],
    });
    expect(addAlias(first, "b", "x")).toBe(first);
  });

  test("moves the alias out of Dropped, which would delete its entries", () => {
    const text = addAlias(JSON.stringify({ ...empty, Dropped: ["old-id", "junk"] }), "old-id", "new-id");
    expect(JSON.parse(text).Dropped).toEqual(["junk"]);
  });

  test.each([
    ["itself", empty, "a", "a"],
    ["the reserved id", empty, "shared", "x"],
    ["a reserved winner", empty, "a", "shared"],
    ["a blank id", empty, " ", "x"],
    ["an alias with another winner", { ...empty, Aliases: [{ Alias: "a", Canonical: "y" }] }, "a", "x"],
    ["a winner that is itself an alias", { ...empty, Aliases: [{ Alias: "x", Canonical: "y" }] }, "a", "x"],
    ["an alias that is another entry's winner", { ...empty, Aliases: [{ Alias: "b", Canonical: "a" }] }, "a", "x"],
    ["an alias listed as canonical", { ...empty, Canonicals: ["a"] }, "a", "x"],
    ["a winner listed as dropped", { ...empty, Dropped: ["x"] }, "a", "x"],
  ])("refuses %s", (_, map, alias, canonical) => {
    expect(() => addAlias(JSON.stringify(map), alias, canonical)).toThrow();
  });

  test.each(["not json", "[]", '{"aliases":[],"canonicals":[],"dropped":[]}', '{"Aliases":[]}'])(
    "refuses a file it does not understand instead of overwriting it: %s",
    (text) => {
      expect(() => addAlias(text, "a", "x")).toThrow();
    },
  );
});
