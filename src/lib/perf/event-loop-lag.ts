import { monitorEventLoopDelay } from "node:perf_hooks";
import { log } from "@/lib/logger";

/** A minute whose 99th-percentile event-loop delay passes this is logged. */
export const EVENT_LOOP_LAG_LOG_MS = 200;

const toMs = (nanoseconds: number) => Math.round(nanoseconds / 1e6);

/** Samples the event-loop delay and logs `event_loop_lag` for each interval whose p99 passes
 *  `EVENT_LOOP_LAG_LOG_MS`. Returns the stop function. */
export function startEventLoopLagLog(intervalMs = 60_000): () => void {
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const timer = setInterval(() => {
    const p99Ms = toMs(delay.percentile(99));
    if (p99Ms > EVENT_LOOP_LAG_LOG_MS)
      log("warn", "event_loop_lag", {
        p99Ms,
        maxMs: toMs(delay.max),
        meanMs: toMs(delay.mean),
      });
    delay.reset();
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    delay.disable();
  };
}
