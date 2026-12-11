/**
 * Builds shared across requests per database handle and key: a caller during a build, or within
 * `ttlMs` after it, gets the same promise. A failed build is dropped at once, and every successful
 * write drops them all (trpc.ts), so a read after a write never gets a build from before it.
 */
import type { Db } from "@/lib/db";
import { writeStamp } from "@/lib/utils/clock";

type Build<T> = { promise: Promise<T>; until: number };

const clearers = new Set<() => void>();

/** Drops every shared build, a running one included. */
export function clearSharedBuilds(): void {
  for (const clear of clearers) clear();
}

export function sharedBuilds<T>(ttlMs: number) {
  // A demo schema has its own handle, so it never shares a build.
  let builds = new WeakMap<Db, Map<string, Build<T>>>();
  const clear = () => {
    builds = new WeakMap();
  };
  clearers.add(clear);

  function share(db: Db, key: string, build: () => Promise<T>): Promise<T> {
    let entries = builds.get(db);
    if (!entries) {
      entries = new Map();
      builds.set(db, entries);
    }
    const now = writeStamp().getTime();
    for (const [k, entry] of entries) if (entry.until <= now) entries.delete(k);
    const hit = entries.get(key);
    if (hit) return hit.promise;
    const entry: Build<T> = { promise: build(), until: Infinity };
    const own = entries;
    own.set(key, entry);
    entry.promise.then(
      () => {
        entry.until = writeStamp().getTime() + ttlMs;
      },
      () => {
        if (own.get(key) === entry) own.delete(key);
      },
    );
    return entry.promise;
  }
  return { share, clear };
}
