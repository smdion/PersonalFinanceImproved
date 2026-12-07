/** definedFields keeps the keys a drizzle `.set()` writes: a key sent as undefined drops out. */
import { describe, it, expect } from "vitest";
import { definedFields } from "@/lib/utils/defined-fields";

describe("definedFields", () => {
  it("drops a key sent as undefined and keeps null, false, 0 and empty text", () => {
    const sent: {
      jobId?: number | null;
      label?: string | null;
      isPayrollDeducted?: boolean | null;
      priority?: number;
      notes?: string;
    } = {
      jobId: undefined,
      label: null,
      isPayrollDeducted: false,
      priority: 0,
      notes: "",
    };
    const defined = definedFields(sent);
    expect(defined).toEqual({
      label: null,
      isPayrollDeducted: false,
      priority: 0,
      notes: "",
    });
    expect("jobId" in defined).toBe(false);
  });

  it("over a stored row, a key sent as undefined keeps the stored value", () => {
    const stored = { jobId: 7, isPayrollDeducted: true };
    expect({ ...stored, ...definedFields({ jobId: undefined }) }).toEqual(
      stored,
    );
  });
});
