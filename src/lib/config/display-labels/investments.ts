// Investment labels: synced investment transaction kinds and a fund's
// composition buckets.

import type {
  CompositionBucket,
  InvestmentTransactionKind,
} from "../enum-values";

/** Investment transaction kinds, as shown in Settings → Integrations → SimpleFIN. */
export const INVESTMENT_TRANSACTION_KIND_LABELS: Record<
  InvestmentTransactionKind,
  string
> = {
  contribution: "Contribution",
  withdrawal: "Withdrawal",
  dividend: "Dividend",
  interest: "Interest",
  fee: "Fee",
  trade: "Trade (inside the account)",
  sweep: "Cash sweep (inside the account)",
  gain_loss: "Realized gain/loss",
  transfer: "Transfer between your accounts",
  other: "Other",
};

/** Composition buckets of a fund's holdings. */
export const COMPOSITION_BUCKET_LABELS: Record<CompositionBucket, string> = {
  us_equity: "US stocks",
  intl_equity: "International stocks",
  us_bond: "US bonds",
  intl_bond: "International bonds",
  tips: "TIPS",
  cash: "Cash",
  other: "Other",
};

/** Why the comparison shows no Plan's range for a household with no primary person. */
export const NO_PRIMARY_PERSON_RANGE_MESSAGE =
  "No primary person: the glide path needs an age, so there is no range.";

/** The sync warning for a feed out longer than SimpleFIN keeps its
 *  transactions; the dates come formatted. */
export function windowGapWarning(
  account: string,
  from: string,
  through: string,
): string {
  return `${account}: SimpleFIN can't send its transactions from ${from} through ${through}. Check this account's next Performance and Roth basis fills: their suggestions leave out those days' money.`;
}

/** The same warning when no feed is out: no sync stored those days in time
 *  (the app didn't sync, or the ingest kept failing). */
export function unsyncedWindowWarning(from: string, through: string): string {
  return `SimpleFIN can't send transactions from ${from} through ${through}: no sync stored them before they left its window. Check the next Performance and Roth basis fills: their suggestions leave out those days' money.`;
}
