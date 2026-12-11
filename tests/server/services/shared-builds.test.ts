/** Builds shared across requests: one build per key at a time, kept briefly, dropped by a write. */
import "../../routers/setup-mocks";
import { describe, it, expect, vi, afterEach } from "vitest";
import { sharedBuilds } from "@/server/services/shared-builds";
import { notifyMutationSucceeded } from "@/server/mutation-events";
// trpc.ts makes every successful write clear the shared builds.
import "@/server/trpc";

// Each test's own handle: a build is shared per handle.
const handle = (): never => ({}) as never;

afterEach(() => {
  vi.useRealTimers();
});

describe("sharedBuilds", () => {
  it("shares one build among callers that ask while it runs", async () => {
    const builds = sharedBuilds<number[]>(5_000);
    const db = handle();
    const build = vi.fn(async () => [1]);
    const [a, b] = await Promise.all([
      builds.share(db, "k", build),
      builds.share(db, "k", build),
    ]);
    expect(build).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it("keeps keys and database handles apart", async () => {
    const builds = sharedBuilds<string>(5_000);
    const [one, two] = [handle(), handle()];
    const build = vi.fn(async () => "x");
    await Promise.all([
      builds.share(one, "a", build),
      builds.share(one, "b", build),
      builds.share(two, "a", build),
    ]);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it("keeps a finished build for its time, then builds again", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-03-07T18:00:00Z"),
    });
    const builds = sharedBuilds<number>(5_000);
    const db = handle();
    const build = vi.fn(async () => 1);
    await builds.share(db, "k", build);
    vi.setSystemTime(new Date("2026-03-07T18:00:04Z"));
    await builds.share(db, "k", build);
    expect(build).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-03-07T18:00:06Z"));
    await builds.share(db, "k", build);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("drops a failed build, so the next caller builds again", async () => {
    const builds = sharedBuilds<number>(5_000);
    const db = handle();
    const failing = vi.fn(async (): Promise<number> => {
      throw new Error("read failed");
    });
    await expect(builds.share(db, "k", failing)).rejects.toThrow("read failed");
    const build = vi.fn(async () => 2);
    expect(await builds.share(db, "k", build)).toBe(2);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("drops every build on a successful write, a running one included", async () => {
    const builds = sharedBuilds<number>(5_000);
    const db = handle();
    const build = vi.fn(async () => 1);
    await builds.share(db, "done", build);
    const running = builds.share(db, "running", build);
    notifyMutationSucceeded();
    await Promise.all([
      running,
      builds.share(db, "done", build),
      builds.share(db, "running", build),
    ]);
    expect(build).toHaveBeenCalledTimes(4);
  });
});
