/**
 * The return rate table's saves and prefill: a typed percent saves as the
 * rate its decimal(8,6) column stores, worked on its digits (1.1 / 100 is
 * 0.011000000000000001 in floating point), and a row's edit prefills its
 * percent the same way.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { mutationCalls, resetTrpcMock, setQuery } from "./trpc-mock";

const edits = vi.hoisted(
  () => [] as { value: string; onSave: (v: string) => void }[],
);

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));
vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin", name: "Admin", permissions: [] }),
  isAdmin: (u: { role: string }) => u.role === "admin",
}));
vi.mock("@/components/ui/inline-edit", () => ({
  InlineEdit: (props: { value: string; onSave: (v: string) => void }) => {
    edits.push(props);
    return <span data-testid="rate">{props.value}</span>;
  },
}));

import { ReturnRatesSettings } from "@/components/settings/return-rates";

const UPSERT = "retirement.returnRates.upsert";

beforeEach(() => {
  resetTrpcMock();
  edits.length = 0;
  setQuery("retirement.returnRates.list", [
    { id: 1, age: 30, rateOfReturn: "0.069" },
    // A rate a float division saved before, on SQLite (text as sent).
    { id: 2, age: 60, rateOfReturn: "0.011000000000000001" },
  ]);
});

describe("ReturnRatesSettings", () => {
  it("prefills each row's percent at its column's six places", () => {
    render(<ReturnRatesSettings />);
    expect(screen.getAllByTestId("rate").map((e) => e.textContent)).toEqual([
      "6.9",
      "1.1",
    ]);
  });

  it("an edited rate saves from the typed digits", () => {
    render(<ReturnRatesSettings />);
    edits.at(-1)?.onSave("1.1");
    expect(mutationCalls(UPSERT)).toEqual([{ age: 60, rateOfReturn: "0.011" }]);
  });

  it("an added age saves its rate from the typed digits", () => {
    render(<ReturnRatesSettings />);
    fireEvent.click(screen.getByRole("button", { name: "+ Age" }));
    fireEvent.change(screen.getByLabelText("Age:"), {
      target: { value: "45" },
    });
    fireEvent.change(screen.getByLabelText("Rate (%):"), {
      target: { value: "1.1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(mutationCalls(UPSERT)).toEqual([{ age: 45, rateOfReturn: "0.011" }]);
  });
});
