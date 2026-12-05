/**
 * The Roth bracket overlay switch on the Taxes in Retirement panel: it shows the saved value and
 * saves the other one through the settings mutation, for the person and profile it shows.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TaxesSection } from "@/components/retirement/sections/taxes";
import { makeSettings } from "./fixtures/retirement-settings";

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: () => <span data-testid="help-tip" />,
}));

function renderPanel(overlay: boolean, isEditable = true) {
  const mutate = vi.fn();
  render(
    <TaxesSection
      settings={makeSettings({ rothBracketOverlay: overlay })}
      selectedScenario={null}
      upsertSettings={{ mutate }}
      isEditable={isEditable}
    />,
  );
  return mutate;
}

describe("Roth bracket overlay switch", () => {
  it("shows an off overlay and saves it on", () => {
    const mutate = renderPanel(false);
    const toggle = screen.getByRole("switch", { name: "Roth Bracket Overlay" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toMatchObject({
      personId: 1,
      profileId: 1,
      rothBracketOverlay: true,
    });
  });

  it("shows an on overlay and saves it off", () => {
    const mutate = renderPanel(true);
    const toggle = screen.getByRole("switch", { name: "Roth Bracket Overlay" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(mutate.mock.calls[0]![0]).toMatchObject({
      rothBracketOverlay: false,
    });
  });

  it("is disabled for a viewer who can't edit", () => {
    const mutate = renderPanel(true, false);
    const toggle = screen.getByRole("switch", { name: "Roth Bracket Overlay" });
    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    expect(mutate).not.toHaveBeenCalled();
  });
});
