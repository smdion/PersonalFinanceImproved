import { describe, it, expect } from "vitest";
import {
  NO_READER,
  noBudgetAppRefusal,
  noConnectionRefusal,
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

describe("budget app refusals", () => {
  it("give an admin the step in Settings → Integrations", () => {
    expect(orphanedLinkRefusal("Actual", admin, "Groceries")).toBe(
      '"Groceries" is linked to a category that no longer exists in Actual. Link it again in Settings → Integrations.',
    );
    expect(noBudgetAppRefusal(admin)).toBe(
      "No budget app is chosen for sync. Choose one in Settings → Integrations.",
    );
    expect(noConnectionRefusal("ynab", admin)).toBe(
      "No YNAB connection is set up. Save its credentials in Settings → Integrations first.",
    );
  });

  it("tell a reader past every gate but admin that an admin can take it", () => {
    expect(orphanedLinkRefusal("Actual", budgetHolder, "Groceries")).toBe(
      '"Groceries" is linked to a category that no longer exists in Actual. An admin can link it again in Settings → Integrations.',
    );
    expect(noBudgetAppRefusal(budgetHolder)).toBe(
      "No budget app is chosen for sync. An admin can choose one in Settings → Integrations.",
    );
    expect(noConnectionRefusal("actual", budgetHolder)).toBe(
      "No Actual Budget connection is set up. An admin can save its credentials in Settings → Integrations.",
    );
  });

  it("word a refusal raised before any reader is known as true for every reader", () => {
    expect(orphanedLinkRefusal("Actual", NO_READER)).toBe(
      "An item is linked to a category that no longer exists in Actual. An admin can link it again in Settings → Integrations.",
    );
  });
});
