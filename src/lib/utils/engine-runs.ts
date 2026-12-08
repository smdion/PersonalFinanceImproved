/** Called once per engine run when set: the server's work counters set it; the browser and the
 *  simulation workers leave it unset. */
let observer: (() => void) | null = null;

export function observeEngineRuns(onRun: (() => void) | null): void {
  observer = onRun;
}

export function noteEngineRun(): void {
  observer?.();
}
