import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderWithdrawalRow } from "@/components/dashboard/retirement-card-rows";

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: ({ text }: { text?: string }) => <span title={text} />,
}));

type Settings = Parameters<typeof renderWithdrawalRow>[0];
const rowFor = (withdrawalStrategy: string) =>
  render(renderWithdrawalRow({ withdrawalStrategy } as Settings, 40000));

describe("the baseline withdrawal row's strategy", () => {
  it("names the strategy a stored key runs as", () => {
    rowFor("guyton_klinger");
    expect(
      screen.getByText(/Guardrails \(Guyton-Klinger\), varies/),
    ).toBeTruthy();
  });

  it("names Fixed Real, not a varying strategy, for a key no strategy has", () => {
    rowFor("retired_strategy");
    expect(screen.getByText(/\(Fixed Real\)/)).toBeTruthy();
    expect(screen.queryByText(/varies/)).toBeNull();
  });
});
