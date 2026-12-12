/** The limits the registry marks not indexed: the server passes them to the engine to hold. */
import { describe, expect, it } from "vitest";
import { HELD_LIMIT_KEYS, taxLimitKey } from "@/lib/config/tax-limit-keys";

describe("HELD_LIMIT_KEYS", () => {
  it("names every limit set by law, with its kind", () => {
    expect(
      Object.fromEntries(HELD_LIMIT_KEYS.map((k) => [k, taxLimitKey(k)?.kind])),
    ).toEqual({
      hsa_catchup_limit: "statutory",
      obbba_senior_deduction_per_person: "statutory",
      obbba_senior_deduction_phaseout_start_mfj: "statutory",
      obbba_senior_deduction_phaseout_start_unmarried: "statutory",
      obbba_senior_deduction_phaseout_rate: "rate",
      obbba_senior_deduction_sunset_year: "statutory",
      fica_ss_rate: "rate",
      fica_medicare_rate: "rate",
      fica_medicare_surtax_rate: "rate",
      fica_medicare_surtax_threshold: "statutory",
      fica_medicare_surtax_liability_mfj: "statutory",
      fica_medicare_surtax_liability_single: "statutory",
      fica_medicare_surtax_liability_hoh: "statutory",
      supplemental_tax_rate: "rate",
      supplemental_mandatory_rate: "rate",
      supplemental_mandatory_threshold: "statutory",
    });
  });

  it("leaves out an account's indexed limits", () => {
    expect(HELD_LIMIT_KEYS).not.toContain("hsa_family_limit");
    expect(HELD_LIMIT_KEYS).not.toContain("401k_catchup_limit");
  });
});
