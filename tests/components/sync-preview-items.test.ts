/**
 * The Budget page's push preview skips what the push skips (budgetPushAmount):
 * a linked item whose amount is unknown is named, never shown as a $0 push.
 */
import { describe, it, expect } from "vitest";
import { pushPreviewItems } from "@/app/(dashboard)/budget/sync-preview-items";
import type { RawItem } from "@/components/budget";

const linkedItem = (
  id: number,
  subcategory: string,
  contribStatus: RawItem["contribStatus"],
): RawItem => ({
  id,
  category: "Investing",
  subcategory,
  amounts: [999],
  contribAmounts: [contribStatus?.[0] === "ok" ? 100 : 0],
  contribStatus,
  isEssential: false,
  apiCategoryId: `api-${id}`,
  apiSyncDirection: "push",
  contributionAccountId: id,
});

describe("pushPreviewItems", () => {
  it("names a linked item whose amount is unknown, each with its reason, and shows a readable one's amount", () => {
    const items = pushPreviewItems(
      [
        linkedItem(1, "Unread", ["unreadable_in_profile"]),
        linkedItem(2, "Read", ["ok"]),
        linkedItem(3, "No Pay", ["no_pay_period"]),
      ],
      new Map([
        [1, { goalTarget: 300 }],
        [2, { goalTarget: 80 }],
        [3, { goalTarget: 40 }],
      ]),
      ["Standard"],
      0,
    );
    expect(items[0]).toMatchObject({
      name: "Unread",
      skipReason: "unreadable_in_profile",
    });
    expect(items[1]).toEqual({
      name: "Read",
      field: "Goal Target",
      currentYnab: 80,
      newValue: 100,
    });
    expect(items[2]).toMatchObject({
      name: "No Pay",
      skipReason: "no_pay_period",
    });
  });
});
