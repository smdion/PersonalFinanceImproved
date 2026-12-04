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

/** Whether the fields a read left out of an entry (null: the whole entry) hold its amount. */
export function holdsAmount(fields: readonly string[] | null): boolean {
  return (
    fields === null ||
    fields.some((f) => CONTRIBUTION_AMOUNT_FIELDS.includes(f))
  );
}

/** Whether a read's left-out `entries` hold `id`'s amount in `bucket` (holdsAmount). */
export function amountLeftOut<B extends string>(
  entries: readonly { bucket: B; id: string; fields: string[] | null }[],
  bucket: B,
  id: number,
): boolean {
  return entries.some(
    (e) => e.bucket === bucket && e.id === String(id) && holdsAmount(e.fields),
  );
}
