/** event_loop_lag: logged only for an interval whose p99 delay passes the threshold. */
import { afterEach, describe, expect, it, vi } from "vitest";

const histogram = {
  enable: vi.fn(),
  disable: vi.fn(),
  reset: vi.fn(),
  percentile: vi.fn(() => 0),
  max: 0,
  mean: 0,
};
vi.mock("node:perf_hooks", () => ({
  monitorEventLoopDelay: () => histogram,
}));

const { EVENT_LOOP_LAG_LOG_MS, startEventLoopLagLog } =
  await import("@/lib/perf/event-loop-lag");

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("event_loop_lag", () => {
  it("logs p99, max and mean in ms for a slow interval only, and resets each interval", () => {
    vi.useFakeTimers();
    const lines: unknown[] = [];
    vi.spyOn(console, "log").mockImplementation((t: string) =>
      lines.push(JSON.parse(t)),
    );
    const stop = startEventLoopLagLog(1000);

    histogram.percentile.mockReturnValue(EVENT_LOOP_LAG_LOG_MS * 1e6);
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual([]);

    histogram.percentile.mockReturnValue(450e6);
    histogram.max = 900e6;
    histogram.mean = 30e6;
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual([
      expect.objectContaining({
        event: "event_loop_lag",
        level: "warn",
        p99Ms: 450,
        maxMs: 900,
        meanMs: 30,
      }),
    ]);
    expect(histogram.reset).toHaveBeenCalledTimes(2);

    stop();
    expect(histogram.disable).toHaveBeenCalled();
  });
});
