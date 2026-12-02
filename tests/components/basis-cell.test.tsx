/** Performance table → per-person Roth basis cell. Invented data only. */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  BasisCell,
  BasisTotalCell,
  parseBasisEditField,
} from "@/components/performance/basis-cell";
import type { AccountRow } from "@/components/performance/types";

const row = {
  basisByOwner: [
    {
      ownerPersonId: 1,
      ownerName: "Alice",
      contributionBasis: 100,
      conversionBasis: 10,
      latestConversionYear: 2024,
    },
    {
      ownerPersonId: 2,
      ownerName: "Bob",
      contributionBasis: 200,
      conversionBasis: 0,
      latestConversionYear: null,
    },
  ],
} as Pick<AccountRow, "basisByOwner"> as AccountRow;

const props = {
  editValue: "",
  onEditValueChange: vi.fn(),
  onSaveEdit: vi.fn(),
  onKeyDown: vi.fn(),
};

describe("BasisCell", () => {
  it("names each person and edits one person's figure", () => {
    const onStartEdit = vi.fn();
    render(
      <table>
        <tbody>
          <tr>
            <BasisCell
              row={row}
              field="conversionBasis"
              editable
              editingField={null}
              onStartEdit={onStartEdit}
              {...props}
            />
          </tr>
        </tbody>
      </table>,
    );
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button")[1]!);
    expect(onStartEdit).toHaveBeenCalledWith("conversionBasis:2", 0);
  });

  it("shows a saved figure below zero as stored, names it, and edits from it", () => {
    const onStartEdit = vi.fn();
    const below = {
      basisByOwner: [
        {
          ownerPersonId: 1,
          ownerName: "Alice",
          contributionBasis: 0,
          conversionBasis: 10,
          latestConversionYear: 2024,
          belowZero: { contributionBasis: -500 },
        },
      ],
    } as Pick<AccountRow, "basisByOwner"> as AccountRow;
    render(
      <table>
        <tbody>
          <tr>
            <BasisCell
              row={below}
              field="contributionBasis"
              editable
              editingField={null}
              onStartEdit={onStartEdit}
              {...props}
            />
          </tr>
        </tbody>
      </table>,
    );
    const cell = screen.getByRole("button");
    expect(cell.textContent).toBe("-$500.00");
    expect(cell.getAttribute("title")).toBe(
      "Saved contribution basis -$500.00 is below zero, so it counts as $0 and the projection marks this basis estimated. Enter the real figure and save.",
    );
    fireEvent.click(cell);
    expect(onStartEdit).toHaveBeenCalledWith("contributionBasis:1", -500);
  });

  it("a year's total counts a saved figure below zero as $0 and names it", () => {
    const account = (owners: AccountRow["basisByOwner"]) =>
      ({
        contributionBasis: (owners ?? []).reduce(
          (sum, o) => sum + o.contributionBasis,
          0,
        ),
        basisByOwner: owners,
      }) as Pick<
        AccountRow,
        "contributionBasis" | "basisByOwner"
      > as AccountRow;
    const owner = (contributionBasis: number, stored?: number) => ({
      ownerPersonId: 1,
      ownerName: "Alice",
      contributionBasis,
      conversionBasis: 0,
      latestConversionYear: null,
      ...(stored != null && { belowZero: { contributionBasis: stored } }),
    });
    const { rerender } = render(
      <table>
        <tbody>
          <tr>
            <BasisTotalCell
              accounts={[account([owner(0, -500)]), account([owner(1000)])]}
              field="contributionBasis"
            />
          </tr>
        </tbody>
      </table>,
    );
    const cell = screen.getByRole("cell");
    expect(cell.textContent).toBe("$1,000.00");
    expect(cell.getAttribute("title")).toBe(
      "Saved contribution basis -$500.00 is below zero, so it counts as $0 and the projection marks this basis estimated. Enter the real figure and save.",
    );
    rerender(
      <table>
        <tbody>
          <tr>
            <BasisTotalCell accounts={[]} field="contributionBasis" />
          </tr>
        </tbody>
      </table>,
    );
    expect(screen.getByRole("cell").textContent).toBe("—");
    expect(screen.getByRole("cell").getAttribute("title")).toBeNull();
  });

  it("parses the edit field back to the person", () => {
    expect(parseBasisEditField("contributionBasis:7")).toEqual({
      field: "contributionBasis",
      ownerPersonId: 7,
    });
    expect(parseBasisEditField("endingBalance")).toBeNull();
  });
});
