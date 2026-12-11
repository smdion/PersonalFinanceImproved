"use client";

/**
 * Taxes page: this year's household tax line by line (calculateHouseholdTax on annual income),
 * withholding so far from the year schedule, and tax notes (e.g. Additional Medicare at filing).
 */
import { Card } from "@/components/ui/card";
import { FilingStatusRow } from "@/components/taxes/filing-status-row";
import { OtherJobsNotes } from "@/components/taxes/other-jobs-note";
import { HelpTip } from "@/components/ui/help-tip";
import {
  formatCurrency,
  formatDate,
  formatPercent,
  maskAmountsInText,
} from "@/lib/utils/format";
import { householdWithheldSoFar } from "@/lib/pure/paycheck/year-schedule";
import type { RouterOutputs } from "@/lib/trpc";

type PaycheckSummary = RouterOutputs["paycheck"]["computeSummary"];

function Row({
  label,
  value,
  help,
  strong,
}: {
  label: string;
  value: string;
  help?: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between">
      <span className="text-muted inline-flex items-center">
        {label}
        {help && <HelpTip text={help} />}
      </span>
      <span className={strong ? "text-primary font-semibold" : "text-primary"}>
        {value}
      </span>
    </div>
  );
}

export function TaxBreakdown({ data }: { data: PaycheckSummary }) {
  const income = data.householdIncome;
  const tax = data.householdTax;
  if (!income || !tax) return null;
  // Current jobs' checks so far plus jobs that ended this year.
  const withheld = householdWithheldSoFar(data.people);
  return (
    <Card title={`${data.taxYear} tax (projected)`}>
      <div className="space-y-1 text-sm">
        <Row
          label={
            income.otherCashPay > 0
              ? "Salary + bonus + other pay"
              : "Salary + bonus"
          }
          value={formatCurrency(income.gross)}
          help="Household annual income: salary plus your set bonus (the formula if none is set), plus any other pay on your checks."
        />
        {income.imputedIncome > 0 && (
          <Row
            label="Taxable benefits (not paid)"
            value={`+${formatCurrency(income.imputedIncome)}`}
            help="Benefits taxed as pay but never paid to you — e.g. group life insurance over $50k. They raise your taxable wages, not your take-home."
          />
        )}
        <Row
          label="Pre-tax money"
          value={`−${formatCurrency(income.preTaxFederal)}`}
          help="Pre-tax 401(k), payroll HSA and pre-tax deductions, including what the bonus check takes."
        />
        {tax.aboveTheLineAdjustments > 0 && (
          <Row
            label="HSA paid outside payroll"
            value={`−${formatCurrency(tax.aboveTheLineAdjustments)}`}
            help="HSA money you put in yourself, not through payroll: deducted above the line (Form 8889, Schedule 1 line 13)."
          />
        )}
        <Row label="AGI (wages)" value={formatCurrency(tax.wageAgi)} />
        <FilingStatusRow
          status={data.filingStatus}
          source={data.filingStatusSource}
        />
        <Row label="Taxable income" value={formatCurrency(tax.taxableIncome)} />
        <div className="border-subtle my-2 border-t" />
        <Row
          label="Federal income tax"
          value={formatCurrency(tax.federalTax)}
        />
        <Row label="Social Security" value={formatCurrency(tax.ficaSS)} />
        <Row
          label="Medicare"
          value={formatCurrency(tax.ficaMedicare)}
          help={
            tax.additionalMedicare > 0
              ? `Includes ${formatCurrency(tax.additionalMedicare)} Additional Medicare Tax.`
              : undefined
          }
        />
        <Row label="Total" value={formatCurrency(tax.totalTax)} strong />
        <Row
          label="Effective · marginal"
          value={`${formatPercent(tax.effectiveRate, 1)} · ${formatPercent(tax.marginalRate, 1)}`}
          help="Effective: federal income tax ÷ AGI, the way your tax history is figured. Marginal: the bracket your top dollar is in."
        />
        <div className="border-subtle my-2 border-t" />
        <Row
          label="Withheld so far (federal + FICA)"
          value={formatCurrency(withheld.federal + withheld.fica)}
        />
        {data.people.flatMap((d) =>
          "yearPayNote" in d && d.yearPayNote
            ? [
                <p
                  key={`pay-${d.person.id}`}
                  className="text-faint pt-1 text-xs"
                >
                  {d.person.name}&apos;s job started{" "}
                  {formatDate(d.yearPayNote.startDate, "medium")}; pay before
                  then isn&apos;t counted
                  {d.yearPayNote.missingEndedJob
                    ? " — the earlier job can't be priced; the note below says why."
                    : " — add the earlier job, with its end date, under Historical → Jobs."}
                </p>,
              ]
            : [],
        )}
        {data.people.flatMap((d) =>
          d.unpricedNotes.map((note) => (
            <p key={note} className="text-faint pt-1 text-xs">
              {note}
            </p>
          )),
        )}
        <OtherJobsNotes
          people={data.people}
          counted="pay and tax are counted here"
        />
        {data.people.flatMap((d) =>
          "bonusNotCounted" in d
            ? d.bonusNotCounted.map((employer) => (
                <p
                  key={`bonus-${d.person.id}-${employer}`}
                  className="text-faint pt-1 text-xs"
                >
                  {d.person.name}&apos;s bonus from {employer} isn&apos;t
                  counted: the job ends this year and the bonus has no month, so
                  it may be paid after the last day. Give it a month in the
                  Salary Profile to count it.
                </p>
              ))
            : [],
        )}
        {tax.warnings.map((w) => (
          <p key={w} className="text-faint pt-1 text-xs">
            {maskAmountsInText(w)}
          </p>
        ))}
      </div>
    </Card>
  );
}
