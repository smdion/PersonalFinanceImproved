import type { Db, DbOrTx } from "@/lib/db";
import { HOUSEHOLD_SIZE_MAX } from "@/lib/config/aca-tables";
import { returnFilingStatusSchema } from "@/lib/config/filing-status.schema";
import { eq, ne, and, isNull } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
  storedWithdrawalOrderSchema,
  storedWithdrawalSplitsSchema,
} from "@/lib/pure/engine/types";
import * as schema from "@/lib/db/schema";
import {
  isRetirementParent,
  tracksCostBasis,
} from "@/lib/config/account-types";
import { WITHDRAWAL_STRATEGY_VALUES } from "@/lib/config/withdrawal-strategies";
import { WITHDRAWAL_ROUTING_MODES } from "@/lib/config/withdrawal-routing";
import { strategyParamInputShape } from "@/lib/config/withdrawal-strategy-inputs";
import { zDecimal, zId } from "@/lib/utils/zod-fields";
import { zDecimalFor } from "@/lib/db/column-bounds";
import {
  MAX_INFLATION_RATE,
  MAX_POST_RETIREMENT_RAISE,
  MAX_TAX_MULTIPLIER,
  MIN_INFLATION_RATE,
  MIN_POST_RETIREMENT_RAISE,
} from "@/lib/constants";
import { formatPercent } from "@/lib/utils/percent";
import { formatList } from "@/lib/utils/format-list";
import { resolveRetirementProfileId } from "@/server/data/retirement-profiles";
import {
  adoptFirstRetirementProfile,
  lockFirstRetirementProfile,
} from "@/server/services/profiles/first-retirement-profile";
import { syncProfilePerson } from "@/server/services/profiles/retirement-profile-people";
import { personForSave } from "@/server/services/household/person-for-save";
import { firstRow } from "@/lib/utils/first-row";
import { lockedRow } from "@/server/data/lock-row";
import { isRecord } from "@/lib/utils/is-record";
import { withStoredUnknownEntries } from "@/server/services/projection/saved-override-rows";
import {
  DEFAULT_IRMAA_ON_TOP_OF_BUDGET,
  DEFAULT_ROTH_BRACKET_OVERLAY,
  newRowAcaHouseholdSize,
  type RetirementSettingsInsert,
} from "@/server/services/profiles/retirement-settings-row";

// --- CRUD Zod schemas ---

/** A yearly rate saved only from `min` to `max`, both included. */
const rateWithin = (min: number, max: number) =>
  zDecimal.refine((v) => Number(v) >= min && Number(v) <= max, {
    message: `Must be from ${formatPercent(min)} to ${formatPercent(max)}`,
  });

export const retirementSettingsInput = z.object({
  personId: zId,
  /** Which retirement profile this write targets; key presence matters (see `upsertRetirementSettings`).
   *  Omitted only by API callers without profiles; UI call sites always send it. */
  profileId: zId.nullable().optional(),
  /** These four are sent only when edited, so a stored value outside its range
   *  can't refuse another field's save. A new row must send them. */
  retirementAge: z.number().int().min(18).max(100).optional(),
  endAge: z.number().int().min(30).max(120).optional(),
  returnAfterRetirement: zDecimal.optional(),
  annualInflation: rateWithin(
    MIN_INFLATION_RATE,
    MAX_INFLATION_RATE,
  ).optional(),
  postRetirementInflation: rateWithin(
    MIN_POST_RETIREMENT_RAISE,
    MAX_POST_RETIREMENT_RAISE,
  )
    .nullable()
    .optional(),
  /** This person's raise rate: written to their per-person row. Null (none
   *  stored yet) writes nothing. */
  salaryAnnualIncrease: zDecimalFor(
    schema.retirementProfilePeople.salaryAnnualIncrease,
  )
    .nullable()
    .optional(),
  salaryCap: zDecimal.nullable().optional(),
  withdrawalRate: zDecimal.optional(),
  taxMultiplier: zDecimal
    .refine((v) => Number(v) >= 0 && Number(v) <= MAX_TAX_MULTIPLIER, {
      message: `Must be from 0 to ${MAX_TAX_MULTIPLIER}`,
    })
    .optional(),
  grossUpForTaxes: z.boolean().optional(),
  /** `null` turns the Roth bracket overlay off and keeps the stored target
   *  (the column's old "Null = disabled"); omit the key to leave it. */
  rothBracketTarget: zDecimal.nullable().optional(),
  /** Whether waterfall routing caps Traditional draws at the target's
   *  bracket. Omit the key to leave it; a new row starts off. */
  rothBracketOverlay: z.boolean().optional(),
  enableRothConversions: z.boolean().optional(),
  rothConversionTarget: zDecimal.nullable().optional(),
  withdrawalStrategy: z.enum(WITHDRAWAL_STRATEGY_VALUES).optional(),
  discretionaryWithdrawalOrder: z
    .enum(["roth_first", "brokerage_first"])
    .optional(),
  withdrawalRoutingMode: z.enum(WITHDRAWAL_ROUTING_MODES).optional(),
  /** Persisted household default for the withdrawal ORDER. `null` clears it
   *  back to `getDefaultDecumulationOrder()`; omit the key to leave it. */
  withdrawalOrder: storedWithdrawalOrderSchema.nullable().optional(),
  /** Persisted household default for percentage-mode splits. `null` clears
   *  it back to the default; omit the key to leave it unchanged. */
  withdrawalSplits: storedWithdrawalSplitsSchema.nullable().optional(),
  ...strategyParamInputShape(),
  rmdExcessHandling: z.enum(["reinvest", "spend"]).optional(),
  /** Where reinvested RMD money goes — a Retirement brokerage's performance
   *  account; null = spread across the Retirement brokerages. */
  rmdExcessTargetPerformanceAccountId: zId.nullable().optional(),
  qcdMaximize: z.boolean().optional(),
  rmdSmoothingEnabled: z.boolean().optional(),
  rmdSmoothingMaxBracketTarget: zDecimal.nullable().optional(),
  enableIrmaaAwareness: z.boolean().optional(),
  /** IRMAA surcharges on top of the budget rather than inside it. */
  irmaaOnTopOfBudget: z.boolean().optional(),
  gapYearStopSaving: z.boolean().optional(),
  gapYearDraws: z.boolean().optional(),
  enableAcaAwareness: z.boolean().optional(),
  householdSize: z.number().int().min(1).max(HOUSEHOLD_SIZE_MAX).optional(),
  socialSecurityMonthly: zDecimal.optional(),
  ssStartAge: z.number().int().min(62).max(70).optional(),
  filingStatus: returnFilingStatusSchema.nullable().optional(),
});

type SavedRouting = Partial<
  Pick<RetirementSettingsInsert, "withdrawalOrder" | "withdrawalSplits">
>;

/** The sent order and splits, each with the stored row's (read under its
 *  lock) entries for types this version doesn't know merged back. An omitted
 *  one is kept as stored; `null` (Reset to default) clears them with it. */
async function withStoredRouting(
  tx: DbOrTx,
  sent: SavedRouting,
  storedRow: { id: number } | undefined,
): Promise<SavedRouting> {
  const stored: SavedRouting =
    (storedRow &&
      (await lockedRow(tx, schema.retirementSettings, storedRow.id))) ??
    {};
  const fields = (["withdrawalOrder", "withdrawalSplits"] as const).filter(
    (field) => sent[field] != null,
  );
  const { withdrawalOrder: order, withdrawalSplits: splits } =
    withStoredUnknownEntries(sent, stored, fields);
  // Only a sent one is a list or record here (another is left as sent).
  return {
    ...(Array.isArray(order) && {
      withdrawalOrder: order.filter((e): e is string => typeof e === "string"),
    }),
    ...(isRecord(splits) && {
      withdrawalSplits: Object.fromEntries(
        Object.entries(splits).filter(
          (e): e is [string, number] => typeof e[1] === "number",
        ),
      ),
    }),
  };
}

/** A settings save for a person not among the people is refused, unless
 *  the row it updates already names them. */
const refuseUnknownPerson = (
  tx: DbOrTx,
  sent: number,
  stored: { personId: number } | undefined,
) =>
  personForSave(
    tx,
    { sent, stored: stored?.personId },
    "this retirement settings row",
  );

/** A save that starts a row sends every field its row needs; an edit can
 *  leave any of them out. */
function newRowFields(sent: z.output<typeof retirementSettingsInput>) {
  const { retirementAge, endAge, returnAfterRetirement, annualInflation } =
    sent;
  if (
    retirementAge !== undefined &&
    endAge !== undefined &&
    returnAfterRetirement !== undefined &&
    annualInflation !== undefined
  )
    return { retirementAge, endAge, returnAfterRetirement, annualInflation };
  const missing = (
    [
      [retirementAge, "retirement age"],
      [endAge, "end age"],
      [returnAfterRetirement, "return after retirement"],
      [annualInflation, "inflation rate"],
    ] as const
  )
    .filter(([value]) => value === undefined)
    .map(([, label]) => label);
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: `A new retirement settings row needs its ${formatList(missing)}`,
  });
}

/** Unspent RMD money is retirement money: only an active Retirement
 *  brokerage may receive it. */
async function assertRmdExcessTarget(db: Db, accountId: number) {
  const [target] = await db
    .select()
    .from(schema.performanceAccounts)
    .where(eq(schema.performanceAccounts.id, accountId));
  if (
    !target?.isActive ||
    !tracksCostBasis(target.accountType) ||
    !isRetirementParent(target.parentCategory)
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Unspent required withdrawals can only go to an active Retirement brokerage",
    });
}

export async function upsertRetirementSettings(
  ctx: { db: Db; scope: { asOf: Date } },
  input: z.output<typeof retirementSettingsInput>,
) {
  if (input.rmdExcessTargetPerformanceAccountId != null)
    await assertRmdExcessTarget(
      ctx.db,
      input.rmdExcessTargetPerformanceAccountId,
    );
  return ctx.db.transaction(async (tx) => {
    const profileIdGiven = Object.prototype.hasOwnProperty.call(
      input,
      "profileId",
    );
    let resolvedProfileId = profileIdGiven
      ? input.profileId!
      : await resolveRetirementProfileId(tx);
    // No profile at all yet: this save makes the first one. Wait out
    // a first save in flight, then look again, so two can't make two.
    const firstSave =
      resolvedProfileId == null &&
      (!profileIdGiven || (await resolveRetirementProfileId(tx)) == null);
    if (firstSave) {
      await lockFirstRetirementProfile(tx);
      resolvedProfileId = await resolveRetirementProfileId(tx);
    }
    const profileScope =
      resolvedProfileId != null
        ? eq(schema.retirementSettings.profileId, resolvedProfileId)
        : isNull(schema.retirementSettings.profileId);

    const existing = await tx
      .select()
      .from(schema.retirementSettings)
      .where(
        and(
          eq(schema.retirementSettings.personId, input.personId),
          profileScope,
        ),
      );
    await refuseUnknownPerson(tx, input.personId, existing[0]);
    // filing_status: null = "Auto" (follow this year's filing status,
    // resolved when read — lib/pure/tax/filing-status.ts); not sent = keep
    // what's stored. Never defaulted here.
    const {
      profileId: _profileIdKey,
      rothBracketTarget,
      salaryAnnualIncrease: _perPersonRaiseRate,
      ...inputFields
    } = input;
    const resolvedInput = {
      ...inputFields,
      ...(await withStoredRouting(tx, inputFields, existing[0])),
      ...(rothBracketTarget === null
        ? { rothBracketOverlay: false }
        : { rothBracketTarget }),
      profileId: resolvedProfileId,
      filingStatus:
        input.filingStatus === undefined
          ? (existing[0]?.filingStatus ?? null)
          : input.filingStatus,
    };
    const newRowHouseholdSize =
      existing.length > 0 || resolvedInput.householdSize !== undefined
        ? resolvedInput.householdSize
        : await newRowAcaHouseholdSize(tx, {
            rowStatus: resolvedInput.filingStatus,
            people: await tx
              .select({
                id: schema.people.id,
                isPrimaryUser: schema.people.isPrimaryUser,
              })
              .from(schema.people),
            appSettings: await tx.select().from(schema.appSettings),
            asOf: ctx.scope.asOf,
          });
    const saved =
      existing.length > 0
        ? await tx
            .update(schema.retirementSettings)
            .set(resolvedInput)
            .where(
              and(
                eq(schema.retirementSettings.personId, input.personId),
                profileScope,
              ),
            )
            .returning()
            .then(firstRow)
        : await tx
            .insert(schema.retirementSettings)
            .values({
              ...resolvedInput,
              ...newRowFields(input),
              householdSize: newRowHouseholdSize,
              rothBracketOverlay:
                resolvedInput.rothBracketOverlay ??
                DEFAULT_ROTH_BRACKET_OVERLAY,
              irmaaOnTopOfBudget:
                resolvedInput.irmaaOnTopOfBudget ??
                DEFAULT_IRMAA_ON_TOP_OF_BUDGET,
            } satisfies RetirementSettingsInsert)
            .returning()
            .then(firstRow);

    // Fan household-grain fields to every person's row in the SAME profile, for
    // readers that fall back to `retirement_settings.end_age`. Add a field only if its
    // UI control is household-wide AND its read aggregates across people.
    const HOUSEHOLD_FANOUT_FIELDS = ["endAge"] as const;
    const fanout = Object.fromEntries(
      HOUSEHOLD_FANOUT_FIELDS.filter((f) => resolvedInput[f] !== undefined).map(
        (f) => [f, resolvedInput[f]],
      ),
    );
    if (Object.keys(fanout).length > 0) {
      // Existing rows only: a person with no row already inherits the primary's
      // value via the `?? settings.endAge` fallback in build-engine-payload.ts.
      await tx
        .update(schema.retirementSettings)
        .set(fanout)
        .where(
          and(
            ne(schema.retirementSettings.personId, input.personId),
            profileScope,
          ),
        );
    }

    // A first save makes the first profile, then writes this person's row in it.
    const adopted =
      firstSave && resolvedProfileId == null
        ? await adoptFirstRetirementProfile(
            tx,
            new Map([[input.personId, input.salaryAnnualIncrease]]),
          )
        : null;
    const profileId = adopted ?? resolvedProfileId;
    await syncProfilePerson(tx, profileId, saved!, existing[0], input);
    return adopted == null ? saved : { ...saved!, profileId: adopted };
  });
}
