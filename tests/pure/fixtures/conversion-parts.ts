/** A Roth conversion's account parts for a test that states only tax
 *  buckets, and the settled point's refresh after it. */
import type {
  AccountBalances,
  IndividualAccountInput,
  TaxBuckets,
} from "@/lib/pure/accounts/account-balances.types";
import type { ConversionParts } from "@/lib/pure/engine/individual-accounts/conversion";
import type { RothConversionInput } from "@/lib/pure/engine/roth-conversion";
import type { IrmaaBracket } from "@/lib/config/irmaa-tables";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import { refreshViews } from "@/lib/pure/engine/projection-year-handlers/settle";
import type {
  ProjectionContext,
  ProjectionLoopState,
} from "@/lib/pure/engine/projection-year-handlers/types";
import { makeIndividualAccount } from "./engine-fixtures";
import { initRothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";

/** One Retirement-parented account per bucket's money: a 401(k)'s
 *  Traditional and Roth parts, an HSA, a brokerage at the buckets' basis.
 *  `accountBalance` is set in place to what the parts hold. */
export function conversionParts(
  balances: TaxBuckets,
  accountBalance: AccountBalances,
): ConversionParts {
  const traditional = makeIndividualAccount({
    name: "401k",
    category: "401k",
    taxType: "preTax",
    startingBalance: balances.preTax,
    parentCategory: "Retirement",
  });
  const brokerage = makeIndividualAccount({
    name: "Brokerage",
    category: "brokerage",
    taxType: "afterTax",
    startingBalance: balances.afterTax,
    startingBasis: balances.afterTaxBasis,
    parentCategory: "Retirement",
  });
  const roth: IndividualAccountInput = {
    ...traditional,
    taxType: "taxFree",
    startingBalance: balances.taxFree,
  };
  const accounts: IndividualAccountInput[] = [
    traditional,
    roth,
    makeIndividualAccount({
      name: "HSA",
      category: "hsa",
      taxType: "hsa",
      startingBalance: balances.hsa,
      parentCategory: "Retirement",
    }),
    brokerage,
  ];
  const keyOf = makeIndKey();
  Object.assign(accountBalance, openingTotals(accounts).accountBalance);
  return {
    accounts,
    balances: new Map(accounts.map((a) => [keyOf(a), a.startingBalance])),
    keyOf,
    basis: new Map([[keyOf(brokerage), balances.afterTaxBasis]]),
    rothBasis: new Map([[keyOf(roth), initRothBasisState(null, 2026)]]),
    year: 2026,
  };
}

/** The parts' Portfolio-parented balances, as the real year computes them. */
export function partsExclusion(parts: ConversionParts) {
  return computeNonRetirementExclusion(
    [...parts.accounts],
    parts.balances,
    parts.keyOf,
  );
}

/** `input` with the IRMAA cap on under `brackets`, reading its own streams:
 *  a whole year's, before the conversion. */
export function withIrmaaCap<T extends Omit<RothConversionInput, "irmaa">>(
  input: T,
  brackets: Record<string, IrmaaBracket[]>,
): T & Pick<RothConversionInput, "irmaa"> {
  return { ...input, irmaa: { brackets, year: input } };
}

/** The settled point after the conversion: the input's categories and tax
 *  buckets refreshed from its parts. */
export function settleConversion(input: RothConversionInput) {
  const { parts } = input;
  const run = { indAccounts: parts.accounts, indKey: parts.keyOf };
  const loop = {
    balances: input.balances,
    accountBalance: input.accountBalance,
    indBalance: parts.balances,
    brokBasis: parts.basis,
  };
  refreshViews(
    // eslint-disable-next-line no-restricted-syntax -- only the fields refreshViews reads
    run as unknown as ProjectionContext,
    // eslint-disable-next-line no-restricted-syntax -- only the fields refreshViews reads
    loop as unknown as ProjectionLoopState,
  );
}
