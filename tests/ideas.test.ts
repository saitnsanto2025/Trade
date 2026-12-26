import { describe, expect, test } from "vitest";
// @ts-expect-error plain JavaScript
import { daily, readFred, readMood, withIdea } from "../scripts/ideas.mjs";

const DAY = 86_400_000;
describe("score idea test", () => {
  test("a value can't be used before it was published, or long after", () => {
    const x = daily([{ t: 0, v: 1 }, { t: 10 * DAY, v: 2 }], 0, 30 * DAY, 7, 5);
    expect(x.slice(0, 7).every((v: unknown) => v === null)).toBe(true);
    expect(x[7]).toBe(1);
    expect(x[12]).toBe(1);
    expect(x[13]).toBeNull();
    expect(x[17]).toBe(2);
  });
  test("reads both file formats and skips gaps", () => {
    expect(readFred("observation_date,WALCL\n2020-01-01,5\n2020-01-08,.\n2020-01-15,\n")).toEqual([{ t: Date.UTC(2020, 0, 1), v: 5 }]);
    expect(readMood('{"data":[{"value":"28","timestamp":"86400"}]}')).toEqual([{ t: DAY, v: 28 }]);
  });
  test("the new indicator counts once, and a missing value leaves version 3 alone", () => {
    const d = { score: 80, up: false, sinceFlip: 99, phase: "SDCA_SELL", ranks: { nupl: 80, mayer: 80 } };
    expect(withIdea([d], [null])[0].phase).toBe("SDCA_SELL");
    expect(withIdea([d], [0])[0].phase).toBe("AVOID"); // (80 x 4 + 0) / 5 = 64
  });
});
