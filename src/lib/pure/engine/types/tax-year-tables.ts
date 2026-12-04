/** The fields of `distributionTaxRates` one stored tax year supplies: its
 *  tables, its deductions and limits, and the year each came from. */
export type TaxTableField =
  | "taxBrackets"
  | "ltcgBrackets"
  | "irmaaBrackets"
  | "fplByHousehold"
  | "qcdAnnualLimit"
  | "standardDeduction"
  | "additionalStdDeduction65PerSenior"
  | "obbbaSeniorDeductionPerPerson"
  | "obbbaSeniorPhaseoutStart"
  | "obbbaSeniorPhaseoutRate"
  | "obbbaSeniorSunsetYear"
  | "taxDataYear"
  | "taxBracketsYear"
  | "ltcgBracketsYear"
  | "irmaaBracketsYear"
  | "fplYear";

/** One stored year's tax tables (`D` is `DecumulationDefaults`). */
export type TaxYearTables<D extends { distributionTaxRates: object }> = Pick<
  D["distributionTaxRates"],
  TaxTableField & keyof D["distributionTaxRates"]
>;
