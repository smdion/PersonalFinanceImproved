/** The statistics page-vitals.ts reports: web-vitals CLS windows and medians. */

/** Web-vitals CLS: the largest window of shifts less than 1 s apart, at most 5 s long. */
export function sessionCls(shifts: { at: number; value: number }[]): number {
  let best = 0;
  let cur = 0;
  let first = 0;
  let last = 0;
  for (const s of shifts) {
    if (cur > 0 && s.at - last < 1000 && s.at - first < 5000) {
      cur += s.value;
    } else {
      cur = s.value;
      first = s.at;
    }
    last = s.at;
    best = Math.max(best, cur);
  }
  return best;
}

/** The middle value (the mean of the middle two for an even count); null for none. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
