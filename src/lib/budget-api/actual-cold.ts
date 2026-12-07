// How ActualClient reads a failure from the actual-http-api wrapper: the
// wrapper loads the budget per request, and a cold wrapper (after a start or
// its hourly rebuild) fails the requests that race its first load.

import { BudgetApiError, isResendable } from "./errors";

/** The wrapper's answers that clearly say no budget was loaded, so the
 *  request never ran. Its "Unknown error" 500 isn't one: the cold race and a
 *  real rejection both answer it. */
const COLD_ANSWERS = [
  { status: 404, body: /no budget file is open/i },
  { status: 500, body: /error accessing actual server/i },
] as const;

/** @internal True for one of the wrapper's clear cold answers. */
export function isClearlyCold(err: unknown): boolean {
  return (
    err instanceof BudgetApiError &&
    COLD_ANSWERS.some(
      (cold) =>
        cold.status === err.status && cold.body.test(err.responseText ?? ""),
    )
  );
}

/** True if the wrapper failed to load the budget, not the request itself. */
export function isBudgetLoadFailure(err: unknown): boolean {
  if (!(err instanceof BudgetApiError)) return false;
  if (
    err.code === "server" ||
    err.code === "network" ||
    err.code === "timeout"
  ) {
    return true;
  }
  return isClearlyCold(err);
}

/** Safe to send again after a failure: harmless to repeat (isResendable)
 *  or the wrapper says it never ran. A POST that timed out or hit a server
 *  error may have been applied, so resending could add it twice. */
export function safeToResend(err: unknown, init?: RequestInit): boolean {
  return (
    isClearlyCold(err) ||
    (err instanceof BudgetApiError && isResendable(err, init))
  );
}

/** A request that changes the budget. */
export function isWrite(init?: RequestInit): boolean {
  return (init?.method ?? "GET").toUpperCase() !== "GET";
}

/** A write's 5xx that isn't a clear cold answer: a real rejection or the
 *  cold race, which only a read of the wrapper tells apart. */
export function isUnclearWriteFailure(
  err: unknown,
  init?: RequestInit,
): boolean {
  return (
    isWrite(init) &&
    err instanceof BudgetApiError &&
    err.code === "server" &&
    !isClearlyCold(err)
  );
}

/** Runs one read of the wrapper: false if it failed to load the budget (it
 *  is cold). It reads the state after the write, so a write that lost a
 *  race the wrapper has since finished reads as a real rejection. */
export async function wrapperAnswers(
  read: () => Promise<unknown>,
): Promise<boolean> {
  let answered = true;
  try {
    await read();
  } catch (err) {
    // Any other failure (a 403, a bad answer) is an answer, not a cold load.
    answered = !isBudgetLoadFailure(err);
  }
  return answered;
}
