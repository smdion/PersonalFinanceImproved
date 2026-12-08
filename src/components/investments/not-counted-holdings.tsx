"use client";

/** What the Benchmarks mix leaves out: unlinked SimpleFIN accounts, and holdings with no value. */
import { formatCurrency, formatNumber } from "@/lib/utils/format";
import { SettingsLink } from "@/components/ui/settings-link";
import type { Overview } from "./fund-holding-row";

export function NotCountedHoldings({ data }: { data: Overview }) {
  return (
    <>
      {data.unlinkedAccounts.length > 0 && (
        <details className="text-caption text-faint mt-1">
          <summary className="cursor-pointer">
            Not counted: {data.unlinkedAccounts.length} SimpleFIN account
            {data.unlinkedAccounts.length === 1 ? "" : "s"} (
            {formatCurrency(
              data.unlinkedAccounts.reduce((s, a) => s + a.total, 0),
            )}
            ) not linked to any of your Ledgr accounts
          </summary>
          <p className="mt-1">
            Only accounts linked to a Ledgr account count, so the same money is
            never counted twice — an unlinked feed is usually a duplicate or an
            old connection to an account that&apos;s already linked. If one is
            real money Ledgr doesn&apos;t track yet, link it in{" "}
            <SettingsLink tab="integrations" section="simplefin" />.
          </p>
          <ul className="mt-1 list-inside list-disc">
            {data.unlinkedAccounts.map((a) => (
              <li key={a.simplefinAccountId}>
                {a.label} ({formatCurrency(a.total)})
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.unvalued.length > 0 && (
        <details className="text-caption text-faint mt-1">
          <summary className="cursor-pointer">
            Not counted: {data.unvalued.length} holding
            {data.unvalued.length === 1 ? "" : "s"} with no price and no
            reported value
          </summary>
          <ul className="mt-1 list-inside list-disc">
            {data.unvalued.map((h) => (
              <li key={`${h.simplefinAccountId}-${h.securityId}`}>
                {h.symbol ?? h.name} in {h.label} ({formatNumber(h.shares)}{" "}
                shares): value missing
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
