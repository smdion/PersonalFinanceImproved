import { describe, it, expect } from "vitest";
import {
  credentialsRefusedSentence,
  noBudgetAppRefusal,
  noConnectionRefusal,
  noSyncedMonthRefusal,
  orphanedLinkFact,
  orphanedLinkRefusal,
  type CanTake,
} from "@/lib/config/display-labels";
import { canTakeStep } from "@/lib/context/user-context";

const admin: CanTake = canTakeStep({
  name: "Alex",
  role: "admin",
  permissions: [],
});
const budgetHolder: CanTake = canTakeStep({
  name: "Sam",
  role: "viewer",
  permissions: ["budget", "savings", "sync"],
});

const viewer: CanTake = canTakeStep({
  name: "Sam",
  role: "viewer",
  permissions: [],
});
const groceries = { name: "Groceries", kind: "budget item" } as const;
const roofFund = { name: "Roof Fund", kind: "savings goal" } as const;

describe("an orphaned link's refusal points at the page that links it again", () => {
  it("a budget item's at the Budget page, behind the Budget permission", () => {
    const refusal = (canTake: CanTake) =>
      orphanedLinkRefusal("Actual", canTake, groceries);
    expect(refusal(budgetHolder)).toBe(
      '"Groceries" is linked to a category that no longer exists in Actual. Link it again on the Budget page.',
    );
    expect(refusal(admin)).toBe(refusal(budgetHolder));
    expect(refusal(viewer)).toBe(
      '"Groceries" is linked to a category that no longer exists in Actual. Someone with the Budget permission can link it again on the Budget page.',
    );
  });

  it("a savings goal's at the Savings page, behind the Savings permission", () => {
    const refusal = (canTake: CanTake) =>
      orphanedLinkRefusal("YNAB", canTake, roofFund);
    expect(refusal(budgetHolder)).toBe(
      '"Roof Fund" is linked to a category that no longer exists in YNAB. Unlink it on the Savings page. Then link it again.',
    );
    expect(refusal(viewer)).toBe(
      '"Roof Fund" is linked to a category that no longer exists in YNAB. Someone with the Savings permission can unlink it on the Savings page and link it again.',
    );
  });
});

describe("budget app refusals", () => {
  it("give an admin the step in Settings → Integrations", () => {
    expect(noBudgetAppRefusal(admin)).toBe(
      "No budget app is chosen for sync. Choose one in Settings → Integrations.",
    );
    expect(noConnectionRefusal("ynab", admin)).toBe(
      "No YNAB connection is set up. Save its credentials in Settings → Integrations first.",
    );
  });

  it("tell a reader past every gate but admin that an admin can take it", () => {
    expect(noBudgetAppRefusal(budgetHolder)).toBe(
      "No budget app is chosen for sync. An admin can choose one in Settings → Integrations.",
    );
    expect(noConnectionRefusal("actual", budgetHolder)).toBe(
      "No Actual Budget connection is set up. An admin can save its credentials in Settings → Integrations.",
    );
  });

  it("a client states an orphaned link as a fact with no remedy, true for every reader", () => {
    expect(orphanedLinkFact("Actual", "An item")).toBe(
      "An item is linked to a category that no longer exists in Actual.",
    );
  });
});

describe("the remaining step refusals", () => {
  it("a pull with no cached month asks a Sync holder to run Sync, and tells anyone else who can", () => {
    expect(noSyncedMonthRefusal("ynab", budgetHolder)).toBe(
      "Ledgr has no copy of this month from YNAB yet. Run Sync first.",
    );
    expect(noSyncedMonthRefusal("actual", viewer)).toBe(
      "Ledgr has no copy of this month from Actual Budget yet. Someone with the Sync permission can run Sync.",
    );
  });

  it("rejected credentials name the admin who can reconnect, for any reader", () => {
    expect(credentialsRefusedSentence("Tiingo")).toBe(
      "Tiingo didn't accept Ledgr's credentials. An admin can reconnect it in Settings → Integrations.",
    );
  });
});
