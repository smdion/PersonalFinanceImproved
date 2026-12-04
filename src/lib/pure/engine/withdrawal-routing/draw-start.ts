/** Where bracket filling's discretionary draw starts, from routing's bracket input. */
import { roundToCents, safeDivide } from "../../../utils/math";
import { SS_TAX_TIER1_INCLUSION_RATE } from "../../../config/ss-tax";
import { taxableSSFor } from "../tax-estimation";
import { conversionIncome } from "../conversion-income";
import type { DrawState } from "../draw-position";
import type { RouteBracketInfo } from "./types";

/** The conversion bracket filling reserves room for: its target bracket's
 *  gross-income ceiling, and the Traditional it can still convert. */
type ConversionReservation = { incomeCeiling: number; sourceLeft: number };

/** The base floor (taxable SS, Traditional, the reserved conversion), with the
 *  year's benefits taxed at the provisional income before the draw, the
 *  reserved conversion in it (`taxableSSFor`'s rule). */
export function drawStart(
  bracketInfo: RouteBracketInfo,
  traditionalDrawn: number,
  reservation: ConversionReservation | undefined,
): Omit<DrawState, "brokerageBasisRatio"> {
  const { ssIncome, filingStatus } = bracketInfo;
  const proRata = bracketInfo.ranking.rothProRata;
  const benefits =
    filingStatus && ssIncome && ssIncome.gross > 0
      ? { ...ssIncome, filingStatus }
      : undefined;
  const priced = {
    totalTraditionalWithdrawal: traditionalDrawn,
    rothTaxableGrowth: 0,
    brokerageGainsPortion: 0,
  };
  // With no benefits taxed, routing's taxable share stands and a conversion adds only itself.
  const income = conversionIncome(
    benefits
      ? {
          socialSecurity: {
            gross: benefits.gross,
            taxable: taxableSSFor(
              benefits.gross,
              benefits.otherIncome,
              priced,
              benefits.filingStatus,
              0,
            ),
          },
          wages: benefits.otherIncome,
          ...priced,
          filingStatus,
        }
      : {
          socialSecurity: { gross: 0, taxable: bracketInfo.taxableSS },
          wages: 0,
          ...priced,
          filingStatus,
        },
  );
  const wages = benefits ? benefits.otherIncome : 0;
  // The conversion fills the ceiling above the year's income before it, the
  // benefits it makes taxable included.
  const before = wages + income.taxableSS(0) + traditionalDrawn;
  const converted = reservation
    ? Math.max(
        0,
        roundToCents(
          Math.min(
            income.within(reservation.incomeCeiling - before),
            reservation.sourceLeft,
          ),
        ),
      )
    : 0;
  const otherIncome =
    benefits && benefits.otherIncome + traditionalDrawn + converted;
  const ordinaryIncome =
    wages + income.taxableSS(converted) + traditionalDrawn + converted;
  return {
    filingStatus,
    ordinaryIncome,
    gains: 0,
    magi: bracketInfo.magiBeforeThisDraw ?? ordinaryIncome,
    taxBrackets: bracketInfo.taxBrackets ?? [],
    ltcgBrackets: bracketInfo.ltcgBrackets,
    standardDeduction: bracketInfo.standardDeduction,
    // The share of a pro_rata Roth dollar that is unqualified growth.
    rothProRataTaxableShare: Math.min(
      1,
      Math.max(
        0,
        safeDivide(
          proRata.balance - proRata.qualifiedBalance - proRata.basis,
          proRata.balance,
        ),
      ),
    ),
    ...(benefits &&
      otherIncome !== undefined && {
        socialSecurity: {
          gross: benefits.gross,
          provisionalIncome:
            otherIncome + SS_TAX_TIER1_INCLUSION_RATE * benefits.gross,
        },
      }),
    discretionaryWithdrawalOrder: bracketInfo.discretionaryWithdrawalOrder,
    taxMultiplier: bracketInfo.taxMultiplier,
  };
}
