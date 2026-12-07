/**
 * The plan's projection request reads the saved snapshot leniently: a value
 * that isn't an id is left out, so the run reads the latest, and is named.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { usePlanEngineInput } from "@/lib/hooks/use-plan-engine-input";
import { resetTrpcMock, setQuery } from "../components/trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));

beforeEach(() => {
  localStorage.clear();
  resetTrpcMock();
  setQuery("contributionProfile.list", []);
  setQuery("salaryProfile.list", []);
  setQuery("retirement.retirementProfiles.list", []);
});

describe("usePlanEngineInput", () => {
  it.each([
    [7, 7, false],
    ["7", 7, false],
    ["seven", undefined, true],
    [-1, undefined, true],
    [null, undefined, false],
  ])(
    "sends a saved snapshot %j as %j; unreadable: %j",
    (stored, snapshotId, unreadable) => {
      setQuery("settings.appSettings.list", [
        { key: "retirement_snapshot_id", value: stored },
      ]);
      const plan = renderHook(() => usePlanEngineInput()).result.current;
      expect(plan.input.snapshotId).toBe(snapshotId);
      expect(plan.snapshotUnreadable).toBe(unreadable);
    },
  );
});
