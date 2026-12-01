"use client";

import React from "react";
import { HelpTip } from "@/components/ui/help-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { RetirementUnsplitNote } from "./retirement-unsplit-note";
import {
  PERF_CATEGORY_DEFAULT,
  PERF_CATEGORY_HSA,
  PERF_CATEGORY_BROKERAGE,
  PERF_CATEGORY_RETIREMENT,
  PERF_CATEGORY_PORTFOLIO,
  PERFORMANCE_TAB_LABEL,
} from "@/lib/config/display-labels";

const CATEGORY_HELP: Record<string, string> = {
  [PERF_CATEGORY_DEFAULT]: "401k, 403b, and IRA accounts",
  [PERF_CATEGORY_HSA]: "Health Savings Accounts",
  [PERF_CATEGORY_BROKERAGE]: "Taxable brokerage and ESPP accounts",
  [PERF_CATEGORY_RETIREMENT]:
    "All accounts with a retirement goal, each by its own category, whatever its type",
  [PERF_CATEGORY_PORTFOLIO]: "Grand total across all investment accounts",
};

type TabGroupProps = {
  label: string;
  helpText: string;
  categories: string[];
  activeCategory: string;
  onCategoryChange: (category: string) => void;
};

export function TabGroup({
  label,
  helpText,
  categories,
  activeCategory,
  onCategoryChange,
}: TabGroupProps) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted inline-flex items-center gap-1 text-xs font-medium tracking-wide uppercase">
        {label}
        <HelpTip text={helpText} />
      </span>
      <SegmentedControl
        look="tray-lg"
        ariaLabel={label}
        value={activeCategory}
        onChange={onCategoryChange}
        options={categories.map((cat) => ({
          value: cat,
          label: PERFORMANCE_TAB_LABEL[cat] ?? cat,
          title: CATEGORY_HELP[cat],
        }))}
      />
    </div>
  );
}

type BasisToggleGroupProps = {
  showBasis: boolean;
  onToggleBasis: () => void;
  showUnrealized: boolean;
  onToggleUnrealized: () => void;
  onlyBasis: boolean;
  onToggleOnlyBasis: () => void;
};

/** Independent toggles for the basis columns (columns, not accounts, so both can be on; off by
 *  default). "Only" hides every other column (Beginning through Return) without changing the
 *  Basis/Unrealized toggles. */
function BasisToggleGroup({
  showBasis,
  onToggleBasis,
  showUnrealized,
  onToggleUnrealized,
  onlyBasis,
  onToggleOnlyBasis,
}: BasisToggleGroupProps) {
  const toggleBtn = (pressed: boolean) =>
    `px-4 py-1.5 text-sm rounded-md transition-colors ${
      pressed
        ? "bg-surface-primary text-primary shadow-sm font-medium"
        : "text-muted hover:text-primary"
    }`;
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted inline-flex items-center gap-1 text-xs font-medium tracking-wide uppercase">
        Basis
        <HelpTip text="Show cost/Roth basis columns in the table below — hidden by default." />
      </span>
      <div className="bg-surface-elevated flex gap-1 rounded-lg p-1">
        <button
          onClick={onToggleBasis}
          aria-pressed={showBasis}
          title="Cost Basis / Contribution Basis / Conversion Basis"
          className={toggleBtn(showBasis)}
        >
          Basis
        </button>
        <button
          onClick={onToggleUnrealized}
          aria-pressed={showUnrealized}
          title="Unrealized gain (Brokerage only)"
          className={toggleBtn(showUnrealized)}
        >
          Unrealized
        </button>
        <button
          onClick={onToggleOnlyBasis}
          aria-pressed={onlyBasis}
          title="Hide every other column — show just Year and the basis columns"
          className={toggleBtn(onlyBasis)}
        >
          Only
        </button>
      </div>
    </div>
  );
}

type CategoryTabsProps = {
  accountTypeCategories: string[];
  parentCategories: string[];
  activeCategory: string;
  onCategoryChange: (category: string) => void;
  showBasis: boolean;
  onToggleBasis: () => void;
  showUnrealized: boolean;
  onToggleUnrealized: () => void;
  onlyBasis: boolean;
  onToggleOnlyBasis: () => void;
  /** Years the Retirement rollup can't split (named while its tab is open). */
  retirementUnsplitYears: readonly number[];
};

export function CategoryTabs({
  accountTypeCategories,
  parentCategories,
  activeCategory,
  onCategoryChange,
  showBasis,
  onToggleBasis,
  showUnrealized,
  onToggleUnrealized,
  onlyBasis,
  onToggleOnlyBasis,
  retirementUnsplitYears,
}: CategoryTabsProps) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4">
      <TabGroup
        label="By Account"
        helpText="Performance broken down by account type"
        categories={accountTypeCategories}
        activeCategory={activeCategory}
        onCategoryChange={onCategoryChange}
      />
      <TabGroup
        label="Rollup"
        helpText="Aggregated views across account types"
        categories={parentCategories}
        activeCategory={activeCategory}
        onCategoryChange={onCategoryChange}
      />
      <RetirementUnsplitNote
        activeCategory={activeCategory}
        years={retirementUnsplitYears}
      />
      <BasisToggleGroup
        showBasis={showBasis}
        onToggleBasis={onToggleBasis}
        showUnrealized={showUnrealized}
        onToggleUnrealized={onToggleUnrealized}
        onlyBasis={onlyBasis}
        onToggleOnlyBasis={onToggleOnlyBasis}
      />
    </div>
  );
}
