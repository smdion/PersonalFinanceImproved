/**
 * The demo seed's retirement settings (seedRetirementSettings): its one raise
 * rate goes to the per-person rows of the Retirement profile it adopts, and to
 * no other profile's rows.
 */
import "../../../routers/setup-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import { DEMO_PROFILES } from "@/lib/demo";
import { seedRetirementSettings } from "@/server/services/demo/demo-retirement-settings";
import {
  createTestCallerFor,
  seedPerson,
  seedRetirementProfile,
  seedRetirementProfilePerson,
} from "../../../routers/setup";

// The test reads the database handles only, so it needs no routers.
const createTestCaller = createTestCallerFor({});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

const demo = DEMO_PROFILES["single-income"]!;
const seededOn = new Date("2026-06-15T12:00:00Z");
let ctx: Ctx;

beforeEach(async () => {
  ctx = await createTestCaller();
});
afterEach(() => ctx.cleanup());

const ratesByPerson = () =>
  new Map(
    ctx.db
      .select()
      .from(schema.retirementProfilePeople)
      .all()
      .map((r) => [r.personId, r.salaryAnnualIncrease]),
  );

async function seedDemoPerson() {
  const name = demo.retirementSettings.personName;
  const id = await seedPerson(ctx.db, name);
  ctx.db
    .update(schema.people)
    .set({ isPrimaryUser: true })
    .where(eq(schema.people.id, id))
    .run();
  return { id, name, isPrimaryUser: true };
}

describe("seedRetirementSettings", () => {
  it("gives each person of the profile it adopts the demo's raise rate", async () => {
    const person = await seedDemoPerson();
    await seedRetirementSettings(ctx.rawDb, demo, [person], seededOn);
    expect(Number(ratesByPerson().get(person.id))).toBe(
      Number(demo.retirementSettings.salaryAnnualIncrease),
    );
  });

  it("leaves another Retirement profile's raise rates alone", async () => {
    const other = await seedPerson(ctx.db, "Other");
    const profileId = await seedRetirementProfile(ctx.db);
    await seedRetirementProfilePerson(ctx.db, profileId, other, {
      salaryAnnualIncrease: "0.07",
    });
    const person = await seedDemoPerson();
    await seedRetirementSettings(ctx.rawDb, demo, [person], seededOn);
    expect(Number(ratesByPerson().get(other))).toBe(0.07);
  });
});
