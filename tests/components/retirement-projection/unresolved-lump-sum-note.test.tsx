/**
 * The Retirement page names each lump sum that picks no single account, and
 * says where its money goes. The card mounts on mocked tRPC whose
 * `projection.computeProjection` answers with a real engine run.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider } from "@/lib/context/user-context";
import { calculateProjection } from "@/lib/pure/engine";
import { SK_RETIREMENT_MC_AUTOLOAD } from "@/lib/constants/settings-keys";
import { annAndBo, engineDataFor, people } from "../projection-household";
import { resetTrpcMock, setQuery } from "../trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../trpc-mock")).trpc,
}));
vi.mock("recharts", () => {
  const Box = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  const Nothing = () => null;
  return {
    ResponsiveContainer: Box,
    ComposedChart: Box,
    LineChart: Box,
    AreaChart: Box,
    BarChart: Box,
    Bar: Nothing,
    Area: Nothing,
    Line: Nothing,
    XAxis: Nothing,
    YAxis: Nothing,
    CartesianGrid: Nothing,
    Tooltip: Nothing,
    Legend: Nothing,
    ReferenceLine: Nothing,
    ReferenceArea: Nothing,
    ReferenceDot: Nothing,
    Cell: Nothing,
    Label: Nothing,
  };
});

import { ProjectionCard } from "@/components/retirement-projection";

/** Ann's 401k is the household's only Traditional 401k; one lump sum names
 *  a 401k no account carries, one names Ann's. */
const run = (lumpSums: { targetAccountName: string; label?: string }[]) =>
  engineDataFor(
    calculateProjection(
      annAndBo({
        decumulationOverrides: [
          {
            year: 2035,
            lumpSums: lumpSums.map((ls) => ({
              amount: 5_000,
              targetAccount: "401k",
              taxType: "traditional",
              ...ls,
            })),
          },
        ],
      }),
    ),
  );

beforeEach(() => {
  resetTrpcMock();
  localStorage.clear();
  setQuery("settings.appSettings.list", [
    { key: SK_RETIREMENT_MC_AUTOLOAD, value: false },
  ]);
  setQuery("contribution.computeSummary", { people: [] });
  setQuery("contribution.computeHighIncomeLine", {
    threshold: 200_000,
    basis: "MFJ",
  });
});

const renderCard = () =>
  render(
    <UserProvider user={{ name: "Ann", role: "admin", permissions: [] }}>
      <TooltipProvider>
        <ProjectionCard
          people={people}
          withdrawalRate={0.04}
          dollarMode="real"
          onDollarModeChange={vi.fn()}
        />
      </TooltipProvider>
    </UserProvider>,
  );

describe("the note on a lump sum that picks no single account", () => {
  it("names the lump sum, why it picks none, and where its money goes", async () => {
    setQuery(
      "projection.computeProjection",
      run([
        { targetAccountName: "Closed 401k", label: "Old plan rollover" },
        { targetAccountName: "Ann 401k" },
      ]),
    );
    renderCard();
    expect(
      await screen.findByText(
        'Lump sum "Old plan rollover" of $5,000.00 in 2035 matches no single account: no account is named "Closed 401k". It is shared by balance among the Traditional 401k accounts in Retirement.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/matches no single account/)).toHaveLength(1);
  });

  it("shows no note when every lump sum picks its account", async () => {
    setQuery(
      "projection.computeProjection",
      run([{ targetAccountName: "Ann 401k" }]),
    );
    renderCard();
    await screen.findByRole("table");
    expect(screen.queryByText(/matches no single account/)).toBeNull();
  });
});
