/**
 * The client's links: queries stream in two batches (engine queries apart), and mutations keep a
 * whole-response batch.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTRPCClient } from "@trpc/client";
import type { AppRouter } from "@/server/routers";
import { trpcLinks } from "@/lib/trpc";

afterEach(() => vi.unstubAllGlobals());

describe("trpcLinks", () => {
  it("streams the engine's queries and the cheap ones in separate batches, and batches mutations whole", async () => {
    const requests: { url: string; streams: boolean }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        requests.push({
          url: decodeURIComponent(url),
          streams: headers.get("trpc-accept") === "application/jsonl",
        });
        return Promise.reject(new Error("no server in this test"));
      }),
    );
    const client = createTRPCClient<AppRouter>({
      links: trpcLinks("http://test/api/trpc"),
    });
    await Promise.allSettled([
      client.projection.computeProjection.query({}),
      client.people.list.query(),
      client.settings.appSettings.list.query(),
      client.demo.deactivateDemo.mutate(),
    ]);

    const batchOf = (path: string) =>
      requests.find((r) => r.url.includes(path));
    expect(requests).toHaveLength(3);
    expect(batchOf("projection.computeProjection")).toMatchObject({
      streams: true,
    });
    expect(batchOf("projection.computeProjection")?.url).not.toContain(
      "people.list",
    );
    expect(batchOf("people.list")).toMatchObject({ streams: true });
    expect(batchOf("people.list")?.url).toContain("settings.appSettings.list");
    expect(batchOf("demo.deactivateDemo")).toMatchObject({ streams: false });
  });
});
