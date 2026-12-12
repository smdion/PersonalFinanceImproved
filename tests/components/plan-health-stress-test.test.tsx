import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { queryCalls, resetTrpcMock, setQuery } from "./trpc-mock";

/** The active profiles and the latest snapshot. */
const latest = { selection: {} };

// The stress test panel inside PlanHealthCard calls
// trpc.projection.computeStressTest.useQuery directly.
vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { PlanHealthCard } from "@/components/retirement/plan-health";

afterEach(() => {
  resetTrpcMock();
});

describe("PlanHealthCard's stress test", () => {
  it("shows what the stress test's projection left out", () => {
    setQuery("projection.computeStressTest", {
      scenarios: [],
      retirementAge: 65,
      notes: ["A stress test note"],
    });
    render(
      <PlanHealthCard retirementHorizonYears={30} projectionInput={latest} />,
    );
    expect(screen.getByText("A stress test note")).toBeInTheDocument();
  });

  it("runs on the profiles and snapshot the page shows", () => {
    setQuery("projection.computeStressTest", {
      scenarios: [],
      retirementAge: 65,
      notes: [],
    });
    const viewed = { selection: { retirement: 5, salary: 3 }, snapshotId: 9 };
    render(
      <PlanHealthCard retirementHorizonYears={30} projectionInput={viewed} />,
    );
    expect(queryCalls("projection.computeStressTest")).toEqual([viewed]);
  });

  it("shows the projection's own return: its return table's range", () => {
    setQuery("projection.computeStressTest", {
      scenarios: [],
      retirementAge: 65,
      notes: [],
    });
    render(
      <PlanHealthCard
        retirementHorizonYears={30}
        projectionInput={latest}
        returnRates={[
          { age: 40, rate: 0.07 },
          { age: 66, rate: 0.05 },
        ]}
        inflationRate={0.03}
        salaryGrowthRate={0.02}
      />,
    );
    const row = screen.getByText("Your projection").closest("tr");
    expect(row).toHaveTextContent("5.0%–7.0%");
  });
});
