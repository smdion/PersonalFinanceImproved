import { TRPCError } from "@trpc/server";
import {
  getActiveBudgetApi,
  getClientForService,
  type BudgetAPIClient,
  type BudgetApiService,
} from "@/lib/budget-api";
import type { Db, DbOrTx } from "@/lib/db";
import {
  credentialsRefusal,
  noBudgetAppRefusal,
  type CanTake,
} from "@/lib/config/display-labels";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import type { RequestScope } from "@/server/data/request-scope";
import { resolveTargetBudgetProfile } from "@/server/data/budget-profiles";
import { lockedTargetBudgetProfile } from "@/server/data/budget-profile-lock";

/** A request's db and its reader (`scope.can`), whom a refusal is worded for. */
type ReaderCtx = { db: Db; scope: Pick<RequestScope, "can"> };

/** The active budget API's service; PRECONDITION_FAILED when none is. */
export async function requireActiveBudgetApi({
  db,
  scope,
}: ReaderCtx): Promise<BudgetApiService> {
  const active = await getActiveBudgetApi(db);
  if (active === "none") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: noBudgetAppRefusal(scope.can),
    });
  }
  return active;
}

/** The active budget API and its client; PRECONDITION_FAILED when none is
 *  active or its credentials are missing or can't be read. */
export async function requireBudgetClient(
  ctx: ReaderCtx,
): Promise<{ service: BudgetApiService; client: BudgetAPIClient }> {
  const service = await requireActiveBudgetApi(ctx);
  const client = await getClientForService(ctx.db, service);
  if (!client) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: await noClientRefusal(ctx.db, service, ctx.scope.can),
    });
  }
  return { service, client };
}

/** Why `service` has no client, worded for its reader: none saved, or
 *  unreadable. Only words a refusal; a caller that acts on the reason
 *  needs getClientForService to return it instead. */
export async function noClientRefusal(
  db: DbOrTx,
  service: BudgetApiService,
  canTake: CanTake,
): Promise<string> {
  const saved = await readStoredCredentials(db, service);
  const status = saved.status === "unreadable" ? "unreadable" : "none";
  return credentialsRefusal(service, status, canTake);
}

/** The budget profile an edit targets (`profileId`, else the active one);
 *  BAD_REQUEST when there is none. */
export async function requireBudgetProfile(
  db: Db,
  profileId: number | undefined,
) {
  const profile = await resolveTargetBudgetProfile(db, profileId);
  if (!profile)
    throw new TRPCError({ code: "BAD_REQUEST", message: "No active profile" });
  return profile;
}

/** The target profile (`profileId`, else the active one) read under its
 *  row lock in `tx`; BAD_REQUEST when there is none. */
export async function requireLockedBudgetProfile(
  tx: DbOrTx,
  profileId: number | undefined,
) {
  const profile = await lockedTargetBudgetProfile(tx, profileId);
  if (!profile)
    throw new TRPCError({ code: "BAD_REQUEST", message: "No active profile" });
  return profile;
}
