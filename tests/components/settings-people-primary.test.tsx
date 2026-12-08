import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// Settings → People: a stored household with more than one person marked
// primary gets a note naming the one Ledgr reads (the lowest id).

let currentRole: "admin" | "viewer" = "admin";

vi.mock("@/lib/context/user-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/context/user-context")>()),
  useUser: () => ({ role: currentRole, name: "Test", permissions: [] }),
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { PeopleSettings } from "@/components/settings/people";
import {
  manyPrimaryPeopleNote,
  unusedPrimaryMarkHint,
} from "@/lib/config/display-labels";
import { PERMISSIONS } from "@/lib/config/permissions";
import { canTakeStep } from "@/lib/context/user-context";
import { peopleWithResolvedPrimary } from "@/lib/pure/household/primary-person";
import {
  mutationCalls,
  resetTrpcMock,
  setQuery,
  utilsCalls,
} from "./trpc-mock";

const asAdmin = canTakeStep({ name: "Alex", role: "admin", permissions: [] });
const asViewer = canTakeStep({ name: "Sam", role: "viewer", permissions: [] });

const person = (id: number, name: string, isPrimaryUser: boolean) => ({
  id,
  name,
  dateOfBirth: "1970-01-01",
  isPrimaryUser,
  medicarePartD: true,
  spousePersonId: null,
});
/** Stores the list as people.list returns it, with its `alsoMarkedPrimary` marks. */
const setPeople = (people: ReturnType<typeof person>[]) =>
  setQuery("people.list", peopleWithResolvedPrimary(people));

describe("PeopleSettings primary note", () => {
  beforeEach(() => {
    resetTrpcMock();
    currentRole = "admin";
  });

  it("two marked primary: the note names the lowest id as the one read", () => {
    setPeople([
      person(3, "Cal", true),
      person(1, "Ann", false),
      person(2, "Ben", true),
    ]);
    render(<PeopleSettings />);
    expect(
      screen.getByText(manyPrimaryPeopleNote("Ben", ["Cal"], asAdmin)),
    ).toBeInTheDocument();
  });

  it("two marked primary, a viewer: the note without the edit step", () => {
    currentRole = "viewer";
    setPeople([person(1, "Ann", true), person(2, "Ben", true)]);
    render(<PeopleSettings />);
    expect(
      screen.getByText(manyPrimaryPeopleNote("Ann", ["Ben"], asViewer)),
    ).toBeInTheDocument();
  });

  it("one marked primary: no note", () => {
    setPeople([person(1, "Ann", true), person(2, "Ben", false)]);
    render(<PeopleSettings />);
    expect(screen.queryByText(/marked Primary User/)).toBeNull();
  });

  it("saving a person marked primary refreshes every page's data, not only the list", () => {
    setPeople([person(1, "Ann", true), person(2, "Ben", false)]);
    render(<PeopleSettings />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]!);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByRole("checkbox").closest("form")!);
    expect(mutationCalls("people.update")).toEqual([
      {
        id: 2,
        name: "Ben",
        dateOfBirth: "1970-01-01",
        isPrimaryUser: true,
        medicarePartD: true,
      },
    ]);
    expect(utilsCalls("invalidate")).toHaveLength(1);
  });

  it("two marked: the one Ledgr doesn't use opens unchecked, says so, and an edit saves them unmarked", () => {
    setPeople([person(1, "Ann", true), person(2, "Ben", true)]);
    render(<PeopleSettings />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]!);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByText(unusedPrimaryMarkHint("Ann"))).toBeInTheDocument();
    fireEvent.submit(screen.getByRole("checkbox").closest("form")!);
    expect(mutationCalls("people.update")).toEqual([
      {
        id: 2,
        name: "Ben",
        dateOfBirth: "1970-01-01",
        isPrimaryUser: false,
        medicarePartD: true,
      },
    ]);
  });

  it("two marked: the one Ledgr uses opens checked, with no hint", () => {
    setPeople([person(1, "Ann", true), person(2, "Ben", true)]);
    render(<PeopleSettings />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!);
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.queryByText(unusedPrimaryMarkHint("Ann"))).toBeNull();
  });
});

describe("manyPrimaryPeopleNote", () => {
  it("says which person Ledgr uses and how to pick another", () => {
    expect(manyPrimaryPeopleNote("Ann", ["Ben"], asAdmin)).toBe(
      "Ann and Ben are both marked Primary User. Ledgr uses Ann, the one listed first, as the primary person. To use someone else, edit them and save with Primary User checked: that clears it on everyone else.",
    );
    expect(manyPrimaryPeopleNote("Ann", ["Ben", "Cal"], asAdmin)).toBe(
      "Ann, Ben and Cal are all marked Primary User. Ledgr uses Ann, the one listed first, as the primary person. To use someone else, edit them and save with Primary User checked: that clears it on everyone else.",
    );
  });

  it("for someone who can't edit people, says an admin can pick another", () => {
    const withEveryPermission = canTakeStep({
      name: "Sam",
      role: "viewer",
      permissions: [...PERMISSIONS],
    });
    expect(manyPrimaryPeopleNote("Ann", ["Ben"], withEveryPermission)).toBe(
      "Ann and Ben are both marked Primary User. Ledgr uses Ann, the one listed first, as the primary person. An admin can pick another.",
    );
    expect(manyPrimaryPeopleNote("Ann", ["Ben"], asViewer)).toBe(
      "Ann and Ben are both marked Primary User. Ledgr uses Ann, the one listed first, as the primary person. An admin can pick another.",
    );
  });
});

describe("unusedPrimaryMarkHint", () => {
  it("names the person Ledgr uses and what each save does", () => {
    expect(unusedPrimaryMarkHint("Ann")).toBe(
      "Also marked Primary User, but Ledgr uses Ann. Check Primary User to use this person instead. Saving with it unchecked clears the extra mark.",
    );
  });
});
