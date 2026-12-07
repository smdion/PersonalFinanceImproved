/**
 * Settings rates sent as numbers (IRS limit growth, withholding and LTCG
 * bracket rates) save a typed percent from its digits, and a stored rate
 * prefills as the percent it reads at six places.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  holdMutation,
  mutationCalls,
  resetTrpcMock,
  setQuery,
} from "./trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));
vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin", name: "Test", permissions: [] }),
  isAdmin: (u: { role: string }) => u.role === "admin",
}));
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

import { IrsLimitGrowthSetting } from "@/components/settings/irs-limit-growth";
import { TaxBracketsSettings } from "@/components/settings/tax-brackets";
import { LtcgBracketsSettings } from "@/components/settings/ltcg-brackets";

const YEAR = 2026;

beforeEach(() => {
  resetTrpcMock();
  // No write settles: the tests read what was sent.
  holdMutation("settings.appSettings.upsert");
  holdMutation("settings.taxBrackets.update");
  holdMutation("settings.ltcgBrackets.update");
});

/** Opens an InlineEdit by its shown text, types, and commits on blur. */
function editShown(shown: string, typed: string) {
  fireEvent.click(screen.getByText(shown));
  const input = screen.getByDisplayValue(/./);
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.blur(input);
}

describe("rates the settings send as numbers", () => {
  it("IRS limit growth: 1.1% saves 0.011, not 0.011000000000000001", () => {
    setQuery("settings.appSettings.list", []);
    render(<IrsLimitGrowthSetting />);
    editShown(screen.getByText(/%$/).textContent ?? "", "1.1");
    expect(mutationCalls("settings.appSettings.upsert").at(-1)).toEqual(
      expect.objectContaining({ value: 0.011 }),
    );
  });

  it("a withholding bracket rate: 1.1% saves 0.011", () => {
    setQuery("settings.taxBrackets.list", [
      {
        id: 4,
        taxYear: YEAR,
        filingStatus: "Single",
        w4Checkbox: false,
        brackets: [{ threshold: 0, baseWithholding: 0, rate: 0.1 }],
        shipped: false,
      },
    ]);
    render(<TaxBracketsSettings year={YEAR} />);
    editShown("10.0%", "1.1");
    expect(mutationCalls("settings.taxBrackets.update").at(-1)).toEqual(
      expect.objectContaining({
        brackets: [{ threshold: 0, baseWithholding: 0, rate: 0.011 }],
      }),
    );
  });

  it("an LTCG rate: 1.1% saves 0.011, and 23.8% prefills as 23.8", () => {
    setQuery("settings.ltcgBrackets.list", [
      {
        id: 6,
        taxYear: YEAR,
        filingStatus: "Single",
        brackets: [{ threshold: null, rate: 0.238 }],
        shipped: false,
      },
    ]);
    render(<LtcgBracketsSettings year={YEAR} />);
    fireEvent.click(screen.getByText("23.8%"));
    const input = screen.getByDisplayValue(/^23\.[78]/);
    expect(input).toHaveValue(23.8);
    fireEvent.change(input, { target: { value: "1.1" } });
    fireEvent.blur(input);
    expect(mutationCalls("settings.ltcgBrackets.update").at(-1)).toEqual(
      expect.objectContaining({
        brackets: [{ threshold: null, rate: 0.011 }],
      }),
    );
  });
});
