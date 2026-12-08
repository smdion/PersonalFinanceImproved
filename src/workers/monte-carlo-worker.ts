/**
 * Worker thread for the Simulation's CPU-bound trials, off the server's event loop. Bundled
 * standalone by esbuild (Dockerfile): no framework/DB imports. Host posts `{ id, input, range }`;
 * this posts `progress`, then one `records` or `error` (see monte-carlo-worker-client.ts).
 */
import { parentPort } from "node:worker_threads";
import { runTrialChunk } from "@/lib/pure/simulation/trial-chunks";
import type {
  MonteCarloInput,
  TrialRange,
} from "@/lib/pure/simulation/monte-carlo.types";
import type { TrialRecords } from "@/lib/pure/simulation/trial-run";

export type WorkerRequest = {
  id: string;
  input: MonteCarloInput;
  range: TrialRange;
};

export type WorkerResponse =
  | { id: string; type: "progress"; done: number; total: number }
  | { id: string; type: "records"; records: TrialRecords }
  | { id: string; type: "error"; message: string };

if (!parentPort) {
  throw new Error(
    "monte-carlo-worker.ts must be run as a worker_threads Worker, not as a standalone script (no parentPort).",
  );
}
const port = parentPort;

port.on("message", (req: WorkerRequest) => {
  try {
    const records = runTrialChunk(req.input, req.range, (done, total) => {
      const msg: WorkerResponse = { id: req.id, type: "progress", done, total };
      port.postMessage(msg);
    });
    const msg: WorkerResponse = { id: req.id, type: "records", records };
    port.postMessage(msg);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const msg: WorkerResponse = { id: req.id, type: "error", message };
    port.postMessage(msg);
  }
});
