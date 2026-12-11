/** Performance → realized vs assumed card. Invented data only. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { resetTrpcMock, setQuery } from "./trpc-mock";

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

/** An annual row: 10,000 at the start unless given, no flows unless given. */
const annualRow = (
  category: string,
  year: number,
  annualReturnPct: number,
  beginningBalance = 10_000,
  distributions = 0,
) => ({
  category,
  year,
  annualReturnPct,
  beginningBalance,
  totalContributions: 0,
  distributions,
  fees: 0,
  rollovers: 0,
});

beforeEach(() => {
  resetTrpcMock();
  setQuery("performance.computeSummary", {
    annualRows: [
      annualRow("Portfolio", 2019, 0.1),
      annualRow("Portfolio", 2020, 0.2),
      annualRow("Retirement", 2020, 0.9),
    ],
  });
  setQuery("retirement.returnRates.list", [{ age: 30, rateOfReturn: "0.08" }]);
  setQuery("people.list", [{ id: 1, dateOfBirth: "1985-01-01" }]);
});

const { RealizedVsAssumedCard } =
  await import("@/components/performance/realized-vs-assumed-card");

describe("RealizedVsAssumedCard", () => {
  it("compares the Portfolio's compounded return with the assumed rate", () => {
    render(<RealizedVsAssumedCard />);
    // √(1.1 × 1.2) − 1 ≈ 14.9% vs 8.0% → +6.9 points.
    expect(screen.getByText("14.9%")).toBeInTheDocument();
    expect(screen.getByText("+6.9 points")).toBeInTheDocument();
    expect(screen.queryByText(/Left out/)).toBeNull();
  });

  it("names a year it leaves out for capital below zero", () => {
    setQuery("performance.computeSummary", {
      annualRows: [
        annualRow("Portfolio", 2019, 0.1),
        annualRow("Portfolio", 2020, -4_000 / 1_500, 1_000, 5_000),
        annualRow("Portfolio", 2021, 0.2),
      ],
    });
    render(<RealizedVsAssumedCard />);
    expect(screen.getByText("14.9%")).toBeInTheDocument();
    expect(screen.getByText(/Left out: 2020\./)).toBeInTheDocument();
  });
});
