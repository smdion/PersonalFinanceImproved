import type { DbOrTx } from "@/lib/db";
import type { Permission, StepGate } from "@/lib/config/permissions";
import { calendarDateOf, type CalendarDate } from "@/lib/utils/calendar-date";

/** A read of the db alone: a module-level loader such as getAllPeople. */
type DbRead<T> = (db: DbOrTx) => PromiseLike<T>;

/** What one tRPC procedure call reads against: its db (the demo schema's
 *  in a demo), its instant and that instant's household day, and who asks.
 *  Built per call by the middleware after the demo-schema one (trpc.ts). */
export type RequestScope = {
  readonly db: DbOrTx;
  readonly asOf: Date;
  readonly today: CalendarDate;
  /** Whether the viewer passes a gate (the admin role, or a permission by
   *  userHasPermission; none with no session): what a service asks instead of
   *  the session, and the reader a refusal's remedy is worded for. */
  readonly can: (gate: StepGate) => boolean;
  /** `read(db)`, shared by the request's other query calls on this db
   *  object when the scope has a memo (see ReadMemo); keyed by the loader
   *  itself, so `read` must not depend on anything but the db. */
  readonly load: <T>(read: DbRead<T>) => Promise<T>;
  /** `run()`, shared like `load` by the calls on this db under one `key`;
   *  the key must name everything the result depends on but the db. */
  readonly share: <T>(key: string, run: () => PromiseLike<T>) => Promise<T>;
};

type MemoEntry = { generation: number; value: Promise<unknown> };
type MemoKey = DbRead<unknown> | string;

/** One HTTP request's shared reads, by db object, then by loader or key. A
 *  demo call's db and a transaction are their own objects, so they never
 *  share a read with the public db or with each other. */
export type ReadMemo = {
  readonly byDb: WeakMap<object, Map<MemoKey, MemoEntry>>;
  /** Freeze each shared result, so a caller that changes one fails. */
  readonly freeze: boolean;
};

export function createReadMemo(opts?: { freeze?: boolean }): ReadMemo {
  return { byDb: new WeakMap(), freeze: opts?.freeze ?? false };
}

/** Bumped by every successful mutation: an entry read before it is
 *  stale, and a read started before it is never shared after it. */
let readGeneration = 0;

export function invalidateRequestReads(): void {
  readGeneration++;
}

/** Freezes a shared result's objects and arrays all the way down. A Map's,
 *  Set's or Date's contents stay writable, and typed arrays stay unfrozen. */
function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  if (ArrayBuffer.isView(value) || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const inner of Object.values(value)) deepFreeze(inner);
  return value;
}

function memoLoad<T>(
  memo: ReadMemo,
  db: DbOrTx,
  key: MemoKey,
  run: () => PromiseLike<T>,
): Promise<T> {
  let entries = memo.byDb.get(db);
  if (!entries) {
    entries = new Map();
    memo.byDb.set(db, entries);
  }
  const hit = entries.get(key);
  if (hit && hit.generation === readGeneration) {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the entry under `key` holds its own run's result
    return hit.value as Promise<T>;
  }
  const value = Promise.resolve(run()).then((result) =>
    memo.freeze ? deepFreeze(result) : result,
  );
  const entry: MemoEntry = { generation: readGeneration, value };
  entries.set(key, entry);
  const own = entries;
  value.catch(() => {
    if (own.get(key) === entry) own.delete(key);
  });
  return value;
}

/** A signed-in user's role and permission addons. */
type Viewer = { role: string; permissions: readonly string[] };

/** Whether a signed-in user holds a permission (admins hold all) — the rule withPermission enforces. */
export function userHasPermission(
  user: Viewer,
  permission: Permission,
): boolean {
  return user.role === "admin" || user.permissions.includes(permission);
}

/** `memo`: the request's shared reads, for a query call only; without
 *  one, `load` and `share` run directly. */
export function createRequestScope(
  db: DbOrTx,
  asOf: Date,
  viewer: Viewer | null | undefined,
  memo?: ReadMemo,
): RequestScope {
  return {
    db,
    asOf,
    today: calendarDateOf(asOf),
    can: (gate) =>
      viewer != null &&
      (gate === "admin"
        ? viewer.role === "admin"
        : userHasPermission(viewer, gate)),
    load: (read) =>
      memo
        ? memoLoad(memo, db, read, () => read(db))
        : Promise.resolve(read(db)),
    share: (key, run) =>
      memo ? memoLoad(memo, db, key, run) : Promise.resolve(run()),
  };
}
