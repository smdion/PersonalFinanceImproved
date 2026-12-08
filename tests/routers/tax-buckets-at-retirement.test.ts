/**
 * projection.computeTaxBucketsAtRetirement equals taxBucketsAtRetirement
 * over computeBreakdown and computeProjection, both pinned procedures, read
 * as a client reads them (JSON), for every baseline household.
 */
import "./setup-mocks";
import "../baseline/mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { taxBucketsAtRetirement } from "@/server/services/tax/tax-buckets-at-retirement";
import { createTestCaller } from "./setup-app";
import { seedHousehold, type Caller } from "../baseline/seed";
import { HOUSEHOLDS } from "../baseline/households";
import { BASELINE_NOW } from "../baseline/router-suite";

/** What a client receives: a JSON round trip. */
const asReceived = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The service over the two pinned procedures' answers. */
async function fromPinned(caller: Caller, selection: unknown) {
  const now = asReceived(await caller.taxBuckets.computeBreakdown());
  const run = asReceived(
    await caller.projection.computeProjection({ selection } as never),
  );
  return {
    projection: asReceived(taxBucketsAtRetirement(now, run)),
    annualInflation: "settings" in run ? run.settings.annualInflation : null,
    asOfYear: run.result?.projectionByYear[0]?.year ?? null,
  };
}

describe("projection.computeTaxBucketsAtRetirement", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: BASELINE_NOW });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("network disabled"))),
    );
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(HOUSEHOLDS.map((h) => [h.key, h] as const))(
    "%s: equals the service over the pinned procedures",
    async (_key, household) => {
      const { caller, cleanup } = await createTestCaller();
      try {
        const ids = await seedHousehold(caller, household);
        const selection = {
          contribution: ids.contributionProfile,
          salary: ids.salaryProfile,
        };
        const served = asReceived(
          await caller.projection.computeTaxBucketsAtRetirement({ selection }),
        );
        expect(served).toEqual(await fromPinned(caller, selection));
      } finally {
        await cleanup();
      }
    },
    120_000,
  );
});
