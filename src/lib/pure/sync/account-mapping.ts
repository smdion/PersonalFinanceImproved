/**
 * Sync rules for budget-API account mappings: typed ID fields derived from the `localId` prefix,
 * allowed directions, and double-pulled targets. Typed fields are canonical; every write path runs
 * mappings through `mappingWithTypedIds()`, leaving `localId` a UI select value.
 */

import type { ApiSyncDirection } from "@/lib/config/enum-values";

/** The fields of a stored sync mapping (the schema's `AccountMapping`) that
 *  these rules read and set. Each function takes the caller's own mapping
 *  type, so the schema's extra fields pass through. */
type MappingFields = {
  localId?: string;
  remoteAccountId: string;
  syncDirection: ApiSyncDirection;
  assetId?: number;
  loanId?: number;
  loanMapType?: "propertyValue" | "loanBalance";
  debtId?: number;
  performanceAccountId?: number;
};

const PERFORMANCE_PREFIX = "performance:";
const ASSET_PREFIX = "asset:";
const MORTGAGE_PREFIX = "mortgage:";
const DEBT_PREFIX = "debt:";

/**
 * Derive typed ID fields from `localId` and return a normalized mapping.
 * If a typed field is already set, it wins (we never overwrite explicit data).
 * If `localId` is missing or unrecognized, the mapping is returned unchanged.
 */
export function mappingWithTypedIds<M extends MappingFields>(
  mapping: M,
): M & MappingFields {
  const localId = mapping.localId;
  if (!localId) return mapping;

  if (localId.startsWith(PERFORMANCE_PREFIX)) {
    if (mapping.performanceAccountId != null) return mapping;
    const performanceAccountId = parseIntStrict(
      localId.slice(PERFORMANCE_PREFIX.length),
    );
    if (performanceAccountId == null) return mapping;
    return { ...mapping, performanceAccountId };
  }

  if (localId.startsWith(ASSET_PREFIX)) {
    if (mapping.assetId != null) return mapping;
    const assetId = parseIntStrict(localId.slice(ASSET_PREFIX.length));
    if (assetId == null) return mapping;
    return { ...mapping, assetId };
  }

  if (localId.startsWith(DEBT_PREFIX)) {
    if (mapping.debtId != null) return mapping;
    const debtId = parseIntStrict(localId.slice(DEBT_PREFIX.length));
    if (debtId == null) return mapping;
    return { ...mapping, debtId };
  }

  if (localId.startsWith(MORTGAGE_PREFIX)) {
    if (mapping.loanId != null && mapping.loanMapType != null) return mapping;
    // Format: "mortgage:{loanId}:{propertyValue|loanBalance}"
    const rest = localId.slice(MORTGAGE_PREFIX.length).split(":");
    if (rest.length !== 2) return mapping;
    const loanId = parseIntStrict(rest[0]!);
    const loanMapType = rest[1];
    if (
      loanId == null ||
      (loanMapType !== "propertyValue" && loanMapType !== "loanBalance")
    ) {
      return mapping;
    }
    return { ...mapping, loanId, loanMapType };
  }

  return mapping;
}

/** Targets that only take a pulled balance: the Cash and Credit Card
 *  pseudo-accounts and debts (Ledgr has no figure of its own to push). */
export function isPullOnlyLocalId(localId: string): boolean {
  return (
    localId === "cash" ||
    localId === "creditCard" ||
    localId.startsWith(DEBT_PREFIX)
  );
}

export type SyncDirection = ApiSyncDirection;

/**
 * Allowed sync directions per target: cash, credit card and debts pull only; Portfolio
 * (`performance:`) push only, since a pull would double-count it as an asset; everything else any.
 */
export function allowedDirectionsForLocalId(localId: string): SyncDirection[] {
  if (isPullOnlyLocalId(localId)) return ["pull"];
  if (localId.startsWith(PERFORMANCE_PREFIX)) return ["push"];
  return ["pull", "push", "both"];
}

/** Same rule for a stored mapping, also honouring its typed ID fields so a
 *  mapping missing its `localId` breadcrumb can't slip past. */
export function allowedDirectionsForMapping<M extends MappingFields>(
  m: M,
): SyncDirection[] {
  if (m.performanceAccountId != null) return ["push"];
  if (m.debtId != null) return ["pull"];
  return allowedDirectionsForLocalId(m.localId ?? "");
}

/** Pulls the balance into Ledgr (pull or both). */
export function isPullMapping<M extends MappingFields>(m: M): boolean {
  return m.syncDirection === "pull" || m.syncDirection === "both";
}

/**
 * Budget accounts whose pulled balance would land in more than one place —
 * two pulled mappings on one remote account count it twice (say, as a
 * credit card and again as a debt). Each such remote id, once.
 */
export function remotesPulledTwice<M extends MappingFields>(
  mappings: M[],
): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const m of mappings.filter(isPullMapping)) {
    if (seen.has(m.remoteAccountId)) twice.add(m.remoteAccountId);
    seen.add(m.remoteAccountId);
  }
  return [...twice];
}

/** The one Ledgr row a pulled balance is written into — a debt, a loan's
 *  balance or property value, an asset — or null for the Cash and Credit
 *  Card pseudo-accounts, which sum every account mapped to them. */
function pulledTarget(m: MappingFields): string | null {
  const t = mappingWithTypedIds(m);
  if (t.debtId != null) return `${DEBT_PREFIX}${t.debtId}`;
  if (t.loanId != null && t.loanMapType != null)
    return `${MORTGAGE_PREFIX}${t.loanId}:${t.loanMapType}`;
  if (t.assetId != null) return `${ASSET_PREFIX}${t.assetId}`;
  return null;
}

/**
 * Ledgr rows pulled from two budget accounts (the last sync wins, silently):
 * each target (its `localId` form) once, with the mappings that pull into it.
 * One budget account pulled twice into a row is `remotesPulledTwice`'s.
 */
export function localTargetsPulledTwice<M extends MappingFields>(
  mappings: M[],
): { target: string; entries: number[] }[] {
  const pulls = new Map<string, { remotes: Set<string>; entries: number[] }>();
  mappings.forEach((m, index) => {
    const target = isPullMapping(m) ? pulledTarget(m) : null;
    if (target === null) return;
    const pull = pulls.get(target) ?? { remotes: new Set(), entries: [] };
    pull.remotes.add(m.remoteAccountId);
    pull.entries.push(index);
    pulls.set(target, pull);
  });
  return [...pulls].flatMap(([target, { remotes, entries }]) =>
    remotes.size > 1 ? [{ target, entries }] : [],
  );
}

/** Apply `mappingWithTypedIds` to every entry in an array. */
export function mappingsWithTypedIds<M extends MappingFields>(
  mappings: M[],
): (M & MappingFields)[] {
  return mappings.map(mappingWithTypedIds);
}

function parseIntStrict(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}
