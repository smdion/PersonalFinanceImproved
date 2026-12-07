/**
 * The saved withdrawal splits save a typed percent from its digits: 33.3%
 * as 0.333, not 0.33299999999999996 (33.3 / 100 in floating point).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WithdrawalSplitsEditor } from "@/components/retirement/sections/withdrawal-splits";
import { getAllCategories } from "@/lib/config/account-types";
import { makeSettings } from "./fixtures/retirement-settings";

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

describe("WithdrawalSplitsEditor", () => {
  it("saves a typed split from its digits", () => {
    const mutate = vi.fn();
    render(
      <WithdrawalSplitsEditor
        settings={makeSettings({})}
        upsertSettings={{ mutate }}
        isEditable
      />,
    );
    fireEvent.change(screen.getAllByRole("spinbutton")[0]!, {
      target: { value: "33.3" },
    });
    fireEvent.click(screen.getByText("Save splits"));
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        withdrawalSplits: expect.objectContaining({
          [getAllCategories()[0]!]: 0.333,
        }),
      }),
    );
  });
});
