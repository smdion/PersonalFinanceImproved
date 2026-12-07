/**
 * people.create and people.update store each person's Medicare Part D
 * enrollment: a new person is enrolled unless the save says not, an edit
 * that leaves it out keeps what's stored, and an edit can turn it off and
 * on again.
 */
import "./setup-mocks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestCallerFor } from "./setup";
import { peopleProcedures } from "@/server/routers/people";

const createTestCaller = createTestCallerFor({
  ...peopleProcedures,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

describe("people: Medicare Part D enrollment", () => {
  let t: Ctx;

  /** Each person's stored enrollment, by name. */
  const enrolled = async () =>
    Object.fromEntries(
      (await t.caller.people.list()).map((p) => [p.name, p.medicarePartD]),
    );

  beforeEach(async () => {
    t = await createTestCaller();
  });
  afterEach(() => t.cleanup());

  it("a new person is enrolled unless the save says not", async () => {
    await t.caller.people.create({
      name: "Ann",
      dateOfBirth: "1958-05-01",
      isPrimaryUser: true,
    });
    await t.caller.people.create({
      name: "Ben",
      dateOfBirth: "1959-08-15",
      medicarePartD: false,
    });
    expect(await enrolled()).toEqual({ Ann: true, Ben: false });
  });

  it("an edit that leaves it out keeps it; an edit turns it off and on", async () => {
    const ann = await t.caller.people.create({
      name: "Ann",
      dateOfBirth: "1958-05-01",
      isPrimaryUser: true,
    });
    const edit = (medicarePartD?: boolean) =>
      t.caller.people.update({
        id: ann.id,
        name: "Ann",
        dateOfBirth: "1958-05-01",
        isPrimaryUser: true,
        ...(medicarePartD !== undefined && { medicarePartD }),
      });
    await edit(false);
    expect(await enrolled()).toEqual({ Ann: false });
    await edit();
    expect(await enrolled()).toEqual({ Ann: false });
    await edit(true);
    expect(await enrolled()).toEqual({ Ann: true });
  });
});
