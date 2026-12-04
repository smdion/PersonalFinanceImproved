import { describe, it, expect } from "vitest";
import { classifyContributionResolution } from "@/lib/pure/contributions/profile-fields";

// ---------------------------------------------------------------------------
// classifyContributionResolution
// ---------------------------------------------------------------------------

describe("classifyContributionResolution", () => {
  const rawIds = new Set([1, 2, 3]);
  const readable = () => false;

  it("returns unreadable_in_profile when the read left out the entry's amount", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      {},
      new Set([1]),
      new Set(),
      (id) => id === 1,
    );
    expect(status).toBe("unreadable_in_profile");
  });

  it("returns account_unavailable when the account isn't in the global active fetch", () => {
    const status = classifyContributionResolution(
      99,
      rawIds,
      {},
      new Set(),
      new Set(),
      readable,
    );
    expect(status).toBe("account_unavailable");
  });

  it("returns not_in_profile when the profile has no contributionValue entry", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      {},
      new Set([1]),
      new Set(),
      readable,
    );
    expect(status).toBe("not_in_profile");
  });

  it("returns inactive_in_profile when the profile's entry sets isActive: false", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      { "1": { contributionValue: "100", isActive: false } },
      new Set(),
      new Set(),
      readable,
    );
    expect(status).toBe("inactive_in_profile");
  });

  it("returns inactive_in_sandbox when the profile resolves but the account didn't survive the sandbox overlay", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      { "1": { contributionValue: "100" } },
      new Set(), // sandbox overlay dropped it
      new Set(),
      readable,
    );
    expect(status).toBe("inactive_in_sandbox");
  });

  it("returns no_pay_period when the account resolved but has no resolvable pay period", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      { "1": { contributionValue: "100" } },
      new Set([1]),
      new Set([1]),
      readable,
    );
    expect(status).toBe("no_pay_period");
  });

  it("returns ok when the account fully resolves", () => {
    const status = classifyContributionResolution(
      1,
      rawIds,
      { "1": { contributionValue: "100" } },
      new Set([1]),
      new Set(),
      readable,
    );
    expect(status).toBe("ok");
  });
});
