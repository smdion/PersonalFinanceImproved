/**
 * One primary person: a save that would mark a second person primary is
 * refused, naming the one already marked. A stored household with two
 * marked reads the lowest id as its primary person.
 */
import "./setup-mocks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { secondPrimaryPersonMessage } from "@/lib/config/display-labels";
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

  it("create refuses a second primary person, naming the first, and saves nothing", async () => {
    await expect(
      t.caller.people.create({
        name: "Cal",
        dateOfBirth: "1992-03-04",
        isPrimaryUser: true,
      }),
    ).rejects.toThrow(secondPrimaryPersonMessage("Ann"));
    expect((await t.caller.people.list()).map((p) => p.name)).toEqual([
      "Ann",
      "Ben",
    ]);
  });

  it("update refuses marking a second person primary, naming the first", async () => {
    await expect(
      t.caller.people.update({
        id: ben,
        name: "Ben",
        dateOfBirth: "1990-02-10",
        isPrimaryUser: true,
      }),
    ).rejects.toThrow(secondPrimaryPersonMessage("Ann"));
    expect(await primaries()).toEqual(["Ann"]);
  });

  it("the primary person saves as primary, and once unmarked another can be marked", async () => {
    await t.caller.people.update({
      id: ann,
      name: "Ann Lee",
      dateOfBirth: "1960-05-01",
      isPrimaryUser: true,
    });
    await t.caller.people.update({
      id: ann,
      name: "Ann Lee",
      dateOfBirth: "1960-05-01",
      isPrimaryUser: false,
    });
    await t.caller.people.update({
      id: ben,
      name: "Ben",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ben"]);
  });

  it("a stored second primary saves unchanged: no new data", async () => {
    markPrimary(ben);
    await t.caller.people.update({
      id: ben,
      name: "Ben Lee",
      dateOfBirth: "1990-02-10",
      isPrimaryUser: true,
    });
    expect(await primaries()).toEqual(["Ann", "Ben Lee"]);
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
