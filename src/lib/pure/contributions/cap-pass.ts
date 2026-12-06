/** The IRS-limit cap pass: a row keeps `contributionValue` and gains `cappedValue` (what every figure reads) and `cap`. */
import {
  type CapPassed,
  capContributionsByLimitGroup,
} from "./contribution-caps";
import { keptShare } from "./kept-share";
import {
  isPreTaxTreatment,
  isHsaTreatment,
  getLimitGroup,
} from "@/lib/config/account-types";
import { isPaidThroughPayroll } from "@/lib/pure/paycheck/bonus";
import { sumBy } from "@/lib/utils/math";
import { toNumber } from "@/lib/utils/numbers";
import { jobPay, planFields } from "./annual-additions";
import { computeGroupedEmployerMatch, storedMatchRate } from "./employer-match";
import type { JobRef, ContributionRow } from "./contribution-rows";
import {
  type CapJobPay,
  type CapPassPerson,
  rowAmountsOverChecks,
} from "./this-year-amounts";

export type CappedRowFields = CapPassed;

export type CapPassContext = {
  activeJobs: readonly JobRef[];
  jobSalaries: readonly CapJobPay[];
  people: readonly CapPassPerson[];
  limits: Record<string, number>;
  filingStatus: string;
  taxYear: number;
};

/** What the pass needs from the household, the same for every row set in a request (this tax
 *  year) whichever profile's pay applies; CapRequestHousehold adds its date (capForRequest). */
export type CapPassHousehold = Omit<
  CapPassContext,
  "activeJobs" | "jobSalaries"
>;
export type CapRequestHousehold = CapPassHousehold & { asOf: Date };

/** The fields of an effective row the pass reads (DB, profile, sandbox, engine rows). */
export type CapPassRow = {
  id: number;
  personId: number | null;
  jobId: number | null;
  performanceAccountId: number | null;
  accountType: string;
  subType?: string | null;
  label?: string | null;
  parentCategory?: string | null;
  contributionMethod: ContributionRow["contributionMethod"] | null;
  contributionValue: string | number | null;
  taxTreatment: string | null;
  employerMatchType: ContributionRow["employerMatchType"];
  employerMatchValue: string | number | null;
  employerMatchRate?: string | number | null;
  employerMaxMatchPct: string | number | null;
  isPayrollDeducted?: boolean | null;
  fromBonus?: boolean;
  hsaCoverageType?: string | null;
  ownership: ContributionRow["ownership"];
};

/** The aggregate's row shape, from a pass row: its absent fields defaulted, amounts as stored. */
const asContributionRow = (c: CapPassRow): ContributionRow => ({
  ...c,
  accountType: c.accountType as ContributionRow["accountType"],
  subType: c.subType ?? null,
  label: c.label ?? null,
  parentCategory: c.parentCategory ?? "",
  contributionMethod: c.contributionMethod ?? "percent_of_salary",
  contributionValue: c.contributionValue ?? 0,
  taxTreatment: c.taxTreatment ?? "pre_tax",
  employerMatchValue:
    c.employerMatchValue == null ? null : String(c.employerMatchValue),
  employerMaxMatchPct:
    c.employerMaxMatchPct == null ? null : String(c.employerMaxMatchPct),
  fromBonus: c.fromBonus,
});

/** Run once per row set: after the profile and any What-If sandbox apply, before any yearly figure. */
export function capEffectiveContribs<R extends CapPassRow>(
  rows: readonly R[],
  ctx: CapPassContext,
): (R & CappedRowFields)[] {
  // Always from the configured values (a re-run never compounds).
  const configured = rows.map(({ ...r }) => {
    const fields = r as Partial<CappedRowFields>;
    delete fields.cappedValue;
    delete fields.cap;
    delete (fields as { capPassed?: true }).capPassed;
    return r as R;
  });
  const { annualById, salaryById } = rowAmountsOverChecks(
    configured.map(asContributionRow),
    ctx.activeJobs,
    ctx.jobSalaries,
  );
  const matchAt = (scaled: ReadonlySet<number>, factor: number) =>
    computeGroupedEmployerMatch(
      configured.map((c) => ({
        id: c.id,
        jobId: c.jobId,
        personId: c.personId,
        performanceAccountId: c.performanceAccountId,
        accountType: c.accountType,
        parentCategory: c.parentCategory ?? "",
        annual: annualById.get(c.id)! * (scaled.has(c.id) ? factor : 1),
        contributionMethod: c.contributionMethod ?? "percent_of_salary",
        salary: salaryById.get(c.id)!,
        employerMatchType: c.employerMatchType,
        employerMatchValue: toNumber(c.employerMatchValue),
        employerMatchRate: storedMatchRate(c.employerMatchRate),
        employerMaxMatchPct: toNumber(c.employerMaxMatchPct),
        employerMatchTaxTreatment: "pre_tax" as const,
      })),
      ctx.limits,
    );
  const matchAt1 = matchAt(new Set(), 1);

  const { byRow } = capContributionsByLimitGroup(
    configured.map((c) => ({
      id: c.id,
      personId: c.personId,
      accountType: c.accountType,
      hsaCoverageType: c.hsaCoverageType ?? null,
      regularAnnual: annualById.get(c.id)!,
      bonusAnnual: 0,
      employerAnnual: matchAt1.get(c.id)!.matchAnnual,
      ...planFields(c.jobId, ctx.jobSalaries),
      // Pre-tax and HSA payroll money is left out of W-2 wages.
      reducesCompensation:
        isPaidThroughPayroll(c) &&
        (isPreTaxTreatment(c.taxTreatment ?? "pre_tax") ||
          isHsaTreatment(c.taxTreatment ?? "pre_tax")),
    })),
    {
      taxYear: ctx.taxYear,
      filingStatus: ctx.filingStatus,
      limits: ctx.limits,
      people: ctx.people.map((p) => ({
        ...p,
        wages: sumBy(
          ctx.jobSalaries.filter((js) => js.job.personId === p.id),
          jobPay,
        ),
      })),
      // A match figured on the contribution moves with the cut.
      employerAt: (rowIds, factor) => {
        const m = matchAt(new Set(rowIds), factor);
        return sumBy(rowIds, (id) => m.get(id)!.matchAnnual);
      },
    },
  );

  // A row's own most: the person's room in the group less their other
  // rows there as configured — what the row can be set to on its own.
  const groupKey = (c: R) =>
    `${c.personId ?? "joint"}:${getLimitGroup(c.accountType)}`;
  const configuredByGroup = new Map<string, number>();
  for (const c of configured)
    if (getLimitGroup(c.accountType))
      configuredByGroup.set(
        groupKey(c),
        (configuredByGroup.get(groupKey(c)) ?? 0) + byRow.get(c.id)!.annual,
      );
  return configured.map((c) => {
    const cap = byRow.get(c.id)!;
    if (!getLimitGroup(c.accountType)) return { ...c, capPassed: true };
    const value = Number(c.contributionValue ?? 0);
    const factor = keptShare(cap);
    const others = configuredByGroup.get(groupKey(c))! - cap.annual;
    const rowMost =
      cap.maxEmployee === null ? null : Math.max(0, cap.maxEmployee - others);
    return {
      ...c,
      capPassed: true,
      cap,
      cappedValue: value * factor,
      ...(rowMost !== null && cap.annual > 0
        ? { maxValue: (value * rowMost) / cap.annual, othersInGroup: others }
        : {}),
    };
  });
}
