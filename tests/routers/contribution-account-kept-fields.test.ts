/** An account edit says what it changes: a field it leaves out keeps the stored value, as the
 *  Paycheck page's inline edits send only the field edited. Create keeps its defaults, and the
 *  ownership checks read the row the edit leaves. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import {
  createTestCallerFor,
  seedContributionAccount,
  seedPerson,
} from "./setup";
import {
  JOINT_PERCENT_REFUSED,
  OWNERSHIP_REFUSED,
} from "@/lib/config/display-labels";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

describe("contribution.accounts.update keeps the fields it isn't sent", () => {
  it("an inline edit keeps the match tax type, auto-maximize, priority and parent", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "Alex", "1990-01-01");
      const id = seedContributionAccount(db, {
        personId,
        accountType: "401k",
        parentCategory: "Portfolio",
        taxTreatment: "tax_free",
        employerMatchType: "dollar_match",
        employerMatchValue: "1000",
        employerMatchTaxTreatment: "tax_free",
        autoMaximize: true,
        allocationPriority: 3,
      });
      const updated = await caller.contribution.accounts.update({
        id,
        personId,
        accountType: "401k",
        taxTreatment: "tax_free",
        employerMatchType: "dollar_match",
        isActive: true,
        label: "Renamed",
      });
      expect(updated).toMatchObject({
        label: "Renamed",
        parentCategory: "Portfolio",
        employerMatchTaxTreatment: "tax_free",
        autoMaximize: true,
        allocationPriority: 3,
        ownership: "individual",
      });
    } finally {
      cleanup();
    }
  });

  it("an edit that leaves out ownership and isActive keeps a joint, inactive account", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const id = seedContributionAccount(db, {
        personId: null,
        ownership: "joint",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        isActive: false,
      });
      const updated = await caller.contribution.accounts.update({
        id,
        personId: null,
        accountType: "brokerage",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        label: "Joint savings",
      });
      expect(updated).toMatchObject({
        ownership: "joint",
        isActive: false,
        label: "Joint savings",
      });
    } finally {
      cleanup();
    }
  });

  it("the ownership checks read the stored ownership when the edit leaves it out", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "Sam", "1990-01-01");
      const joint = seedContributionAccount(db, {
        personId: null,
        ownership: "joint",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
      });
      const edit = {
        id: joint,
        personId: null,
        accountType: "brokerage" as const,
        taxTreatment: "after_tax" as const,
        employerMatchType: "none" as const,
      };
      await expect(
        caller.contribution.accounts.update({
          ...edit,
          accountType: "401k",
          taxTreatment: "pre_tax",
        }),
      ).rejects.toThrow(OWNERSHIP_REFUSED.limitedType);
      await expect(
        caller.contribution.accounts.update({
          ...edit,
          employerMatchType: "percent_of_contribution",
          employerMatchRate: "0.5",
        }),
      ).rejects.toThrow(JOINT_PERCENT_REFUSED.match);
      await expect(
        caller.contribution.accounts.update({ ...edit, personId }),
      ).rejects.toThrow(OWNERSHIP_REFUSED.personId);
      const individual = seedContributionAccount(db, { personId });
      await expect(
        caller.contribution.accounts.update({
          id: individual,
          personId: null,
          accountType: "401k",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
        }),
      ).rejects.toThrow(OWNERSHIP_REFUSED.personId);
    } finally {
      cleanup();
    }
  });

  it("an edit of a row that doesn't exist is refused as not found", async () => {
    const { caller, cleanup } = await createTestCaller();
    try {
      await expect(
        caller.contribution.accounts.update({
          id: 999999,
          personId: null,
          accountType: "brokerage",
          taxTreatment: "after_tax",
          employerMatchType: "none",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    } finally {
      cleanup();
    }
  });
});

describe("contribution.accounts.create keeps its defaults", () => {
  it("a new account with none of the defaulted fields takes each default", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "Alex", "1990-01-01");
      const created = await caller.contribution.accounts.create({
        personId,
        accountType: "401k",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
      });
      expect(created).toMatchObject({
        ownership: "individual",
        employerMatchTaxTreatment: "pre_tax",
        autoMaximize: false,
        isActive: true,
        allocationPriority: 0,
        parentCategory: "Retirement",
      });
      await expect(
        caller.contribution.accounts.create({
          personId: null,
          ownership: "joint",
          accountType: "401k",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
        }),
      ).rejects.toThrow(OWNERSHIP_REFUSED.limitedType);
      await expect(
        caller.contribution.accounts.create({
          personId: null,
          accountType: "brokerage",
          taxTreatment: "after_tax",
          employerMatchType: "none",
        }),
      ).rejects.toThrow(OWNERSHIP_REFUSED.personId);
    } finally {
      cleanup();
    }
  });
});
