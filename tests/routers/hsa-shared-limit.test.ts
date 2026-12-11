/**
 * A married household's HSA under one shared family limit (Pub 969): the figures beside the
 * money read the limit the cap holds it to. Invented household, 2026 tables (family 8,750,
 * self-only 4,400, Rev. Proc. 2025-19).
 */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import {
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import { SK_TAX_FILING_STATUS } from "@/lib/constants/settings-keys";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});
type Caller = Awaited<ReturnType<typeof createTestCaller>>;

type Hsa = {
  personId: number | null;
  coverage: "self_only" | "family";
  ownership?: "individual" | "joint";
};

/** Alex and Sam (each with a job), filing `filing`, with `rows` of HSA money at $1,000 a year. */
async function summaryOf(
  t: Caller,
  filing: string,
  rows: (people: { alex: number; sam: number }) => Hsa[],
) {
  const alex = await seedPerson(t.db, "Alex", "1984-03-02");
  const sam = await seedPerson(t.db, "Sam", "1985-07-20");
  const jobs = new Map(
    [alex, sam].map((p) => [p, seedJob(t.db, p, { annualSalary: "90000" })]),
  );
  const ids = rows({ alex, sam }).map((r) =>
    seedContributionAccount(t.db, {
      personId: r.personId,
      jobId: r.personId === null ? null : jobs.get(r.personId)!,
      accountType: "hsa",
      taxTreatment: "hsa",
      hsaCoverageType: r.coverage,
      ownership: r.ownership ?? "individual",
    }),
  );
  const profileId = seedContributionProfile(t.db, {
    name: "HSA",
    contributionActiveFields: {
      contributionAccounts: Object.fromEntries(
        ids.map((id) => [
          String(id),
          { contributionValue: "1000", contributionMethod: "fixed_annual" },
        ]),
      ),
    },
  });
  t.db
    .insert(schema.appSettings)
    .values({ key: SK_TAX_FILING_STATUS, value: filing })
    .run();
  return t.caller.contribution.computeSummary({
    contributionProfileId: profileId,
  });
}

describe("a joint HSA row's limit", () => {
  it("reads the shared family limit the cap holds it to, whatever its own coverage", async () => {
    const t = await createTestCaller();
    try {
      // Married, Alex on Family: the household shares one family limit.
      const result = await summaryOf(t, "MFJ", ({ alex }) => [
        { personId: alex, coverage: "family" },
        { personId: null, coverage: "self_only", ownership: "joint" },
      ]);
      const joint = result.jointAccountTypes.find(
        (a) => a.categoryKey === "hsa",
      )!;
      expect(joint.limit).toBe(8750);
      expect(joint.limitCoverage).toBe("family");
      // The row's own stored coverage is still shown as stored.
      expect(joint.hsaCoverageType).toBe("self_only");
    } finally {
      t.cleanup();
    }
  });

  it("keeps the row's own coverage when no one shares a family limit", async () => {
    const t = await createTestCaller();
    try {
      // A single filer: no limit is shared, so the card keeps the row's own Family coverage.
      const result = await summaryOf(t, "Single", () => [
        { personId: null, coverage: "family", ownership: "joint" },
      ]);
      const joint = result.jointAccountTypes.find(
        (a) => a.categoryKey === "hsa",
      )!;
      expect(joint.limit).toBe(8750);
      expect(joint.limitCoverage).toBe("family");
    } finally {
      t.cleanup();
    }
  });
});
