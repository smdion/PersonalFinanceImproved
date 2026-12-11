/**
 * Host-side client for the simulation workers (src/workers/monte-carlo-worker.ts): a lazily
 * spawned pool of one worker per CPU this process may use (capped), sharing one queue of trial
 * blocks, most urgent run first; idle workers stop. Every Simulation runs `runMonteCarloOffThread`.
 */
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type {
  MonteCarloInput,
  MonteCarloResult,
  TrialRange,
} from "@/lib/pure/simulation/monte-carlo.types";
import { summarizeMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import {
  mergeTrialRecords,
  trialChunks,
} from "@/lib/pure/simulation/trial-chunks";
import type { TrialRecords } from "@/lib/pure/simulation/trial-run";
import type {
  WorkerRequest,
  WorkerResponse,
} from "@/workers/monte-carlo-worker";
import {
  SIMULATION_MAX_WORKERS,
  SIMULATION_WORKER_IDLE_MS,
} from "@/lib/constants";
import { sumBy } from "@/lib/utils/math";
import { log } from "@/lib/logger";
import { notePoolJob } from "@/lib/perf/call-work";

/** Who waits on a run, most urgent first: the page's own Simulation, then the strategy
 *  comparison and analyzer, then Coast FIRE's search and probes. */
const SIMULATION_PRIORITIES = ["page", "comparison", "coastFire"] as const;
type SimulationPriority = (typeof SIMULATION_PRIORITIES)[number];

/** Most trials in one block: a run is cut into blocks in trial order, and an idle worker takes
 *  the next block of the most urgent run, so a new urgent run waits for one block at most. */
const BLOCK_TRIALS = 100;

/** A count a run's figures are shown at on the way: the blocks before it cover its first `trials`. */
type Checkpoint = { trials: number; blocks: number };
/** A run's figures over its first `trials`, equal to a run of that many trials. */
type PartialResult = { trials: number; result: MonteCarloResult };

/** One Simulation: its trial blocks, what each block has sent back, and its caller's promise. */
type Job = {
  progressKey: string;
  input: MonteCarloInput;
  /** Its place in SIMULATION_PRIORITIES. */
  rank: number;
  ranges: TrialRange[];
  /** Checkpoints not yet reached, in order; empty when nobody is shown the run's partial results. */
  checkpoints: Checkpoint[];
  partial?: PartialResult;
  /** Blocks handed to a worker so far, in trial order. */
  next: number;
  records: (TrialRecords | undefined)[];
  done: number[];
  errors: (Error | undefined)[];
  /** Set when its first block starts, so the time shown leaves out the wait in the queue. */
  startTime: number;
  started: boolean;
  settled: boolean;
  /** Stops listening for the caller's abort once the job settles. */
  detach: () => void;
  resolve: (result: MonteCarloResult) => void;
  reject: (err: unknown) => void;
};
/** One block of a job; `key` is fresh per block, so a message names exactly one. */
type Task = { key: string; job: Job; index: number };
type Slot = {
  worker: Worker | null;
  task: Task | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
};

// Bundled by esbuild (Dockerfile) next to server.js in the runner image; in
// dev, `pnpm build:mc-worker` produces it once for `next dev`.
const WORKER_PATH = path.join(process.cwd(), "monte-carlo-worker.js");

const slots: Slot[] = [];
/** Jobs with blocks left to hand out, by rank and then in arrival order. */
const queue: Job[] = [];

// runId -> progress, for projection.getSimulationProgress (single instance, so
// in memory). Entries go when their job settles; the TTL sweep below catches a
// runId never polled again.
const PROGRESS_TTL_MS = 5 * 60 * 1000;
type Progress = { done: number; total: number; partial?: PartialResult };
const progressMap = new Map<string, Progress & { updatedAt: number }>();

let sweepTimer: ReturnType<typeof setInterval> | null = null;
function ensureSweepTimer() {
  if (sweepTimer) return;
  sweepTimer = setInterval(() => {
    const cutoff = Date.now() - PROGRESS_TTL_MS;
    for (const [runId, entry] of progressMap) {
      if (entry.updatedAt < cutoff) progressMap.delete(runId);
    }
  }, 60 * 1000);
  sweepTimer.unref(); // never keep the process alive for this alone
}

/** Read current progress for a runId, with the latest partial result if any. Null if
 *  unknown/already finished. */
export function getMonteCarloProgress(runId: string): Progress | null {
  const entry = progressMap.get(runId);
  if (!entry) return null;
  const { done, total, partial } = entry;
  return partial ? { done, total, partial } : { done, total };
}

const doneTrials = (job: Job) => sumBy(job.done, (n) => n);

function setProgress(job: Job, done: number, total: number) {
  const { partial } = job;
  progressMap.set(job.progressKey, {
    done,
    total,
    ...(partial && { partial }),
    updatedAt: Date.now(),
  });
}

/** Workers in the pool: the CPUs this process may use (availableParallelism reads the
 *  container's CPU limit), at least 1 and at most SIMULATION_MAX_WORKERS. Read once. */
function poolSize(): number {
  if (slots.length === 0) {
    const size = Math.min(
      SIMULATION_MAX_WORKERS,
      Math.max(1, availableParallelism()),
    );
    for (let i = 0; i < size; i++)
      slots.push({ worker: null, task: null, idleTimer: null });
    log("info", "mc_pool_size", { workers: size });
  }
  return slots.length;
}

/** The counts below `numTrials` a run's partial results are taken at: 200, 500, 1,000, 2,000, 5,000… */
function checkpointTrials(numTrials: number): number[] {
  const counts: number[] = [];
  for (let scale = 100; ; scale *= 10) {
    for (const step of [2, 5, 10]) {
      if (step * scale >= numTrials) return counts;
      counts.push(step * scale);
    }
  }
}

/** A run's blocks: cut at each checkpoint, then each stretch between two in rounds of one block
 *  per worker of at most BLOCK_TRIALS trials, so a run alone in the queue keeps every worker busy. */
function trialBlocks(numTrials: number) {
  const workers = poolSize();
  const ranges: TrialRange[] = [];
  const checkpoints: Checkpoint[] = [];
  let from = 0;
  for (const to of [...checkpointTrials(numTrials), numTrials]) {
    const rounds = Math.ceil((to - from) / BLOCK_TRIALS / workers);
    for (const block of trialChunks(to - from, rounds * workers))
      ranges.push({ from: from + block.from, to: from + block.to });
    if (to < numTrials) checkpoints.push({ trials: to, blocks: ranges.length });
    from = to;
  }
  return { ranges, checkpoints };
}

/** The first block that failed (the job's length if none): a run fails with that block's error,
 *  the one a single worker running the trials in order would have met first. */
function firstFailed(job: Job): number {
  const index = job.errors.findIndex(Boolean);
  return index < 0 ? job.ranges.length : index;
}

function finish(job: Job) {
  job.settled = true;
  job.detach();
  progressMap.delete(job.progressKey);
}

/** Ends the job once its outcome is known: every block back, or every block before the first
 *  failed one. Blocks after a failed one are dropped, and what they send is ignored. */
function settleIfDone(job: Job) {
  if (job.settled) return;
  const failed = firstFailed(job);
  if (job.records.slice(0, failed).includes(undefined)) return;
  finish(job);
  const error = job.errors[failed];
  if (error) {
    job.reject(error);
    return;
  }
  try {
    const records = job.records.filter((r) => r !== undefined);
    const merged = mergeTrialRecords(records);
    job.resolve(summarizeMonteCarlo(job.input, merged, job.startTime));
  } catch (cause) {
    job.reject(cause instanceof Error ? cause : new Error(String(cause)));
  }
}

/** Once every block before a checkpoint is back, the figures over its trials go on the job's
 *  progress: only the latest checkpoint reached, and never once the job has settled. */
function takeCheckpoint(job: Job) {
  let reached: Checkpoint | undefined;
  while (
    !job.settled &&
    job.checkpoints[0] &&
    !job.records.slice(0, job.checkpoints[0].blocks).includes(undefined)
  )
    reached = job.checkpoints.shift();
  if (!reached) return;
  const { trials, blocks } = reached;
  try {
    const parts = job.records.slice(0, blocks).filter((r) => r !== undefined);
    const merged = mergeTrialRecords(parts);
    const input = { ...job.input, numTrials: trials };
    const result = summarizeMonteCarlo(input, merged, job.startTime);
    job.partial = { trials, result };
    setProgress(job, doneTrials(job), job.input.numTrials);
  } catch (cause) {
    // The final result meets the same failure and reports it.
    log("warn", "mc_partial_failed", { trials, message: String(cause) });
  }
}

/** The caller stopped waiting: its blocks not yet started never run, and a running one's
 *  result is dropped. */
function cancel(job: Job, cause: unknown) {
  if (job.settled) return;
  finish(job);
  job.reject(callerLeft(cause));
}

/** What a caller that stopped waiting is told: nobody reads it, so it is never logged as a failure. */
export const callerLeft = (cause: unknown) =>
  new TRPCError({
    code: "CLIENT_CLOSED_REQUEST",
    message: "The Simulation stopped: nothing waits for it any more",
    cause,
  });

function failTask(task: Task, err: Error) {
  task.job.errors[task.index] ??= err;
  settleIfDone(task.job);
}

function onMessage(slot: Slot, msg: WorkerResponse) {
  const task = slot.task;
  if (!task || task.key !== msg.id) return; // stale/unexpected
  const { job } = task;
  if (msg.type === "progress") {
    job.done[task.index] = msg.done;
    if (!job.settled) setProgress(job, doneTrials(job), job.input.numTrials);
    return;
  }
  slot.task = null;
  if (msg.type === "records") {
    job.records[task.index] = msg.records;
    settleIfDone(job);
    takeCheckpoint(job);
  } else failTask(task, new Error(msg.message));
  dispatch();
}

/** A crashed worker fails the block it was running; its slot respawns on the next block. */
function onCrash(slot: Slot, err: Error) {
  clearIdleStop(slot);
  slot.worker = null;
  const task = slot.task;
  slot.task = null;
  if (task) failTask(task, err);
  dispatch();
}

function spawnWorker(slot: Slot): Worker {
  const w = new Worker(WORKER_PATH);
  w.on("message", (msg: WorkerResponse) => onMessage(slot, msg));
  // Events from a worker that isn't its slot's (handled, or stopped while idle) are ignored.
  w.on("error", (err: Error) => {
    if (slot.worker !== w) return;
    log("error", "mc_worker_crashed", { message: err.message });
    onCrash(slot, err);
  });
  w.on("exit", (code) => {
    if (slot.worker !== w) return;
    if (code !== 0) log("error", "mc_worker_exited_nonzero", { code });
    const message =
      code !== 0
        ? `The simulation stopped unexpectedly (code ${code})`
        : "The simulation stopped before it finished";
    onCrash(slot, new Error(message));
  });
  return w;
}

/** The next block still needed, from the most urgent open job: in trial order, and only before
 *  its first failed block. A job with nothing left to hand out leaves the queue. */
function nextTask(): Task | undefined {
  while (queue.length > 0) {
    const job = queue[0]!;
    if (!job.settled && job.next < firstFailed(job))
      return { key: randomUUID(), job, index: job.next++ };
    queue.shift();
  }
  return undefined;
}

/** Stops a slot's worker once it has had no block for SIMULATION_WORKER_IDLE_MS, freeing its
 *  memory; the slot respawns one on its next block. A slot running a block is never touched. */
function armIdleStop(slot: Slot) {
  const worker = slot.worker;
  if (!worker || slot.idleTimer) return;
  // A block or a crash clears the timer first, so when it fires the slot is idle on `worker`.
  slot.idleTimer = setTimeout(() => {
    slot.idleTimer = null;
    slot.worker = null;
    void worker.terminate();
  }, SIMULATION_WORKER_IDLE_MS);
  slot.idleTimer.unref(); // never keep the process alive for this alone
}

function clearIdleStop(slot: Slot) {
  if (slot.idleTimer) clearTimeout(slot.idleTimer);
  slot.idleTimer = null;
}

function dispatch() {
  for (const slot of slots) {
    if (slot.task) continue;
    const task = nextTask();
    if (!task) {
      armIdleStop(slot);
      continue;
    }
    clearIdleStop(slot);
    slot.task = task;
    const { job } = task;
    if (!job.started) {
      job.started = true;
      job.startTime = performance.now();
      setProgress(job, 0, 0);
    }
    slot.worker ??= spawnWorker(slot);
    const request: WorkerRequest = {
      id: task.key,
      input: job.input,
      range: job.ranges[task.index]!,
    };
    slot.worker.postMessage(request);
  }
}

/**
 * Run calculateMonteCarlo() on the worker pool, in blocks queued by `priority` behind runs as
 * urgent and joined in trial order, so the result is the single run's. `getSimulationProgress`
 * polls under `runId` (with a page run's partial results); `signal` cancels the run.
 */
export function runMonteCarloOffThread(
  input: MonteCarloInput,
  options: {
    priority: SimulationPriority;
    runId?: string;
    signal?: AbortSignal;
  },
): Promise<MonteCarloResult> {
  const { priority, runId, signal } = options;
  ensureSweepTimer();
  const { ranges, checkpoints } = trialBlocks(input.numTrials);
  const queuedAt = performance.now();
  return new Promise<MonteCarloResult>((resolve, reject) => {
    if (signal?.aborted) return reject(callerLeft(signal.reason));
    const job: Job = {
      progressKey: runId ?? randomUUID(),
      input,
      rank: SIMULATION_PRIORITIES.indexOf(priority),
      ranges,
      // Only the page shows a run on the way, and only a polled run is seen.
      checkpoints: priority === "page" && runId ? checkpoints : [],
      next: 0,
      records: ranges.map(() => undefined),
      done: ranges.map(() => 0),
      errors: ranges.map(() => undefined),
      startTime: 0,
      started: false,
      settled: false,
      detach: () => signal?.removeEventListener("abort", onAbort),
      resolve,
      reject,
    };
    function onAbort() {
      cancel(job, signal?.reason);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    const behind = queue.findIndex((queued) => queued.rank > job.rank);
    queue.splice(behind < 0 ? queue.length : behind, 0, job);
    dispatch();
  }).then((result) => {
    notePoolJob(queuedAt, result.computeTimeMs, input.numTrials);
    return result;
  });
}
