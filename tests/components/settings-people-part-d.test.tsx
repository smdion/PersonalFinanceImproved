import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// Settings → People's Medicare Part D: the column shows each person's
// enrollment, and the form saves it (on for a new person).

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin", name: "Test", permissions: [] }),
  isAdmin: (u: { role: string }) => u.role === "admin",
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { PeopleSettings } from "@/components/settings/people";
import { mutationCalls, resetTrpcMock, setQuery } from "./trpc-mock";

const person = (id: number, name: string, medicarePartD: boolean) => ({
  id,
  name,
  dateOfBirth: "1958-01-01",
  isPrimaryUser: id === 1,
  spousePersonId: null,
  medicarePartD,
});

/** A person's row, by the Name cell (the Spouse cell names the other). */
const row = (name: string) =>
  screen
    .getAllByRole("row")
    .find((r) => r.querySelectorAll("td")[1]?.textContent === name)!;

describe("PeopleSettings Medicare Part D", () => {
  beforeEach(() => {
    resetTrpcMock();
    setQuery("people.list", [person(1, "Ann", true), person(2, "Ben", false)]);
  });

  it("the column shows each person's enrollment", () => {
    render(<PeopleSettings />);
    // Cells: ID, Name, Date of Birth, Primary, Spouse, Medicare Part D, ...
    const partD = (name: string) =>
      row(name).querySelectorAll("td")[5]?.textContent;
    expect(partD("Ann")).toBe("Yes");
    expect(partD("Ben")).toBe("No");
  });

  it("an edit saves the box: Ben turned on", () => {
    render(<PeopleSettings />);
    fireEvent.click(within(row("Ben")).getByText("Edit"));
    const box = screen.getByRole("switch", { name: "On Medicare Part D" });
    expect(box).toHaveAttribute("aria-checked", "false");
    fireEvent.click(box);
    fireEvent.click(screen.getByText("Update"));
    expect(mutationCalls("people.update")).toEqual([
      {
        id: 2,
        name: "Ben",
        dateOfBirth: "1958-01-01",
        isPrimaryUser: false,
        medicarePartD: true,
      },
    ]);
  });

  it("a new person starts on Part D", () => {
    render(<PeopleSettings />);
    fireEvent.click(screen.getByText("Add"));
    expect(
      screen.getByRole("switch", { name: "On Medicare Part D" }),
    ).toHaveAttribute("aria-checked", "true");
  });
});
