/**
 * One primary person: a save that marks a person primary clears the mark on
 * everyone else, in the same transaction. A stored household with two marked
 * reads the lowest id as its primary person.
 */
import "./setup-mocks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { createTestCallerFor, seedPerson } from "./setup";
import { investmentsRouter } from "@/server/routers/investments";
import { peopleProcedures } from "@/server/routers/people";

const createTestCaller = createTestCallerFor({
  ...peopleProcedures,
  investments: investmentsRouter,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

describe("one primary person", () => {
  let t: Ctx;
  let ann: number;
  let ben: number;

  const markPrimary = (id: number) =>
    t.db
      .update(sqliteSchema.people)
      .set({ isPrimaryUser: true })
      .where(eq(sqliteSchema.people.id, id))
      .run();
  const primaries = async () =>
    (await t.caller.people.list())
      .filter((p) => p.isPrimaryUser)
      .map((p) => p.name);

  beforeEach(async () => {
    t = await createTestCaller();
    ann = await seedPerson(t.db, "Ann", "1960-05-01");
    ben = await seedPerson(t.db, "Ben", "1990-02-10");
    markPrimary(ann);
  });
  afterEach(() => t.cleanup());

  it("create marking a new person primary clears the old one in the same save", async () => {
    await t.caller.people.create({
      name: "Cal",
      dateOfBirth: "1992-03-04",
      isPrimaryUser: true,
    });
    expect((await t.caller.people.list()).map((p) => p.name)).toEqual([
      "Ann",
      "Ben",
      "Cal",
    ]);
    expect(await primaries()).toEqual(["Cal"]);
  });

  it("create without the mark leaves the primary person as is", async () => {
    await t.caller.people.create({
      name: "Cal",
      dateOfBirth: "1992-03-04",
      isPrimaryUser: false,
    });
    expect(await primaries()).toEqual(["Ann"]);
  });

  it("update marking another person primary clears the old one", async () => {
    await t.caller.people.update({
      id: ben,
      name: "Ben",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ben"]);
  });

  it("the primary person saves as primary; saving someone else unmarked leaves the mark alone", async () => {
    await t.caller.people.update({
      id: ann,
      name: "Ann Lee",
      dateOfBirth: "1960-05-01",
      isPrimaryUser: true,
    });
    await t.caller.people.update({
      id: ben,
      name: "Ben",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: false,
    });
    expect(await primaries()).toEqual(["Ann Lee"]);
  });

  it("an edit that leaves out the mark keeps the primary person", async () => {
    await t.caller.people.update({
      id: ann,
      name: "Ann Lee",
      dateOfBirth: "1960-05-01",
    });
    expect(await primaries()).toEqual(["Ann Lee"]);
  });

  it("a save of no stored person clears no one", async () => {
    await t.caller.people.update({
      id: 9999,
      name: "Nobody",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ann"]);
  });

  it("with two stored primaries, saving either one as primary leaves only that one", async () => {
    markPrimary(ben);
    await t.caller.people.update({
      id: ben,
      name: "Ben Lee",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ben Lee"]);
    markPrimary(ann);
    await t.caller.people.update({
      id: ann,
      name: "Ann",
      dateOfBirth: "1960-05-01",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ann"]);
  });

  it("the list marks a stored primary Ledgr doesn't read as alsoMarkedPrimary", async () => {
    const marks = async () =>
      (await t.caller.people.list()).map((p) => [p.name, p.alsoMarkedPrimary]);
    expect(await marks()).toEqual([
      ["Ann", undefined],
      ["Ben", undefined],
    ]);
    markPrimary(ben);
    expect(await marks()).toEqual([
      ["Ann", undefined],
      ["Ben", true],
    ]);
  });

  it("with two stored primaries, the holdings target and the return ranges read the lowest id's age", async () => {
    const input = { preset: "default" as const, years: [2030, 2050] };
    const annOnly = {
      holdings: (await t.caller.investments.getHoldingsOverview()).age,
      ranges: await t.caller.investments.computeYearReturnRanges(input),
    };
    markPrimary(ben);
    expect((await t.caller.investments.getHoldingsOverview()).age).toBe(
      annOnly.holdings,
    );
    expect(await t.caller.investments.computeYearReturnRanges(input)).toEqual(
      annOnly.ranges,
    );
  });
});
