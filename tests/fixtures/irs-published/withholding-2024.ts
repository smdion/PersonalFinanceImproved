/**
 * 2024's rate tables, standard deduction and Pub 15-T withholding tables as
 * published, hand-keyed from each document (read 2026-12-04). Ledgr ships no
 * 2024 tax data; these pin the withholding-table derivation one year further
 * back (`tests/pure/tax/withholding-tables.test.ts`).
 *
 * - RP23: Rev. Proc. 2023-34 § 3 (2024 items),
 *   https://www.irs.gov/pub/irs-drop/rp-23-34.pdf
 * - T24: Pub 15-T (2024), https://www.irs.gov/pub/irs-prior/p15t--2024.pdf
 */
import type {
  Cited,
  FilingStatus,
  RateScheduleRow,
  WithholdingRow,
} from "./types";

export const PUBLISHED_2024_WITHHOLDING: {
  readonly rateSchedule: Readonly<
    Record<FilingStatus, Cited<RateScheduleRow[]>>
  >;
  readonly standardDeduction: Readonly<Record<FilingStatus, Cited<number>>>;
  readonly withholding: Readonly<
    Record<
      FilingStatus,
      {
        readonly standard: Cited<WithholdingRow[]>;
        readonly checkbox: Cited<WithholdingRow[]>;
      }
    >
  >;
} = {
  rateSchedule: {
    Single: {
      cite: "Rev. Proc. 2023-34 § 3.01 Table 3 (Unmarried Individuals), p. 6",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 11_600, baseTax: 1_160, rate: 0.12 },
        { over: 47_150, baseTax: 5_426, rate: 0.22 },
        { over: 100_525, baseTax: 17_168.5, rate: 0.24 },
        { over: 191_950, baseTax: 39_110.5, rate: 0.32 },
        { over: 243_725, baseTax: 55_678.5, rate: 0.35 },
        { over: 609_350, baseTax: 183_647.25, rate: 0.37 },
      ],
    },
    MFJ: {
      cite: "Rev. Proc. 2023-34 § 3.01 Table 1 (Married Individuals Filing Joint Returns and Surviving Spouses), p. 5",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 23_200, baseTax: 2_320, rate: 0.12 },
        { over: 94_300, baseTax: 10_852, rate: 0.22 },
        { over: 201_050, baseTax: 34_337, rate: 0.24 },
        { over: 383_900, baseTax: 78_221, rate: 0.32 },
        { over: 487_450, baseTax: 111_357, rate: 0.35 },
        { over: 731_200, baseTax: 196_669.5, rate: 0.37 },
      ],
    },
    HOH: {
      cite: "Rev. Proc. 2023-34 § 3.01 Table 2 (Heads of Households), pp. 5-6",
      value: [
        { over: 0, baseTax: 0, rate: 0.1 },
        { over: 16_550, baseTax: 1_655, rate: 0.12 },
        { over: 63_100, baseTax: 7_241, rate: 0.22 },
        { over: 100_500, baseTax: 15_469, rate: 0.24 },
        { over: 191_950, baseTax: 37_417, rate: 0.32 },
        { over: 243_700, baseTax: 53_977, rate: 0.35 },
        { over: 609_350, baseTax: 181_954.5, rate: 0.37 },
      ],
    },
  },

  standardDeduction: {
    Single: {
      value: 14_600,
      cite: "Rev. Proc. 2023-34 § 3.15(1) (Unmarried Individuals), p. 12",
    },
    MFJ: {
      value: 29_200,
      cite: "Rev. Proc. 2023-34 § 3.15(1) (Married Individuals Filing Joint Returns and Surviving Spouses), p. 12",
    },
    HOH: {
      value: 21_900,
      cite: "Rev. Proc. 2023-34 § 3.15(1) (Heads of Households), p. 12",
    },
  },

  withholding: {
    Single: {
      standard: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, STANDARD, Single or Married Filing Separately, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 6_000, tentative: 0, rate: 0.1 },
          { atLeast: 17_600, tentative: 1_160, rate: 0.12 },
          { atLeast: 53_150, tentative: 5_426, rate: 0.22 },
          { atLeast: 106_525, tentative: 17_168.5, rate: 0.24 },
          { atLeast: 197_950, tentative: 39_110.5, rate: 0.32 },
          { atLeast: 249_725, tentative: 55_678.5, rate: 0.35 },
          { atLeast: 615_350, tentative: 183_647.25, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, Form W-4 Step 2 Checkbox, Single or Married Filing Separately, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 7_300, tentative: 0, rate: 0.1 },
          { atLeast: 13_100, tentative: 580, rate: 0.12 },
          { atLeast: 30_875, tentative: 2_713, rate: 0.22 },
          { atLeast: 57_563, tentative: 8_584.25, rate: 0.24 },
          { atLeast: 103_275, tentative: 19_555.25, rate: 0.32 },
          { atLeast: 129_163, tentative: 27_839.25, rate: 0.35 },
          { atLeast: 311_975, tentative: 91_823.63, rate: 0.37 },
        ],
      },
    },
    MFJ: {
      standard: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, STANDARD, Married Filing Jointly, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 16_300, tentative: 0, rate: 0.1 },
          { atLeast: 39_500, tentative: 2_320, rate: 0.12 },
          { atLeast: 110_600, tentative: 10_852, rate: 0.22 },
          { atLeast: 217_350, tentative: 34_337, rate: 0.24 },
          { atLeast: 400_200, tentative: 78_221, rate: 0.32 },
          { atLeast: 503_750, tentative: 111_357, rate: 0.35 },
          { atLeast: 747_500, tentative: 196_669.5, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, Form W-4 Step 2 Checkbox, Married Filing Jointly, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 14_600, tentative: 0, rate: 0.1 },
          { atLeast: 26_200, tentative: 1_160, rate: 0.12 },
          { atLeast: 61_750, tentative: 5_426, rate: 0.22 },
          { atLeast: 115_125, tentative: 17_168.5, rate: 0.24 },
          { atLeast: 206_550, tentative: 39_110.5, rate: 0.32 },
          { atLeast: 258_325, tentative: 55_678.5, rate: 0.35 },
          { atLeast: 380_200, tentative: 98_334.75, rate: 0.37 },
        ],
      },
    },
    HOH: {
      standard: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, STANDARD, Head of Household, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 13_300, tentative: 0, rate: 0.1 },
          { atLeast: 29_850, tentative: 1_655, rate: 0.12 },
          { atLeast: 76_400, tentative: 7_241, rate: 0.22 },
          { atLeast: 113_800, tentative: 15_469, rate: 0.24 },
          { atLeast: 205_250, tentative: 37_417, rate: 0.32 },
          { atLeast: 257_000, tentative: 53_977, rate: 0.35 },
          { atLeast: 622_650, tentative: 181_954.5, rate: 0.37 },
        ],
      },
      checkbox: {
        cite: "Pub 15-T (2024) § 1, Annual Percentage Method tables, Form W-4 Step 2 Checkbox, Head of Household, p. 11",
        value: [
          { atLeast: 0, tentative: 0, rate: 0 },
          { atLeast: 10_950, tentative: 0, rate: 0.1 },
          { atLeast: 19_225, tentative: 827.5, rate: 0.12 },
          { atLeast: 42_500, tentative: 3_620.5, rate: 0.22 },
          { atLeast: 61_200, tentative: 7_734.5, rate: 0.24 },
          { atLeast: 106_925, tentative: 18_708.5, rate: 0.32 },
          { atLeast: 132_800, tentative: 26_988.5, rate: 0.35 },
          { atLeast: 315_625, tentative: 90_977.25, rate: 0.37 },
        ],
      },
    },
  },
};
