/** A fund edit says what it changes: a field it leaves out keeps the stored value, as the Savings
 *  page's inline edits send no priority or target mode. Create keeps its defaults. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { adminSession, createTestCallerFor } from "./setup";
import { savingsRouter } from "@/server/routers/savings";

const createTestCaller = createTestCallerFor({ savings: savingsRouter });

describe("savings.savingsGoals.update keeps the fields it isn't sent", () => {
  it("an inline edit keeps an ongoing fund's priority and target mode", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const fund = await caller.savings.savingsGoals.create({
        name: "Car repairs",
        targetAmount: "2000",
        priority: 4,
        targetMode: "ongoing",
      });
      // What the fund card's inline edit sends (fund-management-section handleGoalUpdate).
      const updated = await caller.savings.savingsGoals.update({
        id: fund!.id,
        name: fund!.name,
        isActive: fund!.isActive,
        isEmergencyFund: fund!.isEmergencyFund,
        targetDate: null,
        targetAmount: "2500",
      });
      expect(updated).toMatchObject({
        targetAmount: "2500",
        priority: 4,
        targetMode: "ongoing",
      });
    } finally {
      cleanup();
    }
  });

  it("moving a bucket under a parent keeps it a bucket, at its priority", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const parent = await caller.savings.savingsGoals.create({
        name: "Home",
        priority: 1,
      });
      const bucket = await caller.savings.savingsGoals.create({
        name: "Odds and ends",
        priority: 2,
        targetMode: "bucket",
      });
      const updated = await caller.savings.savingsGoals.update({
        id: bucket!.id,
        name: bucket!.name,
        isActive: bucket!.isActive,
        isEmergencyFund: bucket!.isEmergencyFund,
        targetDate: null,
        parentGoalId: parent!.id,
      });
      expect(updated).toMatchObject({
        parentGoalId: parent!.id,
        priority: 2,
        targetMode: "bucket",
      });
    } finally {
      cleanup();
    }
  });

  it("an edit that leaves out isActive and isEmergencyFund keeps an inactive emergency fund", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const fund = await caller.savings.savingsGoals.create({
        name: "Emergency Fund",
        isActive: false,
        isEmergencyFund: true,
      });
      const updated = await caller.savings.savingsGoals.update({
        id: fund!.id,
        name: "Rainy day",
      });
      expect(updated).toMatchObject({
        name: "Rainy day",
        isActive: false,
        isEmergencyFund: true,
      });
    } finally {
      cleanup();
    }
  });

  it("a field an edit sends still changes", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const fund = await caller.savings.savingsGoals.create({
        name: "Gifts",
        priority: 3,
        targetMode: "ongoing",
      });
      const updated = await caller.savings.savingsGoals.update({
        id: fund!.id,
        name: fund!.name,
        priority: 0,
        targetMode: "fixed",
      });
      expect(updated).toMatchObject({ priority: 0, targetMode: "fixed" });
    } finally {
      cleanup();
    }
  });

  it("create still takes its defaults", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const fund = await caller.savings.savingsGoals.create({ name: "New" });
      expect(fund).toMatchObject({
        priority: 0,
        isActive: true,
        isEmergencyFund: false,
        targetMode: "fixed",
      });
    } finally {
      cleanup();
    }
  });
});
