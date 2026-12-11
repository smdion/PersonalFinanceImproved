import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OtherDebtsSummary } from "@/components/debts/other-debts-summary";
import { formatCurrency } from "@/lib/utils/format";

describe("OtherDebtsSummary", () => {
  it("shows nothing when there is no typed figure and no mapped card", () => {
    const { container } = render(
      <OtherDebtsSummary
        summary={{ manual: 0, creditCardMapped: 0, creditCardMissing: 0 }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the typed figure and the mapped cards' total", () => {
    render(
      <OtherDebtsSummary
        summary={{ manual: 1500, creditCardMapped: 640, creditCardMissing: 0 }}
      />,
    );
    expect(screen.getByText(formatCurrency(1500))).toBeTruthy();
    expect(screen.getByText(formatCurrency(640))).toBeTruthy();
    expect(document.body).not.toHaveTextContent("missing");
  });

  it("names mapped cards the budget app no longer lists, even when none is left", () => {
    render(
      <OtherDebtsSummary
        summary={{ manual: 0, creditCardMapped: 0, creditCardMissing: 2 }}
      />,
    );
    expect(document.body).toHaveTextContent(
      "Credit cards (from your budget)2 mapped cards missing$0.00",
    );
  });
});
