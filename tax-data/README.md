# Tax data

Every yearly figure Ledgr's tax math uses: IRS contribution limits and other yearly amounts, the income tax rate tables (the withholding tables of Publication 15-T are derived from them), long-term capital gains brackets, Medicare IRMAA brackets, and federal poverty levels for ACA. It is the only source — each install's reference tables are reconciled from it on every start.

```
tax-data/
  us-federal/
    index.json      formatVersion + dataVersion (format 2: a value can be $1,000,000 or more)
    2025.json       one file a year
    2026.json
  schema/           generated — don't edit (pnpm tax-data:schema)
```

Ledgr reads the folder as one file (the year files assembled under `index.json`); the signed file installs download between releases is that same assembled file.

## How an install uses it

- Figures Ledgr ships are kept current: a new year, or a corrected figure, reaches every install on its next start.
- A figure the household changed in **Settings → Reference Data** is never overwritten. **Reset to shipped** hands it back.
- A "+Year" copy is _carried forward_ until the real figures ship, then replaced.

## Adding a year

```sh
pnpm tax-data:new-year 2027   # copies 2026.json to 2027.json with every figure blank,
                              # and writes a blank tests/fixtures/irs-published/2027.ts
# fill in each figure from its published notice, with its citation and link,
# then raise dataVersion in index.json
pnpm tax-data:check           # seconds; no database or .env needed
# fill tests/fixtures/irs-published/2027.ts by hand from the notices, on its own
# (never copy it from the JSON, or the JSON from it), add it to PUBLISHED in
# tests/tax-data/irs-published.test.ts, then
pnpm test tests/tax-data/irs-published.test.ts
```

The fixture is the second pair of eyes: CI compares every cell of the shipped tables to it, and fails for a shipped year without one.

Then check the law, not just the figures: read what changed for the year, re-check each tax-law row of [docs/CALCULATIONS.md](../docs/CALCULATIONS.md) against it (fixing the function and its answer-key cases where the law moved), set its `Checked for` column to the new year, and add the year's whole-return cases ([§ Tax law, every year](../docs/CALCULATIONS.md#tax-law-every-year)); `tests/lint/calculations-law-year.test.ts` fails until both are done.

The check refuses a blank, so no figure or citation can carry over from last year unnoticed — and Ledgr skips a year that still has one, so a half-done year never reaches an install. Use only figures from published notices — never estimates or projections.

## A year file

```jsonc
{
  "$schema": "../schema/year.schema.json", // editor autocomplete and checks
  "revision": 1, // this year's own revision
  "source": "IRS Notice 2025-67; IRS Rev. Proc. 2025-32", // every citation the year uses
  "sources": {
    // each citation → a link to the document
    "IRS Notice 2025-67": "https://www.irs.gov/pub/irs-drop/n-25-67.pdf",
  },
  "limits": {
    "ira_limit": {
      "value": 7500,
      "source": "IRS Notice 2025-67", // citations only, joined by "; "
      "notes": "plain words about the figure", // optional
      "supersedes": [7000], // older values this replaces (corrections)
      "exception": { "reason": "…", "source": "…" }, // outside the bounds, on purpose
    },
  },
  "incomeTax": {
    "source": "…",
    "brackets": { "MFJ": [{ "threshold": 0, "baseTax": 0, "rate": 0.1 }] },
  },
  "withholding": {
    "source": "…", // the Pub 15-T the derived tables follow
    "standardDeduction": { "MFJ": 30000 }, // optional: see Conventions
    "unrounded": true, // optional: see Conventions
  },
  "ltcg": { "source": "…", "brackets": { "MFJ": [] } },
  "irmaa": { "source": "…", "brackets": { "MFJ": [] } },
  "fpl": { "source": "…", "amounts": { "1": 15650 } },
}
```

## Conventions

- **Citations, not descriptions.** A `source` names documents only ("IRS Notice 2025-67", "IRC 3101(b)(2)"), several joined by `"; "`. Each one must be a key in the year's `sources` with an `https://` link to that document — prefer permanent links (`irs.gov/pub/irs-drop/…`, `irs.gov/pub/irs-prior/…`) over pages that change every year. What a figure is goes in `notes`.
- **Rates are fractions**: 6.2% is `0.062`.
- **`threshold: null` is the top bracket** (no upper end) in the capital-gains brackets.
- **`incomeTax`** holds the Rev. Proc. rate tables (IRC 1(j)), on taxable income: each row is `baseTax` plus `rate` of the income over `threshold`, the first row from 0.
- **Withholding tables are derived, never keyed.** Ledgr builds Publication 15-T's _Percentage Method Tables for Automated Payroll Systems_ (annual) from `incomeTax` and the standard deduction when it reads the folder (`withholdingTablesFrom`). `standard` is the STANDARD schedule (a 2020-or-later Form W-4 with Step 2 not checked, or a 2019-or-earlier one): the rate table moved up by the deduction less the W-4 line 1g amount ($12,900 MFJ, $8,600 others). `checkbox` is the Step 2 Checkbox schedule: every figure halved, moved up by half the deduction. The published file carries the derived tables, so older Ledgr versions read them.
- **`withholding.standardDeduction`** is the deduction the year's 15-T was built on. Set it only where that isn't the return's: 2025's 15-T predates OBBBA's higher deduction.
- **`withholding.unrounded`** says the cited 15-T prints half-dollar thresholds and sub-cent bases unrounded (the 2027 early-release draft). Without it, thresholds round to whole dollars (half up) and bases to cents, as every final 15-T prints them.
- `tests/fixtures/irs-published/<year>.ts` keys the 15-T tables as printed, and CI compares the derived tables to them: a changed IRS method fails there.
- **IRMAA** `annualSurcharge` is per person, a year: the Part B and Part D income-related adjustments, monthly × 12, above `magiThreshold`. `partB` and `partD` give each part the same way (from CMS's Part B and Part D tables); they sum to `annualSurcharge` to the cent. Older Ledgr versions ignore them.
- **Poverty lines run a year behind**: a coverage year uses the previous year's HHS guidelines (2026 holds HHS 2025), the 48 contiguous states and DC.
- **`revision` vs `dataVersion`.** Raise a year's `revision` when that year's figures change (a correction). Raise `dataVersion` in `index.json` by one on _every_ change to any file — installs take the higher `dataVersion` as newer, so two different versions must never share one.
- **Two pull requests that both raise `dataVersion`**: whichever merges second takes the next number after `main`'s (rebase, set it to `main`'s + 1). CI fails a change that doesn't raise it.
- **A correction** keeps the old value in `supersedes` (for a section, the old rows by filing status), so installs still holding it pick up the fix.

## What CI checks

`pnpm tax-data:check` runs the same checks CI and the app do:

- only known keys; every year, section and figure cites a source, and every citation links to its document;
- every year keeps the keys and filing statuses the year before had;
- inflation-indexed figures (limits, and the withholding, LTCG and IRMAA thresholds) move −2%…+15% a year; rates and fixed-by-law amounts don't move — unless an `exception` (on the limit, or on the section) says why;
- no indexed table (withholding, LTCG, IRMAA, and the poverty guidelines in `fpl`, sizes 1–8) is the same as the year before's, row for row, and IRMAA's surcharges don't repeat either: that's a copy not yet updated. A single limit may repeat. A table the publication really repeats needs an `exception` on that section;
- an `exception` counts, for the bounds and the repeat checks alike, when it's the year's own (not the same as the year before's), or the same one carried from a year before that needed it too (a freeze or a jump lasting several years). One copied along with a whole file, from a year that needed none, doesn't count;
- withholding tables add up; no blanks;
- the generated schemas and the key table below are current.

CI also compares every shipped table cell (brackets, standard deduction and add-ons, LTCG, withholding, IRMAA, poverty guidelines) to the hand-keyed published figures in `tests/fixtures/irs-published/<year>.ts` (`tests/tax-data/irs-published.test.ts`), and fails for a shipped year without them.

## Keys

The `limits` keys, generated from `src/lib/config/tax-limit-keys.ts` (and each account type's limits in the account config). Add a key there, then run `pnpm tax-data:schema`.

<!-- BEGIN:keys (pnpm tax-data:schema) -->

| Key                                               | Name                                                       | Settings card                  | Kind              | Latest source                      |
| ------------------------------------------------- | ---------------------------------------------------------- | ------------------------------ | ----------------- | ---------------------------------- |
| `401k_employee_limit`                             | Annual limit                                               | 401k                           | inflation-indexed | IRS Notice 2026-66                 |
| `401k_catchup_limit`                              | Catch-up (50+)                                             | 401k                           | inflation-indexed | IRS Notice 2026-66                 |
| `401k_super_catchup_limit`                        | Super catch-up (60–63)                                     | 401k                           | inflation-indexed | IRS Notice 2026-66                 |
| `401k_total_additions_limit`                      | Total additions (employee + employer)                      | 401k                           | inflation-indexed | IRS Notice 2026-66                 |
| `ira_limit`                                       | Annual limit                                               | IRA                            | inflation-indexed | IRS Notice 2026-66                 |
| `ira_catchup_limit`                               | Catch-up (50+)                                             | IRA                            | inflation-indexed | IRS Notice 2026-66                 |
| `hsa_individual_limit`                            | Self-only                                                  | HSA                            | inflation-indexed | IRS Rev. Proc. 2026-24             |
| `hsa_family_limit`                                | Family                                                     | HSA                            | inflation-indexed | IRS Rev. Proc. 2026-24             |
| `hsa_catchup_limit`                               | Catch-up (55+)                                             | HSA                            | fixed by law      | IRC 223(b)(3)                      |
| `401k_compensation_limit`                         | Most pay a plan counts (401(a)(17))                        | 401k                           | inflation-indexed | IRS Notice 2026-66                 |
| `standard_deduction_mfj`                          | Married filing jointly                                     | Standard deduction             | inflation-indexed | IRS Rev. Proc. 2026-35             |
| `standard_deduction_single`                       | Single                                                     | Standard deduction             | inflation-indexed | IRS Rev. Proc. 2026-35             |
| `standard_deduction_hoh`                          | Head of household                                          | Standard deduction             | inflation-indexed | IRS Rev. Proc. 2026-35             |
| `additional_std_deduction_65_married`             | Age 65+ addition, married (per spouse)                     | Standard deduction             | inflation-indexed | IRS Rev. Proc. 2026-35             |
| `additional_std_deduction_65_unmarried`           | Age 65+ addition, single / head of household               | Standard deduction             | inflation-indexed | IRS Rev. Proc. 2026-35             |
| `obbba_senior_deduction_per_person`               | Per person 65+                                             | Senior deduction (2025–2028)   | fixed by law      | OBBBA §70103                       |
| `obbba_senior_deduction_phaseout_start_mfj`       | Phase-out starts, married filing jointly                   | Senior deduction (2025–2028)   | fixed by law      | OBBBA §70103                       |
| `obbba_senior_deduction_phaseout_start_unmarried` | Phase-out starts, single / head of household               | Senior deduction (2025–2028)   | fixed by law      | OBBBA §70103                       |
| `obbba_senior_deduction_phaseout_rate`            | Phase-out rate                                             | Senior deduction (2025–2028)   | rate set by law   | OBBBA §70103                       |
| `obbba_senior_deduction_sunset_year`              | Last year available                                        | Senior deduction (2025–2028)   | fixed by law      | OBBBA §70103                       |
| `ss_wage_base`                                    | Social Security wage base                                  | Social Security & Medicare     | inflation-indexed | SSA 2027 COLA Fact Sheet           |
| `fica_ss_rate`                                    | Social Security rate                                       | Social Security & Medicare     | rate set by law   | IRC 3101(a)                        |
| `fica_medicare_rate`                              | Medicare rate                                              | Social Security & Medicare     | rate set by law   | IRC 3101(b)(1)                     |
| `fica_medicare_surtax_rate`                       | Additional Medicare rate                                   | Social Security & Medicare     | rate set by law   | IRC 3101(b)(2)                     |
| `fica_medicare_surtax_threshold`                  | Additional Medicare: employer withholds above              | Social Security & Medicare     | fixed by law      | IRC 3102(f)(1)                     |
| `fica_medicare_surtax_liability_mfj`              | Additional Medicare: owed above, married filing jointly    | Social Security & Medicare     | fixed by law      | IRC 3101(b)(2)                     |
| `fica_medicare_surtax_liability_single`           | Additional Medicare: owed above, single                    | Social Security & Medicare     | fixed by law      | IRC 3101(b)(2)                     |
| `fica_medicare_surtax_liability_hoh`              | Additional Medicare: owed above, head of household         | Social Security & Medicare     | fixed by law      | IRC 3101(b)(2)                     |
| `roth_ira_phaseout_start_mfj`                     | Phase-out starts, married filing jointly                   | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `roth_ira_phaseout_end_mfj`                       | Phase-out ends, married filing jointly                     | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `roth_ira_phaseout_start_single`                  | Phase-out starts, single                                   | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `roth_ira_phaseout_end_single`                    | Phase-out ends, single                                     | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `roth_ira_phaseout_start_hoh`                     | Phase-out starts, head of household                        | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `roth_ira_phaseout_end_hoh`                       | Phase-out ends, head of household                          | Roth IRA eligibility           | inflation-indexed | IRS Notice 2026-66                 |
| `hdhp_min_deductible_self`                        | Minimum deductible, self-only                              | HSA eligibility (HDHP)         | inflation-indexed | IRS Rev. Proc. 2026-24             |
| `hdhp_min_deductible_family`                      | Minimum deductible, family                                 | HSA eligibility (HDHP)         | inflation-indexed | IRS Rev. Proc. 2026-24             |
| `qcd_annual_limit`                                | Most an IRA can give to charity, per person                | Charitable distributions (QCD) | inflation-indexed | IRS Notice 2026-66                 |
| `supplemental_tax_rate`                           | Bonus (supplemental) withholding rate                      | Withholding                    | rate set by law   | Treas. Reg. 31.3402(g)-1; IRC 1(j) |
| `supplemental_mandatory_rate`                     | Bonus withholding rate above the threshold (mandatory)     | Withholding                    | rate set by law   | Treas. Reg. 31.3402(g)-1; IRC 1(j) |
| `supplemental_mandatory_threshold`                | Bonus pay in a year above which the mandatory rate applies | Withholding                    | fixed by law      | Treas. Reg. 31.3402(g)-1           |

<!-- END:keys -->
