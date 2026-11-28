/** The names a note gives a Contribution Profile entry's fields (contribAccountActiveFieldsSchema). */
export const ACTIVE_FIELD_LABELS: Record<string, string> = {
  contributionValue: "contribution amount",
  contributionMethod: "contribution method",
  employerMatchType: "employer match type",
  employerMatchValue: "employer match",
  employerMatchRate: "employer match",
  employerMaxMatchPct: "employer match limit",
  autoMaximize: "maximize setting",
  isActive: "on/off setting",
  fromBonus: "bonus-check setting",
  rothRoute: "Roth IRA route",
  displayNameCustom: "display name",
  amountPerPeriod: "amount per paycheck",
};

/** The fields without which an entry sets no contribution: the account then has none. */
export const CONTRIBUTION_AMOUNT_FIELDS: readonly string[] = [
  "contributionValue",
  "contributionMethod",
];
