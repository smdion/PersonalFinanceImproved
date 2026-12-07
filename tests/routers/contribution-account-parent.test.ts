/** A new contribution account sent with no parent category takes its type's;
 *  an edit that leaves it out keeps the stored one. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { createTestCallerFor, seedPerson } from "./setup";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

describe("contribution.accounts parent category", () => {
  it("a new one takes the type's parent; an edit keeps the stored one", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "Pat", "1990-01-01");
      const base = {
        personId,
        accountType: "brokerage" as const,
        taxTreatment: "after_tax" as const,
        employerMatchType: "none" as const,
      };
      const created = await caller.contribution.accounts.create(base);
      expect(created!.parentCategory).toBe("Portfolio");
      const sent = await caller.contribution.accounts.create({
        ...base,
        parentCategory: "Retirement",
      });
      expect(sent!.parentCategory).toBe("Retirement");
      const updated = await caller.contribution.accounts.update({
        ...base,
        id: sent!.id,
      });
      expect(updated!.parentCategory).toBe("Retirement");
    } finally {
      cleanup();
    }
  });
});
