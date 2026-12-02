/** The Paycheck page's household data under a profile pair, tax year and What-If, loaded and capped. */
import { z } from "zod/v4";
import {
  zSandboxSalaryEntries,
  zSandboxDeductionEdits,
  zSandboxDeductionAdditions,
  zSandboxContribActiveFields,
  zSandboxContribAdditions,
} from "@/lib/pure/household/what-if.schema";
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { loadCapHousehold } from "@/server/services/contributions/caps";
import { capForRequest } from "@/lib/pure/contributions/cap-request";
import { loadPageContributionAccounts } from "@/server/services/contributions/unknown-type-notes";
import * as schema from "@/lib/db/schema";
import { loadEffectiveSalaryProfile } from "@/server/services/profiles/salary-profile";
import {
  applyContribActiveFields,
  buildSandboxContribRow,
  loadAndApplyContribProfile,
} from "@/server/services/contributions/profile";
import { getAllPeople } from "@/server/data/people";
import { applySandboxSalaryEntries } from "@/lib/pure/household/compensation";
import {
  readWithholdingTables,
  resolveTaxParams,
} from "@/lib/pure/tax/resolve-tax-params";

export const zPaycheckSummaryInput = z
  .object({
    taxYearOverride: z.number().int().min(2000).max(2100).optional(),
    contributionProfileId: z.number().int().optional(),
    salaryProfileId: z.number().int().optional(),
    /** The What-If tab's hand-edited salary/bonus entries — highest
     *  precedence tier, above the Salary Profile. See applySandboxSalaryEntries. */
    sandboxSalaryEntries: zSandboxSalaryEntries,
    /** The What-If tab's hand-edited amount for an existing deduction. */
    sandboxDeductionEdits: zSandboxDeductionEdits,
    /** The What-If tab's hand-added hypothetical deductions. */
    sandboxDeductionAdditions: zSandboxDeductionAdditions,
    /** The What-If tab's hand-edited contribution account values —
     *  one more layer on top of the picked Contribution Profile's own
     *  overrides, via the SAME applyContribActiveFields merge. */
    sandboxContribActiveFields: zSandboxContribActiveFields,
    /** The What-If tab's hand-added hypothetical contribution
     *  accounts — no DB row, personId-keyed. */
    sandboxContribAdditions: zSandboxContribAdditions,
  })
  .optional();

/** The household's people, jobs, capped contributions and withholding tables under a profile
 *  pair, tax year and What-If: what each job's paycheck input is built from. */
export async function loadPaycheckData(
  ctx: { db: Db; scope: RequestScope },
  input: z.output<typeof zPaycheckSummaryInput>,
) {
  const deductionEditMap = new Map(
    (input?.sandboxDeductionEdits ?? []).map((e) => [e.id, e.amountPerPeriod]),
  );
  const [
    people,
    allJobs,
    allDeductions,
    contributionAccounts,
    allLimitRows,
    allBracketRows,
    allTaxParams,
    allEarnings,
  ] = await Promise.all([
    ctx.scope.load(getAllPeople),
    ctx.db.select().from(schema.jobs),
    ctx.db.select().from(schema.paycheckDeductions),
    loadPageContributionAccounts(ctx.db),
    ctx.db.select().from(schema.contributionLimits),
    ctx.db.select().from(schema.taxBrackets),
    ctx.db.select().from(schema.taxParams),
    ctx.db.select().from(schema.paycheckEarnings),
  ]);
  const allContributions = contributionAccounts.known;

  // Same resolver as the retirement engine, but "null" on a missing year: the
  // year selector can pick a year with no seeded tables, which shows empty, never
  // another year's figures. `taxYearOverride` undefined => newest enacted year.
  const resolvedTax = resolveTaxParams(
    {
      vintage: allTaxParams,
      contributionLimits: allLimitRows,
      withholdingBrackets: allBracketRows,
      ltcgBrackets: [],
      irmaaBrackets: [],
      fpl: [],
    },
    input?.taxYearOverride,
    { onMissing: "null" },
  );
  const taxYear =
    resolvedTax?.resolvedYear ??
    input?.taxYearOverride ??
    ctx.scope.asOf.getFullYear();
  const { tables: allBrackets, rateNotesOf } = readWithholdingTables(
    allBracketRows.filter((b) => b.taxYear === resolvedTax?.resolvedYear),
  );
  const priced = new Set<(typeof allBrackets)[number]>(); // the tables read

  const limitsRecord: Record<string, number> = resolvedTax?.limits ?? {};
  const limitsMap = new Map<string, number>(Object.entries(limitsRecord));

  // Salaries: the What-If sandbox first, then the Salary Profile (no
  // salaryProfileId = the active one). The Contribution Profile sets no salary,
  // only account/job fields.
  const effectiveSalaryMap = applySandboxSalaryEntries(
    input?.sandboxSalaryEntries,
    new Map(),
  );
  const salaryProfileActiveMap = await loadEffectiveSalaryProfile(
    ctx.db,
    input?.salaryProfileId,
  );
  const profileResult = await loadAndApplyContribProfile(
    ctx.db,
    input?.contributionProfileId,
    allContributions,
    allJobs,
    salaryProfileActiveMap,
    allDeductions,
  );
  // Accounts with no active value under this profile (applyContribActiveFields
  // excludes them) are surfaced per person, so a card never shows a quietly
  // shrunk total.
  const accountActiveFields = profileResult.contribActiveFields;
  // The What-If tab's sandbox edits apply last, through the same merge
  // function: one more layer, never a second resolution path.
  const sandboxed = applyContribActiveFields(
    profileResult.contribs,
    input?.sandboxContribActiveFields ?? {},
    true,
  );
  // Hypothetical additions have no DB row — appended for the duration
  // of this request only, never written anywhere. Negative ids can
  // never collide with a real autoincrement id.
  for (const [i, addition] of (
    input?.sandboxContribAdditions ?? []
  ).entries()) {
    sandboxed.push(buildSandboxContribRow(addition, -(i + 1)));
  }
  const effectiveJobs = profileResult.jobs;
  const asOfDate = ctx.scope.asOf;
  // The IRS-limit cap pass: every figure below reads the capped value.
  const capHousehold = await loadCapHousehold(
    ctx.db,
    people,
    limitsRecord,
    asOfDate,
    taxYear,
    salaryProfileActiveMap,
  );
  const effectiveContributions = capForRequest(
    sandboxed,
    capHousehold,
    effectiveJobs,
    salaryProfileActiveMap,
    effectiveSalaryMap,
  );
  return {
    deductionEditMap,
    people,
    allJobs,
    contributionAccounts,
    allEarnings,
    allContributions,
    resolvedTax,
    taxYear,
    allBrackets,
    rateNotesOf,
    priced,
    limitsRecord,
    limitsMap,
    effectiveSalaryMap,
    salaryProfileActiveMap,
    profileResult,
    accountActiveFields,
    effectiveJobs,
    asOfDate,
    capHousehold,
    effectiveContributions,
  };
}
