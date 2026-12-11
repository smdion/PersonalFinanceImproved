import { describe, expect, it } from "vitest";
import { median, sessionCls } from "../../scripts/perf/page-vitals-stats";

describe("sessionCls", () => {
  it("is 0 for no shifts", () => {
    expect(sessionCls([])).toBe(0);
  });

  it("sums shifts less than 1 s apart into one window", () => {
    expect(
      sessionCls([
        { at: 100, value: 0.05 },
        { at: 900, value: 0.05 },
      ]),
    ).toBeCloseTo(0.1, 10);
  });

  it("starts a new window after a gap of 1 s and keeps the largest", () => {
    expect(
      sessionCls([
        { at: 100, value: 0.02 },
        { at: 1200, value: 0.07 },
        { at: 1900, value: 0.01 },
      ]),
    ).toBeCloseTo(0.08, 10);
  });

  it("caps a window at 5 s", () => {
    // Shifts every 900 ms: the seventh, at 5.4 s, is over 5 s from the first and opens a window.
    const shifts = [0, 900, 1800, 2700, 3600, 4500, 5400].map((at) => ({
      at,
      value: 0.01,
    }));
    expect(sessionCls(shifts)).toBeCloseTo(0.06, 10);
  });
});

describe("median", () => {
  it("is null for none", () => {
    expect(median([])).toBeNull();
  });

  it("takes the middle of an odd count", () => {
    expect(median([5, 1, 3])).toBe(3);
  });

  it("takes the mean of the middle two of an even count", () => {
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
