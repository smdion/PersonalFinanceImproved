/**
 * Speed logs for tRPC calls, server page prefetches and Simulation pool jobs, with each one's work
 * counts (work-scope.ts). A log line names procedures by path and never carries an input.
 */
import { observeEngineRuns } from "@/lib/utils/engine-runs";
import { log } from "@/lib/logger";
import { addWork, batchSizeAround, measureWork, noteCall } from "./work-scope";

export { SQL_COUNTER } from "./work-scope";

/** A call or page prefetch this slow is logged at info; `SLOW_WARN_MS` at warn. */
export const SLOW_INFO_MS = 1000;
export const SLOW_WARN_MS = 5000;

observeEngineRuns(() => addWork("engineRuns", 1));

function logIfSlow(event: string, ms: number, data: Record<string, unknown>) {
  if (ms < SLOW_INFO_MS) return;
  log(ms >= SLOW_WARN_MS ? "warn" : "info", event, { ms, ...data });
}

/** One tRPC call: `slow_call` with its path, type, time, batch size and counts. */
export async function timeCall<T>(
  path: string,
  type: string,
  next: () => Promise<T>,
): Promise<T> {
  noteCall(path);
  const { result, counts, ms } = await measureWork(next);
  const batchSize = batchSizeAround();
  logIfSlow("slow_call", ms, { path, type, batchSize, ...counts });
  return result;
}

/** A server page's prefetch (`part`: shell or page): `page_render` with the procedures it ran. */
export async function timePageRender<T>(
  part: string,
  render: () => Promise<T>,
): Promise<T> {
  const { result, counts, calls, ms } = await measureWork(render);
  logIfSlow("page_render", ms, { part, calls, ...counts });
  return result;
}

/** An HTTP request to the tRPC route; its batch size is the procedures named in its path. */
export async function withRequestWork<T>(
  request: Request,
  handle: () => Promise<T>,
): Promise<T> {
  const procedures = new URL(request.url).pathname.split("/").pop() ?? "";
  return (await measureWork(handle, procedures.split(",").length)).result;
}

/** A finished Simulation pool job: `mc_job` with its queue wait and run time, both counted. */
export function notePoolJob(queuedAt: number, runMs: number, trials: number) {
  const queueMs = Math.max(0, Math.round(performance.now() - queuedAt - runMs));
  addWork("poolQueueMs", queueMs);
  addWork("poolRunMs", runMs);
  log("info", "mc_job", { queueMs, runMs, trials });
}
