/**
 * Host-side client for the simulation workers (src/workers/monte-carlo-worker.ts): a lazily
 * spawned pool of one worker per CPU this process may use (capped), sharing one FIFO of trial
 * ranges; idle workers stop. Every calculateMonteCarlo call goes through `runMonteCarloOffThread`.
 */
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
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

/** One Simulation: its trial ranges, what each range has sent back, and its caller's promise. */
type Job = {
  progressKey: string;
  input: MonteCarloInput;
  ranges: TrialRange[];
  records: (TrialRecords | undefined)[];
  done: number[];
  errors: (Error | undefined)[];
  /** Set when its first range starts, so the time shown leaves out the wait in the queue. */
  startTime: number;
  started: boolean;
  settled: boolean;
  resolve: (result: MonteCarloResult) => void;
  reject: (err: Error) => void;
};
/** One range of a job; `key` is fresh per range, so a message names exactly one. */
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
const queue: Task[] = [];

// runId -> progress, for projection.getSimulationProgress (single instance, so
// in memory). Entries go when their job settles; the TTL sweep below catches a
// runId never polled again.
const PROGRESS_TTL_MS = 5 * 60 * 1000;
const progressMap = new Map<
  string,
  { done: number; total: number; updatedAt: number }
>();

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

/** Read current progress for a runId. Null if unknown/already finished. */
export function getMonteCarloProgress(
  runId: string,
): { done: number; total: number } | null {
  const entry = progressMap.get(runId);
  return entry ? { done: entry.done, total: entry.total } : null;
}

function setProgress(job: Job, done: number, total: number) {
  progressMap.set(job.progressKey, { done, total, updatedAt: Date.now() });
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

/** The first range that failed (the job's length if none): a run fails with that range's error,
 *  the one a single worker running the trials in order would have met first. */
function firstFailed(job: Job): number {
  const index = job.errors.findIndex(Boolean);
  return index < 0 ? job.ranges.length : index;
}

/** Ends the job once its outcome is known: every range back, or every range before the first
 *  failed one. Ranges after a failed one are dropped, and what they send is ignored. */
function settleIfDone(job: Job) {
  if (job.settled) return;
  const failed = firstFailed(job);
  if (job.records.slice(0, failed).includes(undefined)) return;
  job.settled = true;
  progressMap.delete(job.progressKey);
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
    const done = sumBy(job.done, (n) => n);
    if (!job.settled) setProgress(job, done, job.input.numTrials);
    return;
  }
  slot.task = null;
  if (msg.type === "records") {
    job.records[task.index] = msg.records;
    settleIfDone(job);
  } else failTask(task, new Error(msg.message));
  dispatch();
}

/** A crashed worker fails the range it was running; its slot respawns on the next range. */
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

/** The next queued range still needed: its job is open and no earlier range of it failed. */
function nextTask(): Task | undefined {
  for (let task = queue.shift(); task; task = queue.shift()) {
    if (!task.job.settled && task.index < firstFailed(task.job)) return task;
  }
  return undefined;
}

/** Stops a slot's worker once it has had no range for SIMULATION_WORKER_IDLE_MS, freeing its
 *  memory; the slot respawns one on its next range. A slot running a range is never touched. */
function armIdleStop(slot: Slot) {
  const worker = slot.worker;
  if (!worker || slot.idleTimer) return;
  // A range or a crash clears the timer first, so when it fires the slot is idle on `worker`.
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
 * Run calculateMonteCarlo() on the worker pool: one contiguous range of trials per worker, queued
 * behind earlier runs' ranges and joined in trial order, so the result is the single run's.
 * `runId`, if given, is the key `getSimulationProgress` polls under; omit it for no progress.
 */
export function runMonteCarloOffThread(
  input: MonteCarloInput,
  runId?: string,
): Promise<MonteCarloResult> {
  ensureSweepTimer();
  const ranges = trialChunks(input.numTrials, poolSize());
  const queuedAt = performance.now();
  return new Promise<MonteCarloResult>((resolve, reject) => {
    const job: Job = {
      progressKey: runId ?? randomUUID(),
      input,
      ranges,
      records: ranges.map(() => undefined),
      done: ranges.map(() => 0),
      errors: ranges.map(() => undefined),
      startTime: 0,
      started: false,
      settled: false,
      resolve,
      reject,
    };
    ranges.forEach((_, index) => queue.push({ key: randomUUID(), job, index }));
    dispatch();
  }).then((result) => {
    notePoolJob(queuedAt, result.computeTimeMs, input.numTrials);
    return result;
  });
}
