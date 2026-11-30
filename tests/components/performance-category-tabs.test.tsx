/** The Performance page's rollup tabs: the all-accounts view is named "All accounts". */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TabGroup } from "@/components/performance/category-tabs";
import {
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
} from "@/lib/config/display-labels";

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

describe("TabGroup", () => {
  it("names the all-accounts rollup 'All accounts' and still selects it by its category", () => {
    const onCategoryChange = vi.fn();
    render(
      <TabGroup
        label="Rollup"
        helpText="Aggregated views across account types"
        categories={[PERF_CATEGORY_PORTFOLIO, PERF_CATEGORY_RETIREMENT]}
        activeCategory={PERF_CATEGORY_RETIREMENT}
        onCategoryChange={onCategoryChange}
      />,
    );
    expect(screen.queryByText("Portfolio")).toBeNull();
    fireEvent.click(screen.getByText("All accounts"));
    expect(onCategoryChange).toHaveBeenCalledWith(PERF_CATEGORY_PORTFOLIO);
    expect(screen.getByText("Retirement")).toBeTruthy();
  });
});
