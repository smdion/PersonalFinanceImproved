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
