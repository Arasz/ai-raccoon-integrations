import { describe, expect, test } from "bun:test";
import { accepts } from "../scripts/planner-gate.ts";

const rows = (n: number, score: number) => new Array<number>(n).fill(score);

describe("planner gate", () => {
  test("rejects a tie", () => {
    expect(accepts(rows(100, 0.5), rows(100, 0.5))).toBe(false);
  });
  test("rejects a gain that noise could explain", () => {
    expect(accepts([...rows(5, 0), ...rows(4, 1), ...rows(91, 1)], [...rows(5, 1), ...rows(4, 0), ...rows(91, 1)])).toBe(false);
  });
  test("accepts many wins and few losses", () => {
    expect(accepts([...rows(12, 0), ...rows(2, 1)], [...rows(12, 1), ...rows(2, 0)])).toBe(true);
  });
  test("rejects the mirror of that", () => {
    expect(accepts([...rows(12, 1), ...rows(2, 0)], [...rows(12, 0), ...rows(2, 1)])).toBe(false);
  });
  test("refuses rows that do not pair up", () => {
    expect(() => accepts([1], [1, 0])).toThrow();
  });
});
