"use client";

import { isGoalMet } from "@/lib/pure/savings/savings-goal-met";
import React, { useId, useState } from "react";
import { Modal } from "@/components/ui/modal";
import {
  formatCurrency,
  formatPercent,
  MONTH_NAMES_SHORT,
} from "@/lib/utils/format";
import { GoalProjection } from "./types";
import { monthKey } from "@/lib/pure/savings/savings-projection";
import { FUND_COLORS } from "@/lib/utils/colors";
import type { SavingsPool } from "@/lib/pure/savings/savings-capacity";
import {
  goalFundingAfterEdit,
  poolEditFields,
  poolShare,
  type GoalUpdateMulti,
} from "./savings-pool-edit";

interface ContributionGridProps {
  goalProjections: GoalProjection[];
  monthDates: Date[];
  totalMonthlyAllocation: number;
  pool: SavingsPool;
  monthlyPools: number[];
  onGoalUpdate: (goalId: number, field: string, value: string) => void;
  onGoalUpdateMulti?: GoalUpdateMulti;
  onEditMonth: (monthDate: Date) => void;
  canEdit?: boolean;
  /** "YYYY-MM" keys for months that have rule-sourced extra-paycheck overrides. */
  ruleMonthKeys?: Set<string>;
  hiddenGoalIds?: Set<number>;
}

function monthLabel(d: Date): string {
  return `${MONTH_NAMES_SHORT[d.getMonth()]} 1 '${String(d.getFullYear()).slice(2)}`;
}

/* ── Default contribution cell: $ and % that drive each other ── */

function DefaultContributionCell({
  gp,
  pool,
  onGoalUpdate,
  onGoalUpdateMulti,
  canEdit,
}: {
  gp: GoalProjection;
  pool: SavingsPool;
  onGoalUpdate: (goalId: number, field: string, value: string) => void;
  onGoalUpdateMulti?: GoalUpdateMulti;
  canEdit?: boolean;
}) {
  const [editing, setEditing] = useState<"dollar" | "percent" | null>(null);
  const nameId = useId();
  const [dollarValue, setDollarValue] = useState("");
  const [percentValue, setPercentValue] = useState("");
  // The field typed last decides the save (typing $ keeps the goal's kind).
  const [typed, setTyped] = useState<"dollar" | "percent" | null>(null);
  const share = poolShare(pool, gp.goalId);
  const edited = (field: "dollar" | "percent", val: string) => {
    const num = parseFloat(val);
    if (isNaN(num)) return null;
    const edit = field === "dollar" ? { dollars: num } : { percent: num };
    return { edit, funding: goalFundingAfterEdit(pool, gp.goalId, edit) };
  };

  // Already-funded funds show a special indicator instead of editable $0
  const isFunded = isGoalMet(gp);

  const startEdit = (field: "dollar" | "percent") => {
    setEditing(field);
    setTyped(null);
    setDollarValue(String(Math.round(gp.monthlyAllocation)));
    setPercentValue(share === null ? "" : share.toFixed(1));
  };

  const handleChange = (field: "dollar" | "percent", val: string) => {
    (field === "dollar" ? setDollarValue : setPercentValue)(val);
    setTyped(field);
    const funding = edited(field, val)?.funding;
    if (!funding) return;
    if (field === "percent")
      setDollarValue(String(Math.round(funding.monthlyContribution)));
    else setPercentValue(funding.allocationPercent?.toFixed(1) ?? "");
  };

  const commit = () => {
    const value = typed === "percent" ? percentValue : dollarValue;
    const change = typed === null ? null : edited(typed, value);
    const fields = change && poolEditFields(pool, gp.goalId, change.edit);
    if (fields && onGoalUpdateMulti) onGoalUpdateMulti(gp.goalId, fields);
    else if (change && typed === "dollar")
      onGoalUpdate(gp.goalId, "monthlyContribution", value);
    setEditing(null);
  };

  const inputCls =
    "flex-1 text-left border border-default bg-surface-elevated text-primary rounded-lg px-3 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

  if (editing) {
    return (
      <>
        <div className="text-center text-xs font-semibold text-green-600/30 tabular-nums select-none">
          {formatCurrency(gp.monthlyAllocation)}
        </div>
        <Modal
          onClose={() => setEditing(null)}
          labelledBy={nameId}
          className="bg-surface-primary border-default w-64 space-y-4 rounded-xl border p-5 shadow-2xl"
        >
          <div>
            <p id={nameId} className="text-primary text-sm font-semibold">
              {gp.name}
            </p>
            <p className="text-caption text-faint mt-0.5">
              Default monthly contribution
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <span className="text-muted w-4 shrink-0 text-xs">$</span>
              <input
                aria-label={`${gp.name} default monthly dollars`}
                type="number"
                autoFocus={editing === "dollar"}
                value={dollarValue}
                onChange={(e) => handleChange("dollar", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") setEditing(null);
                }}
                className={inputCls}
              />
            </div>
            <div className="flex items-center gap-3">
              <span className="w-4 shrink-0" />
              <div className="flex flex-1 items-center gap-2">
                <div className="border-subtle/40 flex-1 border-t" />
                <span className="text-caption text-faint/60">or</span>
                <div className="border-subtle/40 flex-1 border-t" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-muted w-4 shrink-0 text-xs">%</span>
              <input
                aria-label={`${gp.name} default percent of the pool`}
                type="number"
                autoFocus={editing === "percent"}
                value={percentValue}
                onChange={(e) => handleChange("percent", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") setEditing(null);
                }}
                step="0.1"
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setEditing(null)}
              className="border-default text-muted hover:text-primary flex-1 rounded-lg border px-3 py-1.5 text-sm transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={commit}
              className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
            >
              Save
            </button>
          </div>
        </Modal>
      </>
    );
  }

  // $0 and not funded → dash placeholder
  if (gp.monthlyAllocation === 0 && !isFunded) {
    return (
      <button
        onClick={canEdit !== false ? () => startEdit("dollar") : undefined}
        className={`text-faint rounded text-xs tabular-nums transition-colors ${
          canEdit !== false
            ? "hover:bg-surface-elevated/60 cursor-pointer px-1"
            : ""
        }`}
        title="Click to set default monthly contribution"
      >
        —
      </button>
    );
  }

  // $0 but funded → funded badge only
  if (gp.monthlyAllocation === 0 && isFunded) {
    return (
      <button
        onClick={canEdit !== false ? () => startEdit("dollar") : undefined}
        className={`text-caption rounded text-green-600/70 transition-colors ${
          canEdit !== false
            ? "hover:bg-surface-elevated/60 cursor-pointer px-1"
            : ""
        }`}
        title="Funded — click to set a contribution anyway"
      >
        ✓ funded
      </button>
    );
  }

  return (
    <div className="flex items-center justify-center gap-1 whitespace-nowrap">
      <button
        onClick={canEdit !== false ? () => startEdit("dollar") : undefined}
        className={`rounded text-xs font-semibold text-green-600 tabular-nums transition-colors ${
          canEdit !== false
            ? "hover:bg-surface-elevated/60 cursor-pointer px-1"
            : ""
        }`}
        title="Click to change default monthly contribution"
      >
        {formatCurrency(gp.monthlyAllocation)}
      </button>
      {share !== null && (
        <button
          onClick={canEdit !== false ? () => startEdit("percent") : undefined}
          className={`text-caption text-muted rounded tabular-nums transition-colors ${
            canEdit !== false
              ? "hover:bg-surface-elevated/60 cursor-pointer px-1"
              : ""
          }`}
          title="Its percent of the pool after dollar goals — click to change"
        >
          · {formatPercent(share / 100)}
        </button>
      )}
      {isFunded && <span className="text-micro text-green-600/70">✓</span>}
    </div>
  );
}

/* ── Main grid — months as rows (left), funds as columns (top) ── */

export function ContributionGrid({
  goalProjections,
  monthDates,
  totalMonthlyAllocation,
  pool,
  monthlyPools,
  onGoalUpdate,
  onGoalUpdateMulti,
  onEditMonth,
  canEdit,
  ruleMonthKeys,
  hiddenGoalIds,
}: ContributionGridProps) {
  // Base pool for the default row (no annual growth applied)
  const basePool = pool.surplus ?? totalMonthlyAllocation;

  const visibleProjections = hiddenGoalIds
    ? goalProjections.filter((gp) => !hiddenGoalIds.has(gp.goalId))
    : goalProjections;
  const hiddenProjections = hiddenGoalIds
    ? goalProjections.filter((gp) => hiddenGoalIds.has(gp.goalId))
    : [];

  return (
    <div className="space-y-2">
      <div className="max-h-[480px] overflow-auto rounded-lg border">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            {/* Row 1: column headers — Month | fund names | hidden agg | Allocated */}
            <tr className="bg-surface-sunken border-b">
              <th className="bg-surface-sunken text-muted sticky top-0 left-0 z-20 border-r px-3 py-2 text-left text-xs font-medium whitespace-nowrap">
                Month
              </th>
              {visibleProjections.map((gp) => {
                const i = goalProjections.indexOf(gp);
                return (
                  <th
                    key={gp.goalId}
                    className="bg-surface-sunken sticky top-0 z-10 min-w-[110px] px-2 py-2 text-center text-xs font-medium whitespace-nowrap"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <span
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: FUND_COLORS[i % FUND_COLORS.length],
                        }}
                      />
                      <span className="text-muted">{gp.name}</span>
                    </span>
                  </th>
                );
              })}
              {hiddenProjections.length > 0 && (
                <th className="bg-surface-sunken text-caption text-faint/60 sticky top-0 z-10 min-w-[90px] px-2 py-2 text-center font-medium whitespace-nowrap">
                  {hiddenProjections.length} hidden
                </th>
              )}
              <th className="bg-surface-sunken text-caption text-muted sticky top-0 z-10 min-w-[80px] px-2 py-2 text-center font-medium whitespace-nowrap">
                Allocated
              </th>
            </tr>

            {/* Row 2: Default /mo — editable default contribution per fund */}
            <tr className="bg-surface-elevated border-b">
              <td className="bg-surface-elevated sticky left-0 z-10 border-r px-3 py-2 text-xs font-semibold whitespace-nowrap text-green-500">
                Default /mo
              </td>
              {visibleProjections.map((gp) => (
                <td
                  key={gp.goalId}
                  className="bg-surface-elevated px-2 py-1.5 text-center"
                >
                  <DefaultContributionCell
                    gp={gp}
                    pool={pool}
                    onGoalUpdate={onGoalUpdate}
                    onGoalUpdateMulti={onGoalUpdateMulti}
                    canEdit={canEdit}
                  />
                </td>
              ))}
              {hiddenProjections.length > 0 && (
                <td className="text-caption text-faint/50 bg-surface-sunken/40 px-2 py-1.5 text-center tabular-nums">
                  {formatCurrency(
                    hiddenProjections.reduce(
                      (s, gp) => s + gp.monthlyAllocation,
                      0,
                    ),
                  )}
                </td>
              )}
              <td className="bg-surface-elevated text-caption text-muted px-2 py-1.5 text-center tabular-nums">
                {formatCurrency(basePool)}
              </td>
            </tr>
          </thead>
          <tbody>
            {monthDates.map((date, rowIndex) => {
              const mk = monthKey(date);
              const monthPool = monthlyPools[rowIndex]!;
              const monthTotal = visibleProjections.reduce(
                (s, gp) => s + (gp.monthlyAllocations[rowIndex] ?? 0),
                0,
              );
              const hiddenTotal = hiddenProjections.reduce(
                (s, gp) => s + (gp.monthlyAllocations[rowIndex] ?? 0),
                0,
              );
              const isOverAllocated = Math.abs(monthTotal - monthPool) >= 1;
              const isYearStart = date.getMonth() === 0;

              return (
                <tr
                  key={mk}
                  className={`hover:bg-surface-elevated/40 border-b transition-colors last:border-0 ${
                    isYearStart ? "border-strong border-t-2" : ""
                  }`}
                >
                  {/* Month label — click to open month override modal */}
                  <td className="bg-surface-primary sticky left-0 z-10 border-r px-3 py-1.5 whitespace-nowrap">
                    <button
                      onClick={
                        canEdit !== false ? () => onEditMonth(date) : undefined
                      }
                      className={`text-muted rounded text-xs tabular-nums transition-colors ${
                        canEdit !== false
                          ? "hover:bg-surface-elevated/60 -mx-1 cursor-pointer px-1"
                          : ""
                      }`}
                      title={
                        canEdit !== false
                          ? "Click to edit all fund allocations for this month"
                          : undefined
                      }
                    >
                      {monthLabel(date)}
                    </button>
                    {ruleMonthKeys?.has(mk) && (
                      <div className="text-micro mt-0.5 leading-tight font-medium text-purple-600">
                        ✦ extra check
                      </div>
                    )}
                  </td>

                  {/* Per-fund allocation cells */}
                  {visibleProjections.map((gp) => {
                    const allocation = gp.monthlyAllocations[rowIndex] ?? 0;
                    const isOverride = gp.hasOverride[rowIndex];
                    const balance = gp.balances[rowIndex] ?? 0;
                    const isNegative = balance < 0;

                    return (
                      <td
                        key={gp.goalId}
                        className={`px-2 py-1.5 text-center ${
                          isNegative ? "bg-red-50/30 dark:bg-red-950/10" : ""
                        }`}
                      >
                        <button
                          onClick={
                            canEdit !== false
                              ? () => onEditMonth(date)
                              : undefined
                          }
                          className={`text-label rounded tabular-nums transition-colors ${
                            canEdit !== false
                              ? "hover:bg-surface-elevated/60 cursor-pointer px-0.5"
                              : ""
                          } ${
                            isOverride
                              ? "font-semibold text-blue-600"
                              : "text-faint"
                          }`}
                          title={`Balance: ${formatCurrency(balance)}${canEdit !== false ? " — Click to edit month" : ""}`}
                        >
                          {formatCurrency(allocation)}
                        </button>
                      </td>
                    );
                  })}

                  {/* Hidden funds aggregate cell */}
                  {hiddenProjections.length > 0 && (
                    <td className="bg-surface-sunken/40 px-2 py-1.5 text-center">
                      <span className="text-label text-faint/50 tabular-nums">
                        {formatCurrency(hiddenTotal)}
                      </span>
                    </td>
                  )}

                  {/* Allocated column — total allocated this month, clickable to edit */}
                  <td className="px-2 py-1.5 text-center">
                    <button
                      onClick={
                        canEdit !== false ? () => onEditMonth(date) : undefined
                      }
                      className={`text-caption rounded tabular-nums transition-colors ${
                        canEdit !== false
                          ? "hover:bg-surface-elevated/60 cursor-pointer px-0.5"
                          : ""
                      } ${isOverAllocated ? "font-semibold text-red-600" : "text-faint"}`}
                      title={
                        isOverAllocated
                          ? `Allocations don't match pool (${formatCurrency(monthTotal)} vs ${formatCurrency(monthPool)}) — Click to edit month`
                          : canEdit !== false
                            ? "Click to edit month"
                            : undefined
                      }
                    >
                      {formatCurrency(monthTotal)}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
