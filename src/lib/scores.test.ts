import { scoreTone } from "./scores";

describe("scoreTone", () => {
  it.each([
    [100, "good"],
    [80, "good"],
    [79, "mid"],
    [50, "mid"],
    [49, "low"],
    [0, "low"],
  ] as const)("returns %s as %s", (score, tone) => {
    expect(scoreTone(score)).toBe(tone);
  });
});
