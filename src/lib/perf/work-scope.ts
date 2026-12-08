/**
 * The work done inside an async-local scope: SQL statements sent, engine runs and Simulation pool
 * time. The calls of one batch each get their own scope, and a scope's counts also go to every
 * scope around it.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface WorkCounts {
  sqlStatements: number;
  engineRuns: number;
  poolQueueMs: number;
  poolRunMs: number;
}

interface Scope {
  counts: WorkCounts;
  parent: Scope | undefined;
  /** The procedures called directly inside this scope, by path. */
  calls: string[];
  /** Procedures in the HTTP batch; set on a request's scope only. */
  batchSize?: number;
}

const storage = new AsyncLocalStorage<Scope>();

export function addWork(key: keyof WorkCounts, amount: number): void {
  for (let scope = storage.getStore(); scope; scope = scope.parent)
    scope.counts[key] += amount;
}

/** Drizzle's logger hook: counts each statement, never reads its text or parameters. */
export const SQL_COUNTER = { logQuery: () => addWork("sqlStatements", 1) };

/** Notes a procedure call in the current scope's call list. */
export function noteCall(path: string): void {
  storage.getStore()?.calls.push(path);
}

/** The batch size of the HTTP request around the current scope, if any. */
export function batchSizeAround(): number | undefined {
  for (let scope = storage.getStore(); scope; scope = scope.parent)
    if (scope.batchSize !== undefined) return scope.batchSize;
  return undefined;
}

/** Runs `work` in a new scope inside the current one. */
export async function measureWork<T>(
  work: () => Promise<T>,
  batchSize?: number,
): Promise<{ result: T; counts: WorkCounts; calls: string[]; ms: number }> {
  const scope: Scope = {
    counts: { sqlStatements: 0, engineRuns: 0, poolQueueMs: 0, poolRunMs: 0 },
    parent: storage.getStore(),
    calls: [],
    batchSize,
  };
  const start = performance.now();
  const result = await storage.run(scope, work);
  const ms = Math.round(performance.now() - start);
  return { result, counts: scope.counts, calls: scope.calls, ms };
}
