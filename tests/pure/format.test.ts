import { describe, it, expect, afterEach } from "vitest";
import { formatList } from "@/lib/utils/format-list";
import {
  stripInstitutionSuffix,
  personDisplayName,
  ownerDisplayName,
  formatCurrency,
  formatPercent,
  formatSuccessPercent,
  successPercentPoints,
  formatDate,
  compactCurrency,
  formatNumber,
  buildAccountLabel,
  accountDisplayName,
  maskedAmount,
  maskAmountsInText,
  MASKED_AMOUNT_PATTERN,
} from "@/lib/utils/format";
import {
  formatSyncResultToast,
  withStaleLink,
  withUnreadableItems,
  withUnwritableItems,
} from "@/components/ui/sync-result-toast";
import { staleSyncLinkNote } from "@/lib/config/display-labels";
import { canTakeStep } from "@/lib/context/user-context";
import { setPrivacyMode, isPrivacyMode } from "@/lib/utils/privacy-mode";

/**
 * Display formatter tests (v0.5.x test backfill).
 *
 * Every currency, percent, date, and account name in the UI flows through
 * this module. It was previously excluded from the coverage `include` list
 * because "many helpers lack direct tests" — this file closes the gap so a
 * regression in any formatter fails loudly at CI instead of silently
 * rendering wrong numbers across the app.
 */

describe("stripInstitutionSuffix", () => {
  it("strips a balanced paren group at the end of the label", () => {
    expect(stripInstitutionSuffix("Alice 401k (Fidelity)")).toBe("Alice 401k");
    expect(stripInstitutionSuffix("IRA (Vanguard)")).toBe("IRA");
  });

  it("strips surrounding whitespace before the paren group", () => {
    expect(stripInstitutionSuffix("Bob HSA   (HSA Bank)")).toBe("Bob HSA");
  });

  it("leaves the label alone when there is no trailing paren group", () => {
    expect(stripInstitutionSuffix("Alice 401k")).toBe("Alice 401k");
    expect(stripInstitutionSuffix("")).toBe("");
  });

  it("only strips the trailing group, not inner parens", () => {
    expect(stripInstitutionSuffix("James (Patricia) 401k (Vanguard)")).toBe(
      "James (Patricia) 401k",
    );
  });
});

describe("personDisplayName", () => {
  const peopleMap = new Map<number, string>([
    [1, "Alice"],
    [2, "Bob"],
  ]);

  it("returns the matching person name", () => {
    expect(personDisplayName(1, peopleMap)).toBe("Alice");
    expect(personDisplayName(2, peopleMap)).toBe("Bob");
  });

  it("returns 'Joint' for null or undefined owner id", () => {
    expect(personDisplayName(null, peopleMap)).toBe("Joint");
    expect(personDisplayName(undefined, peopleMap)).toBe("Joint");
  });

  it("names an owner who isn't among the people as not found, never a throw (a database without foreign-key checks)", () => {
    expect(personDisplayName(99, peopleMap)).toBe("Owner not found");
  });

  it("reads a list of people the same way", () => {
    const people = [{ id: 1, name: "Alice" }];
    expect(ownerDisplayName(1, people)).toBe("Alice");
    expect(ownerDisplayName(null, people)).toBe("Joint");
    expect(ownerDisplayName(99, people)).toBe("Owner not found");
  });
});

describe("formatCurrency", () => {
  it("formats positive values with exactly 2 decimal places", () => {
    expect(formatCurrency(1234.5)).toBe("$1,234.50");
    expect(formatCurrency(1000000)).toBe("$1,000,000.00");
    expect(formatCurrency(0)).toBe("$0.00");
  });

  it("formats negative values with a leading minus", () => {
    expect(formatCurrency(-1234.5)).toBe("-$1,234.50");
    expect(formatCurrency(-0.01)).toBe("-$0.01");
  });

  it("rounds to 2 decimals (banker's rounding via Intl)", () => {
    expect(formatCurrency(1.005)).toMatch(/\$1\.0[01]/);
    expect(formatCurrency(1.995)).toMatch(/\$(1\.99|2\.00)/);
  });
});

describe("formatPercent", () => {
  it("converts a decimal to a percent string with 0 decimals by default", () => {
    expect(formatPercent(0.15)).toBe("15%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(1)).toBe("100%");
  });

  it("respects the decimals argument", () => {
    expect(formatPercent(0.2189, 2)).toBe("21.89%");
    expect(formatPercent(0.12345, 1)).toBe("12.3%");
    expect(formatPercent(0.5, 3)).toBe("50.000%");
  });

  it("handles negative values", () => {
    expect(formatPercent(-0.1)).toBe("-10%");
  });
});

describe("successPercentPoints / formatSuccessPercent", () => {
  it("rounds a success rate down, so one below the bar never prints as it", () => {
    expect(successPercentPoints(0.896)).toBe(89);
    expect(successPercentPoints(0.9)).toBe(90);
    expect(successPercentPoints(0.29)).toBe(29);
    expect(successPercentPoints(1)).toBe(100);
    expect(formatSuccessPercent(0.896)).toBe("89%");
  });
});

describe("formatDate", () => {
  it("formats a YYYY-MM-DD string with the 'short' preset as Month Year", () => {
    expect(formatDate("2026-01-15", "short")).toBe("Jan 2026");
    expect(formatDate("2026-12-31", "short")).toBe("Dec 2026");
  });

  it("formats with the 'medium' preset as Mon D, YYYY", () => {
    expect(formatDate("2026-01-05", "medium")).toBe("Jan 5, 2026");
    expect(formatDate("2026-06-15", "medium")).toBe("Jun 15, 2026");
  });

  it("formats with the 'long' preset as Month D, YYYY (spelled-out month)", () => {
    expect(formatDate("2026-01-05", "long")).toBe("January 5, 2026");
    expect(formatDate("2026-06-15", "long")).toBe("June 15, 2026");
  });

  it("formats with the 'default' preset as locale MM/DD/YYYY", () => {
    // en-US locale — "1/5/2026"
    expect(formatDate("2026-01-05")).toMatch(/1\/5\/2026/);
  });

  it("does not shift the date across timezones for date-only strings", () => {
    // Regression guard: "2026-01-01" parsed as UTC midnight would become
    // 2025-12-31 in negative-offset locales. The function appends
    // T00:00:00 to avoid this.
    expect(formatDate("2026-01-01", "medium")).toBe("Jan 1, 2026");
  });

  it("accepts a Date object directly", () => {
    const d = new Date(2026, 0, 15); // Jan 15, 2026 (local)
    expect(formatDate(d, "short")).toBe("Jan 2026");
  });

  it("accepts ISO strings with a time component without double-appending", () => {
    expect(formatDate("2026-03-15T12:00:00.000Z", "short")).toBe("Mar 2026");
  });
});

describe("compactCurrency", () => {
  it("formats values under 1k with no suffix", () => {
    expect(compactCurrency(0)).toBe("$0");
    expect(compactCurrency(500)).toBe("$500");
    expect(compactCurrency(999)).toBe("$999");
  });

  it("formats thousands with a 'k' suffix and zero decimals", () => {
    expect(compactCurrency(1000)).toBe("$1k");
    expect(compactCurrency(45_000)).toBe("$45k");
    expect(compactCurrency(999_999)).toBe("$1000k");
  });

  it("formats millions with an 'M' suffix and one decimal", () => {
    expect(compactCurrency(1_000_000)).toBe("$1.0M");
    expect(compactCurrency(1_500_000)).toBe("$1.5M");
    expect(compactCurrency(12_345_678)).toBe("$12.3M");
  });

  it("prefixes negative values with a minus sign", () => {
    expect(compactCurrency(-500)).toBe("-$500");
    expect(compactCurrency(-45_000)).toBe("-$45k");
    expect(compactCurrency(-1_500_000)).toBe("-$1.5M");
  });
});

describe("formatNumber", () => {
  it("adds commas to thousands", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(1000)).toBe("1,000");
    expect(formatNumber(999)).toBe("999");
  });

  it("respects the decimals argument", () => {
    expect(formatNumber(1234.5678, 2)).toBe("1,234.57");
    expect(formatNumber(0.1, 4)).toBe("0.1000");
  });

  it("handles negative values", () => {
    expect(formatNumber(-1234567)).toBe("-1,234,567");
  });
});

describe("buildAccountLabel", () => {
  it("builds 'Owner Type (Institution)' for a basic account", () => {
    expect(
      buildAccountLabel({
        ownerName: "Alice",
        accountType: "401k",
        institution: "Fidelity",
      }),
    ).toBe("Alice 401k (Fidelity)");
  });

  it("uses the config display label for proper casing (hsa → HSA)", () => {
    expect(
      buildAccountLabel({
        ownerName: "Alice",
        accountType: "hsa",
        institution: "HSA Bank",
      }),
    ).toBe("Alice HSA (HSA Bank)");
  });

  it("includes a custom label between owner and type", () => {
    expect(
      buildAccountLabel({
        accountType: "brokerage",
        label: "Long Term",
        institution: "Vanguard",
      }),
    ).toBe("Long Term Brokerage (Vanguard)");
  });

  it("omits the owner when not provided (joint accounts)", () => {
    expect(
      buildAccountLabel({
        accountType: "ira",
        institution: "Vanguard",
      }),
    ).toBe("IRA (Vanguard)");
  });
});

describe("accountDisplayName", () => {
  it("prefers a user-set displayName over everything else", () => {
    expect(
      accountDisplayName({
        displayName: "My Favorite Account",
        accountLabel: "Alice 401k (Fidelity)",
        accountType: "401k",
        institution: "Fidelity",
      }),
    ).toBe("My Favorite Account");
  });

  it("falls back to accountLabel when no displayName is set", () => {
    expect(
      accountDisplayName({
        accountLabel: "Alice 401k (Fidelity)",
      }),
    ).toBe("Alice 401k (Fidelity)");
  });

  it("rebuilds the label with an owner prefix when one is provided and the stored label does not include it", () => {
    // Two spouses each have a 401k at Fidelity; the stored label is generic.
    // Calling with an owner name should disambiguate.
    const result = accountDisplayName(
      {
        accountLabel: "401k (Fidelity)",
        accountType: "401k",
        institution: "Fidelity",
      },
      "Bob",
    );
    expect(result).toBe("Bob 401k (Fidelity)");
  });

  it("builds the label from its parts when the owner is known, whatever was stored", () => {
    const account = {
      accountLabel: "Alice 401k (Fidelity)",
      accountType: "401k",
      institution: "Fidelity",
    };
    expect(accountDisplayName(account, "Alice")).toBe("Alice 401k (Fidelity)");
    // A rename shows at once; a stored label that starts with the new name
    // ("Al" of "Alice") reads the new name too.
    expect(accountDisplayName(account, "Alicia")).toBe(
      "Alicia 401k (Fidelity)",
    );
    expect(accountDisplayName(account, "Al")).toBe("Al 401k (Fidelity)");
    expect(
      accountDisplayName({ ...account, ownershipType: "joint" }, "Alice"),
    ).toBe("Joint 401k (Fidelity)");
  });

  it("reads the stored label when the caller names no owner", () => {
    expect(
      accountDisplayName({
        accountLabel: "Alice 401k (Fidelity)",
        accountType: "401k",
        institution: "Fidelity",
      }),
    ).toBe("Alice 401k (Fidelity)");
  });

  it("constructs on the fly from type + institution when no label is stored", () => {
    expect(
      accountDisplayName(
        {
          accountType: "ira",
          institution: "Vanguard",
        },
        "Alice",
      ),
    ).toBe("Alice IRA (Vanguard)");
  });

  it("uses the config display label as a last resort when only accountType is present", () => {
    expect(
      accountDisplayName(
        {
          accountType: "hsa",
        },
        "Alice",
      ),
    ).toBe("Alice HSA");
  });

  it("returns 'Unknown' for a completely empty account object", () => {
    expect(accountDisplayName({})).toBe("Unknown");
  });

  it("routes the last-resort fallback through getDisplayConfig rather than the raw key", () => {
    // The config's displayLabel for "401k" happens to match the raw key,
    // but for types like "hsa" → "HSA" the lookup matters. Verify the
    // lookup path is taken for a type where casing differs.
    expect(accountDisplayName({ accountType: "hsa" })).toBe("HSA");
  });
});

describe("withStaleLink", () => {
  const asAdmin = canTakeStep({ name: "Alex", role: "admin", permissions: [] });
  const budgetHolder = canTakeStep({
    name: "Sam",
    role: "viewer",
    permissions: ["budget"],
  });

  it("says a sync wrote the active profile when its link names a deleted one", () => {
    expect(withStaleLink("Pulled 2 items from YNAB", true, asAdmin)).toBe(
      `Pulled 2 items from YNAB — ${staleSyncLinkNote(asAdmin)}`,
    );
    expect(withStaleLink("Pulled 2 items from YNAB", false, asAdmin)).toBe(
      "Pulled 2 items from YNAB",
    );
  });

  it("tells a budget holder who can't choose the sync profile that an admin can", () => {
    expect(withStaleLink("Pulled 2 items from YNAB", true, budgetHolder)).toBe(
      "Pulled 2 items from YNAB — The budget profile linked for sync no longer exists, so sync uses the active profile. An admin can choose a profile in Settings → Integrations.",
    );
  });
});

describe("withUnreadableItems", () => {
  it("names the items a push left out for a saved amount that isn't a number", () => {
    expect(
      withUnreadableItems("Pushed 1 item to YNAB", {
        unreadable: ["Rent", "Gas"],
      }),
    ).toBe(
      "Pushed 1 item to YNAB — not pushed, saved amount isn't a number: Rent, Gas",
    );
    expect(withUnreadableItems("Pushed 1 item to YNAB", {})).toBe(
      "Pushed 1 item to YNAB",
    );
  });

  it("names the items a push left out for having no saved amount in the column on their own", () => {
    expect(
      withUnreadableItems("Pushed 1 item to YNAB", {
        missing: ["Rent", "Gas"],
      }),
    ).toBe(
      "Pushed 1 item to YNAB — not pushed, no saved amount for this column: Rent, Gas",
    );
    expect(
      withUnreadableItems("Pushed 1 item to YNAB", {
        unreadable: ["Snacks"],
        missing: ["Rent"],
      }),
    ).toBe(
      "Pushed 1 item to YNAB — not pushed, saved amount isn't a number: Snacks — not pushed, no saved amount for this column: Rent",
    );
  });

  it("names the linked items a push left out for a Contribution Profile amount it can't read", () => {
    expect(
      withUnreadableItems("Pushed 1 item to YNAB", {
        unreadable_in_profile: ["401k"],
      }),
    ).toBe(
      "Pushed 1 item to YNAB — not pushed, the Contribution Profile in use saves an amount this version can't read: 401k",
    );
  });

  it("names the linked items a push left out for an account with no pay this year", () => {
    expect(
      withUnreadableItems("Pushed 1 item to YNAB", {
        no_pay_period: ["HSA"],
      }),
    ).toBe(
      "Pushed 1 item to YNAB — not pushed, its contribution account has no pay to count this year (no current job or Salary Profile entry, jobs on different pay schedules, or a joint account with no job): HSA",
    );
  });
});

describe("withUnwritableItems", () => {
  it("names the items a pull left out for saved amounts with no linked column", () => {
    expect(withUnwritableItems("Pulled 1 item from Actual", ["Rent"])).toBe(
      "Pulled 1 item from Actual — not pulled, saved amounts have no linked column: Rent",
    );
    expect(withUnwritableItems("Pulled 1 item from Actual", [])).toBe(
      "Pulled 1 item from Actual",
    );
  });
});

describe("formatSyncResultToast", () => {
  it("reports zero changes as already up to date", () => {
    expect(formatSyncResultToast(0, "push", "YNAB")).toBe(
      "No changes to push — already up to date",
    );
    expect(formatSyncResultToast(0, "pull", "YNAB")).toBe(
      "No changes to pull — already up to date",
    );
  });

  it("pluralizes singular vs. plural counts", () => {
    expect(formatSyncResultToast(1, "push", "YNAB")).toBe(
      "Pushed 1 item to YNAB",
    );
    expect(formatSyncResultToast(2, "push", "YNAB")).toBe(
      "Pushed 2 items to YNAB",
    );
  });

  it("uses the correct preposition per direction", () => {
    expect(formatSyncResultToast(3, "push", "YNAB")).toBe(
      "Pushed 3 items to YNAB",
    );
    expect(formatSyncResultToast(3, "pull", "YNAB")).toBe(
      "Pulled 3 items from YNAB",
    );
  });

  // A genuine request failure previously produced the IDENTICAL message as
  // "nothing needed pushing" (both were count===0, skippedUnsupported===0)
  // — actively misleading, since one is a real error and the other is a
  // quiet success (found live, 2026-08-31).
  describe("failed (genuine request failure, distinct from skippedUnsupported)", () => {
    it("reports a failure distinctly from 'already up to date' when nothing pushed", () => {
      const msg = formatSyncResultToast(
        0,
        "push",
        "YNAB",
        0,
        2,
        "401 Unauthorized",
      );
      expect(msg).not.toBe("No changes to push — already up to date");
      expect(msg).toContain("failed");
      expect(msg).toContain("2");
      expect(msg).toContain("401 Unauthorized");
    });

    it("omits the parenthetical detail when no failureMessage is given", () => {
      const msg = formatSyncResultToast(0, "push", "YNAB", 0, 1);
      expect(msg).toContain("1 item");
      expect(msg).toContain("failed");
    });

    it("notes partial failures alongside a nonzero pushed count", () => {
      const msg = formatSyncResultToast(3, "push", "YNAB", 0, 1);
      expect(msg).toContain("Pushed 3 items to YNAB");
      expect(msg).toContain("1 failed");
    });

    it("distinguishes failed from skippedUnsupported when both are present", () => {
      const msg = formatSyncResultToast(0, "push", "YNAB", 2, 1, "timeout");
      // failed takes precedence for the count===0 case's headline message
      expect(msg).toContain("failed");
    });
  });

  // Actual's goal push only writes a #template note, not a live budgeted
  // amount — a plain "Pushed N items" success message reads as "already
  // live in Actual," which it isn't until the household manually runs
  // Actual's own "Apply Budget Template" action (found live, 2026-08-31).
  describe("requiresManualApply (Actual's note-based goal push)", () => {
    it("appends the manual-apply instruction when set and items were pushed", () => {
      const msg = formatSyncResultToast(
        3,
        "push",
        "Actual Budget",
        0,
        0,
        undefined,
        true,
      );
      expect(msg).toContain("Pushed 3 items to Actual Budget");
      expect(msg).toContain("Apply Budget Template");
      expect(msg).toContain("goal template");
    });

    it("does not append the instruction when unset (YNAB, or a pull)", () => {
      const msg = formatSyncResultToast(
        3,
        "push",
        "YNAB",
        0,
        0,
        undefined,
        false,
      );
      expect(msg).not.toContain("Apply Budget Template");
    });

    it("does not append the instruction when nothing was pushed", () => {
      const msg = formatSyncResultToast(
        0,
        "push",
        "Actual Budget",
        0,
        0,
        undefined,
        true,
      );
      expect(msg).not.toContain("Apply Budget Template");
      expect(msg).toBe("No changes to push — already up to date");
    });
  });
});

describe("privacy mode", () => {
  // The flag is module-level; never let one test's setting leak to the next.
  afterEach(() => setPrivacyMode(false));

  it("is off by default and toggles", () => {
    expect(isPrivacyMode()).toBe(false);
    setPrivacyMode(true);
    expect(isPrivacyMode()).toBe(true);
  });

  it("leaves formatters unchanged while off", () => {
    expect(formatCurrency(1234.56)).toBe("$1,234.56");
    expect(compactCurrency(45000)).toBe("$45k");
  });

  it("masks formatCurrency for positive, negative, zero and fractional values", () => {
    setPrivacyMode(true);
    for (const v of [1234.56, -5000, 0, 0.5, 1e9]) {
      const out = formatCurrency(v);
      expect(out).toMatch(MASKED_AMOUNT_PATTERN);
      expect(out).not.toMatch(/[\d,.-]/); // no digit, separator or sign
    }
  });

  it("masks compactCurrency with a shorter mask", () => {
    setPrivacyMode(true);
    const out = compactCurrency(1_500_000);
    expect(out).toMatch(MASKED_AMOUNT_PATTERN);
    expect(out.length).toBeLessThanOrEqual(4); // "$" + 2-3 glyphs
  });

  it("does not mask percentages, plain numbers or dates", () => {
    setPrivacyMode(true);
    expect(formatPercent(0.2189, 2)).toBe("21.89%");
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatDate("2025-01-05", "medium")).toBe("Jan 5, 2025");
  });

  it("gives the same squiggle for the same seed within a page load", () => {
    expect(maskedAmount("1234.00")).toBe(maskedAmount("1234.00"));
    expect(maskedAmount(7, true)).toBe(maskedAmount(7, true));
  });

  it("varies length and glyphs across seeds", () => {
    const lengths = new Set<number>();
    const distinct = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const m = maskedAmount(i * 37.5);
      expect(m).toMatch(MASKED_AMOUNT_PATTERN);
      expect(m.length).toBeGreaterThanOrEqual(4); // "$" + 3
      expect(m.length).toBeLessThanOrEqual(9); // "$" + 8
      lengths.add(m.length);
      distinct.add(m);
    }
    expect(lengths.size).toBeGreaterThanOrEqual(5);
    expect(distinct.size).toBeGreaterThan(100);
  });

  describe("maskAmountsInText", () => {
    it("returns the text unchanged while off", () => {
      const t = "Cap hit — $1,234.56 unmet";
      expect(maskAmountsInText(t)).toBe(t);
    });

    it("masks every amount form", () => {
      setPrivacyMode(true);
      const out = maskAmountsInText(
        "Pay $1,234.56, then -$500, $1.5M, $45k and $ 12 now",
      );
      expect(out).not.toMatch(/\d/);
      expect(out).toContain("Pay ");
      expect(out).toContain(" now");
      expect((out.match(/\$/g) ?? []).length).toBe(5);
    });

    it("leaves non-money tokens alone", () => {
      setPrivacyMode(true);
      const t = "Max out your 401k at age 65 for a 21% rate in 2031";
      expect(maskAmountsInText(t)).toBe(t);
    });

    it("does not let a k/M/B suffix swallow the next word", () => {
      setPrivacyMode(true);
      const out = maskAmountsInText("$500 Brokerage and $300 Bonus");
      expect(out).toContain(" Brokerage and ");
      expect(out).toContain(" Bonus");
    });

    it("is idempotent", () => {
      setPrivacyMode(true);
      const once = maskAmountsInText("Total $9,999");
      expect(maskAmountsInText(once)).toBe(once);
    });

    it("gives equal amounts in one sentence the same mask", () => {
      setPrivacyMode(true);
      const [a, b] = maskAmountsInText("$100 vs $100").split(" vs ");
      expect(a!.replace(/^.*?(\$)/, "$1")).toBe(b);
    });
  });
});

describe("formatList", () => {
  it("joins one, two and many items as a sentence", () => {
    expect(formatList([])).toBe("");
    expect(formatList(["A"])).toBe("A");
    expect(formatList(["A", "B"])).toBe("A and B");
    expect(formatList(["A", "B", "C"])).toBe("A, B and C");
  });
});
