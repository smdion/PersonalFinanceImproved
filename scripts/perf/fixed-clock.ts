/**
 * A clock stopped at one instant, for runs whose counts must not depend on the day or on how long
 * a step took: `new Date()` and `Date.now()` give that instant; a date built from a value is real.
 */
export function fixClock(iso: string): void {
  const RealDate = Date;
  const at = RealDate.parse(iso);
  if (Number.isNaN(at)) throw new Error(`fixed-clock: not a date: ${iso}`);
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(at);
      else super(...(args as [string | number | Date]));
    }
    static override now(): number {
      return at;
    }
  }
  globalThis.Date = FixedDate as DateConstructor;
}
