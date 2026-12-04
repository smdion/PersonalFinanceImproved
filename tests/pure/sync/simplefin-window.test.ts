/** Which accounts hold SimpleFIN's transaction window back. */
import { describe, it, expect } from "vitest";
import { outFeeds } from "@/lib/pure/sync/simplefin-window";

const account = (id: number, accountName: string, linked: number | null) => ({
  id,
  externalAccountId: `ext-${id}`,
  orgName: "Example Bank",
  accountName,
  linkedPerformanceAccountId: linked,
});
const brokerage = account(1, "Brokerage", 11);
const ira = account(2, "IRA", 12);
const checking = account(3, "Checking", null);

describe("outFeeds", () => {
  it("is the linked accounts in the error list or missing, never an unlinked one", () => {
    const included = [brokerage, ira, checking];
    expect(
      outFeeds(included, { accountIdsWithErrors: ["ext-2", "ext-3"] }, []),
    ).toEqual([ira]);
    expect(
      outFeeds(included, { accountIdsWithErrors: [] }, [{ id: 1 }, { id: 3 }]),
    ).toEqual([brokerage]);
    expect(outFeeds(included, { accountIdsWithErrors: [] }, [])).toEqual([]);
  });
});
