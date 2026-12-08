"use client";

/** Whether an account's deposits match the paycheck setup, worded for its Portfolio card. */
import { formatCurrency, formatDate } from "@/lib/utils/format";
import type { RouterOutputs } from "@/lib/trpc";

type Deposits =
  RouterOutputs["investments"]["computeAccountInsights"][number]["deposits"];

const day = (d: string) => formatDate(d, "medium");

export function DepositCheck({ d }: { d: Deposits }) {
  const pace =
    d.typical !== null && d.everyDays !== null
      ? `${formatCurrency(d.typical)} about every ${d.everyDays} days`
      : null;
  const message = (() => {
    switch (d.verdict) {
      case "matches":
        return {
          warn: false,
          text: `Deposits match your paycheck setup: about ${formatCurrency(d.observedAnnual ?? 0)} a year (${pace}).`,
        };
      case "lower":
      case "higher":
        return {
          warn: true,
          text: `Deposits run about ${formatCurrency(d.observedAnnual ?? 0)} a year (${pace}); your paycheck setup says ${formatCurrency(d.expectedAnnual ?? 0)}. Check the contribution amounts below, or your plan.`,
        };
      case "no_setup":
        return {
          warn: true,
          text: `Deposits arrive here${d.observedAnnual ? ` (about ${formatCurrency(d.observedAnnual)} a year, ${pace})` : ""}, but no contribution is set up for this account — add one below so plans include it.`,
        };
      case "no_deposits":
        return {
          warn: true,
          text: `Your paycheck setup sends about ${formatCurrency(d.expectedAnnual ?? 0)} a year here, but no deposits arrived in the last 90 days.`,
        };
      case "too_few":
        return {
          warn: false,
          text: `${d.paydays} deposit${d.paydays === 1 ? "" : "s"} so far — too few to compare with your setup yet.`,
        };
      case "unknown":
        return d.expectedAnnual
          ? {
              warn: false,
              text: "SimpleFIN doesn't send transactions for this account, so deposits can't be checked.",
            }
          : null;
      default:
        return null;
    }
  })();
  if (!message && d.recent.length === 0) return null;
  return (
    <div className="text-xs">
      {message && (
        <p
          className={
            message.warn ? "text-amber-700 dark:text-amber-400" : "text-muted"
          }
        >
          {message.text}
        </p>
      )}
      {d.recent.length > 0 && (
        <p className="text-caption text-faint mt-0.5">
          Latest:{" "}
          {d.recent
            .map((r) => `${formatCurrency(r.amount)} on ${day(r.day)}`)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}
