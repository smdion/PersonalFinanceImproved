import { describe, it, expect } from "vitest";
import {
  PERMISSION_LABELS,
  remedyText,
  type CanTake,
  type Remedy,
} from "@/lib/config/display-labels";
import { PERMISSIONS } from "@/lib/config/permissions";
import { canTakeStep } from "@/lib/context/user-context";

const adminStep: Remedy = {
  gate: "admin",
  how: "Open the box and turn the key.",
  what: "turn the key",
};
const budgetStep: Remedy = {
  gate: "budget",
  how: "Pick a column.",
  what: "pick a column",
};

const admin = { name: "Alex", role: "admin" as const, permissions: [] };
const budgetViewer = {
  name: "Sam",
  role: "viewer" as const,
  permissions: ["budget" as const],
};
const viewer = { name: "Sam", role: "viewer" as const, permissions: [] };

describe("canTakeStep", () => {
  it("passes an admin through every gate", () => {
    const canTake: CanTake = canTakeStep(admin);
    expect(canTake("admin")).toBe(true);
    expect(PERMISSIONS.every((p) => canTake(p))).toBe(true);
  });

  it("passes a viewer only through the permissions they hold", () => {
    expect(canTakeStep(budgetViewer)("budget")).toBe(true);
    expect(canTakeStep(budgetViewer)("sync")).toBe(false);
    expect(canTakeStep(budgetViewer)("admin")).toBe(false);
    expect(canTakeStep(viewer)("budget")).toBe(false);
  });
});

describe("remedyText", () => {
  it("gives the step to a reader who can take it", () => {
    expect(remedyText(adminStep, canTakeStep(admin))).toBe(
      "Open the box and turn the key.",
    );
    expect(remedyText(budgetStep, canTakeStep(budgetViewer))).toBe(
      "Pick a column.",
    );
  });

  it("names who can take it to anyone else", () => {
    expect(remedyText(adminStep, canTakeStep(budgetViewer))).toBe(
      "An admin can turn the key.",
    );
    expect(remedyText(budgetStep, canTakeStep(viewer))).toBe(
      "Someone with the Budget permission can pick a column.",
    );
  });

  it("names each permission as RBAC Groups grants it", () => {
    expect(PERMISSION_LABELS.scenario).toBe("Plan");
    expect(PERMISSION_LABELS.contributionProfile).toBe("Contribution Profile");
  });
});
