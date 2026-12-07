/**
 * useMilestones gates each optional input by MILESTONE_INPUT_PERMISSION, as
 * the server's recording does (tests/routers/milestones-active-input.test.ts):
 * a viewer without an input's permission never queries it and judges it null.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useMilestones } from "@/lib/hooks/use-milestones";
import { MILESTONE_INPUT_PERMISSION } from "@/lib/config/milestone-input-permissions";
import type { Permission } from "@/lib/config/permissions";
import { queryOptions, resetTrpcMock, setQuery } from "../components/trpc-mock";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  built: vi.fn(),
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));
vi.mock("@/lib/context/user-context", async (orig) => ({
  ...(await orig<typeof import("@/lib/context/user-context")>()),
  useUser: () => ({
    role: "viewer",
    name: "Test",
    permissions: state.permissions,
  }),
}));
vi.mock("@/lib/hooks/use-high-income-line", () => ({
  useHighIncomeLine: () => ({
    threshold: 200_000,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/hooks/use-profile-id-setting", () => ({
  useIntegerSetting: () => [-1],
}));
vi.mock("@/lib/hooks/use-contribution-summary-input", () => ({
  useContributionSummaryInput: () => ({}),
}));
vi.mock("@/lib/hooks/use-year-end-targeting", () => ({
  useYearEndTargetingInput: () => undefined,
}));
vi.mock("@/lib/hooks/use-dashboard-projection", () => ({
  useDashboardProjection: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("@/lib/pure/advice/milestones/input", () => ({
  buildMilestoneInput: (args: unknown) => {
    state.built(args);
    return {};
  },
}));
vi.mock("@/lib/pure/advice/milestones/milestones", () => ({
  evaluateMilestones: () => [],
}));

/** Each optional input and the query that reads it. */
const READS = [
  ["holdings", "investments.getHoldingsOverview"],
  ["buyingMonths", "investments.computeBuyingMonths"],
  ["brokerageGoals", "brokerage.listGoals"],
] as const;

beforeEach(() => {
  resetTrpcMock();
  state.built.mockClear();
  setQuery("milestones.computeInputs", {});
  setQuery("investments.getHoldingsOverview", {});
  setQuery("investments.computeBuyingMonths", []);
  setQuery("brokerage.listGoals", []);
});

/** The arguments the hook's last render built the milestone input from. */
function builtFor(permissions: Permission[]) {
  state.permissions = permissions;
  state.built.mockClear();
  renderHook(() => useMilestones());
  const args: unknown = state.built.mock.lastCall?.[0];
  expect(args).toBeTypeOf("object");
  return new Map(Object.entries(args ?? {}));
}

describe("useMilestones — optional inputs by permission", () => {
  it("each optional read follows MILESTONE_INPUT_PERMISSION", () => {
    for (const [input] of READS) {
      const permission = MILESTONE_INPUT_PERMISSION[input];
      const built = builtFor([permission]);
      for (const [other, path] of READS) {
        const allowed = MILESTONE_INPUT_PERMISSION[other] === permission;
        expect(queryOptions(path).at(-1), `${input} → ${other}`).toEqual({
          enabled: allowed,
        });
        expect(built.get(other) === null, `${input} → ${other}`).toBe(!allowed);
      }
    }
  });

  it("a viewer with no permission queries none and judges each as null", () => {
    const built = builtFor([]);
    for (const [input, path] of READS) {
      expect(queryOptions(path).at(-1), input).toEqual({ enabled: false });
      expect(built.get(input), input).toBeNull();
    }
  });
});
