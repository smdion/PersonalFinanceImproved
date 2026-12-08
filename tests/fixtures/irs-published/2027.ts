/**
 * 2027 tax figures as published, hand-keyed from each document (read
 * 2026-11-09), never from `tax-data/us-federal/2027.json`. Checked by
 * `tests/tax-data/irs-published.test.ts`.
 *
 * - RP26: Rev. Proc. 2026-35 § 3 (2027 items), final text in Internal
 *   Revenue Bulletin 2026-48 (Nov 23, 2026), starting at p. 988,
 *   https://www.irs.gov/irb/2026-48_IRB#REV-PROC-2026-35 (PDF:
 *   https://www.irs.gov/pub/irs-irbs/irb26-48.pdf). Pages are the
 *   bulletin's printed page numbers (988-994), checked against the PDF.
 * - CMS27: CMS fact sheet, 2027 Medicare Parts A & B Premiums and
 *   Deductibles (Nov 17, 2026; read 2026-11-17), https://www.cms.gov/newsroom/fact-sheets/2027-medicare-parts-b-premiums-deductibles
 * - HHS26: 2026 HHS Poverty Guidelines, 91 FR 1797 (Jan 15, 2026),
 *   https://www.govinfo.gov/content/pkg/FR-2026-01-15/pdf/2026-00755.pdf
 * - T27D: Pub 15-T (2027) early-release draft (Nov 12, 2026; read
 *   2026-12-03), https://www.irs.gov/pub/irs-dft/p15t--dft.pdf. Its
 *   tables are in the PDF's attachment "2027 Pub 15-T numbers only.xlsx",
 *   sheet "1B % Method Tables - Automated"; the PDF's own table pages
 *   still show 2026 parameters. The draft keeps half-dollar thresholds
 *   and a 3-decimal base unrounded: re-check every row against the final
 *   Pub 15-T (2027) when it is published.
 */
import type { PublishedYear } from "./types";

export const PUBLISHED_2027: PublishedYear = {
  year: 2027,

  rateSchedule: {
    Single: {
      cite: "Rev. Proc. 2026-35 § 3.01 Table 3 (Unmarried Individuals), p. 991",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 12_800, baseTax: 1_280, rate: 0.12 },
        { over: 52_025, baseTax: 5_987, rate: 0.22 },
        { over: 109_125, baseTax: 18_549, rate: 0.24 },
        { over: 208_325, baseTax: 42_357, rate: 0.32 },
        { over: 264_550, baseTax: 60_349, rate: 0.35 },
        { over: 661_375, baseTax: 199_237.75, rate: 0.37 },
      ],
    },
    MFJ: {
      cite: "Rev. Proc. 2026-35 § 3.01 Table 1 (Married Individuals Filing Joint Returns and Surviving Spouses), p. 990",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 25_600, baseTax: 2_560, rate: 0.12 },
        { over: 104_050, baseTax: 11_974, rate: 0.22 },
        { over: 218_250, baseTax: 37_098, rate: 0.24 },
        { over: 416_650, baseTax: 84_714, rate: 0.32 },
        { over: 529_100, baseTax: 120_698, rate: 0.35 },
        { over: 793_650, baseTax: 213_290.5, rate: 0.37 },
      ],
    },
    HOH: {
      cite: "Rev. Proc. 2026-35 § 3.01 Table 2 (Heads of Households), p. 990",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 18_250, baseTax: 1_825, rate: 0.12 },
        { over: 69_650, baseTax: 7_993, rate: 0.22 },
        { over: 109_100, baseTax: 16_672, rate: 0.24 },
        { over: 208_300, baseTax: 40_480, rate: 0.32 },
        { over: 264_550, baseTax: 58_480, rate: 0.35 },
        { over: 661_350, baseTax: 197_360, rate: 0.37 },
      ],
    },
  },

  standardDeduction: {
    Single: {
      value: 16_600,
      cite: "Rev. Proc. 2026-35 § 3.15(1) (Unmarried Individuals), p. 993",
    },
    MFJ: {
      value: 33_200,
      cite: "Rev. Proc. 2026-35 § 3.15(1) (Married Individuals Filing Joint Returns and Surviving Spouses), p. 993",
    },
    HOH: {
      value: 24_925,
      cite: "Rev. Proc. 2026-35 § 3.15(1) (Heads of Households), p. 993",
    },
  },

  agedOrBlind: {
    married: { value: 1_700, cite: "Rev. Proc. 2026-35 § 3.15(3), p. 994" },
    unmarried: {
      value: 2_100,
      cite: "Rev. Proc. 2026-35 § 3.15(3) (unmarried and not a surviving spouse), p. 994",
    },
  },

  ltcg: {
    Single: {
      value: { zeroRateTop: 51_050, fifteenRateTop: 563_200 },
      cite: "Rev. Proc. 2026-35 § 3.03 (All Other Individuals), p. 992",
    },
    MFJ: {
      value: { zeroRateTop: 102_100, fifteenRateTop: 633_600 },
      cite: "Rev. Proc. 2026-35 § 3.03 (Married Individuals Filing Joint Returns and Surviving Spouse), p. 992",
    },
    HOH: {
      value: { zeroRateTop: 68_350, fifteenRateTop: 598_400 },
      cite: "Rev. Proc. 2026-35 § 3.03 (Heads of Households), p. 992",
    },
  },

  // Columns A, C, D of each annual schedule as given in T27D's sheet
  // "1B % Method Tables - Automated", unrounded.
  withholding: {
    Single: {
      standard: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, STANDARD, Single or Married Filing Separately",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 8_000, tentative: 0, rate: 0.1 },
          { atLeast: 20_800, tentative: 1_280, rate: 0.12 },
          { atLeast: 60_025, tentative: 5_987, rate: 0.22 },
          { atLeast: 117_125, tentative: 18_549, rate: 0.24 },
          { atLeast: 216_325, tentative: 42_357, rate: 0.32 },
          { atLeast: 272_550, tentative: 60_349, rate: 0.35 },
          { atLeast: 669_375, tentative: 199_237.75, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, W-4 Line 2 Checkbox, Single or Married Filing Separately",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 8_300, tentative: 0, rate: 0.1 },
          { atLeast: 14_700, tentative: 640, rate: 0.12 },
          { atLeast: 34_312.5, tentative: 2_993.5, rate: 0.22 },
          { atLeast: 62_862.5, tentative: 9_274.5, rate: 0.24 },
          { atLeast: 112_462.5, tentative: 21_178.5, rate: 0.32 },
          { atLeast: 140_575, tentative: 30_174.5, rate: 0.35 },
          { atLeast: 338_987.5, tentative: 99_618.875, rate: 0.37 },
        ],
      },
    },
    MFJ: {
      standard: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, STANDARD, Married Filing Jointly",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 20_300, tentative: 0, rate: 0.1 },
          { atLeast: 45_900, tentative: 2_560, rate: 0.12 },
          { atLeast: 124_350, tentative: 11_974, rate: 0.22 },
          { atLeast: 238_550, tentative: 37_098, rate: 0.24 },
          { atLeast: 436_950, tentative: 84_714, rate: 0.32 },
          { atLeast: 549_400, tentative: 120_698, rate: 0.35 },
          { atLeast: 813_950, tentative: 213_290.5, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, W-4 Line 2 Checkbox, Married Filing Jointly",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 16_600, tentative: 0, rate: 0.1 },
          { atLeast: 29_400, tentative: 1_280, rate: 0.12 },
          { atLeast: 68_625, tentative: 5_987, rate: 0.22 },
          { atLeast: 125_725, tentative: 18_549, rate: 0.24 },
          { atLeast: 224_925, tentative: 42_357, rate: 0.32 },
          { atLeast: 281_150, tentative: 60_349, rate: 0.35 },
          { atLeast: 413_425, tentative: 106_645.25, rate: 0.37 },
        ],
      },
    },
    HOH: {
      standard: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, STANDARD, Unmarried Head of Household",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 16_325, tentative: 0, rate: 0.1 },
          { atLeast: 34_575, tentative: 1_825, rate: 0.12 },
          { atLeast: 85_975, tentative: 7_993, rate: 0.22 },
          { atLeast: 125_425, tentative: 16_672, rate: 0.24 },
          { atLeast: 224_625, tentative: 40_480, rate: 0.32 },
          { atLeast: 280_875, tentative: 58_480, rate: 0.35 },
          { atLeast: 677_675, tentative: 197_360, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2027) early-release draft, attachment 2027 Pub 15-T numbers only.xlsx, sheet 1B, W-4 Line 2 Checkbox, Unmarried Head of Household",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 12_462.5, tentative: 0, rate: 0.1 },
          { atLeast: 21_587.5, tentative: 912.5, rate: 0.12 },
          { atLeast: 47_287.5, tentative: 3_996.5, rate: 0.22 },
          { atLeast: 67_012.5, tentative: 8_336, rate: 0.24 },
          { atLeast: 116_612.5, tentative: 20_240, rate: 0.32 },
          { atLeast: 144_737.5, tentative: 29_240, rate: 0.35 },
          { atLeast: 343_137.5, tentative: 98_680, rate: 0.37 },
        ],
      },
    },
  },
  // CMS fact sheet "2027 Medicare Parts A & B Premiums and Deductibles"
  // (Nov 17, 2026; 2025 MAGI). Part B from its "Full Part B Coverage"
  // table, Part D from its Part D table; each tier's MAGI is the lower
  // edge printed ("greater than", "greater than or equal to" at the top).
  irmaa: {
    individual: {
      cite: "CMS, 2027 Medicare Parts A & B Premiums and Deductibles (Nov 17, 2026), Part B (Full Part B Coverage) and Part D IRMAA tables, individual tax returns",
      value: [
        { over: 112_000, partB: 83.7, partD: 15.4 },
        { over: 141_000, partB: 209.4, partD: 39.7 },
        { over: 177_000, partB: 335.0, partD: 64.0 },
        { over: 212_000, partB: 460.6, partD: 88.3 },
        { over: 500_000, partB: 502.4, partD: 96.4 },
      ],
    },
    joint: {
      cite: "CMS, 2027 Medicare Parts A & B Premiums and Deductibles (Nov 17, 2026), Part B (Full Part B Coverage) and Part D IRMAA tables, joint tax returns",
      value: [
        { over: 224_000, partB: 83.7, partD: 15.4 },
        { over: 282_000, partB: 209.4, partD: 39.7 },
        { over: 354_000, partB: 335.0, partD: 64.0 },
        { over: 424_000, partB: 460.6, partD: 88.3 },
        { over: 750_000, partB: 502.4, partD: 96.4 },
      ],
    },
  },

  // 2027 coverage uses the guidelines HHS published in 2026.
  fpl: {
    cite: "HHS, Annual Update of the HHS Poverty Guidelines, 91 FR 1797 (Jan 15, 2026), 2026 guidelines for the 48 contiguous states and DC, p. 1798",
    value: {
      1: 15_960,
      2: 21_640,
      3: 27_320,
      4: 33_000,
      5: 38_680,
      6: 44_360,
      7: 50_040,
      8: 55_720,
    },
  },
};
