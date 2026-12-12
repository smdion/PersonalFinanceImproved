/** Settings cards whose saved credentials Ledgr can't read say so, worded
 *  for whoever reads the card; cards with none saved, or readable ones, don't. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import * as trpcMock from "./trpc-mock";
import { UserProvider } from "@/lib/context/user-context";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { TiingoCard } from "@/components/settings/integrations-tiingo";
import { SecCard } from "@/components/settings/integrations-sec";
import { SimplefinCard } from "@/components/settings/integrations-simplefin";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

const CARDS = [
  ["tiingo", TiingoCard, "tiingo.getStatus", "Tiingo key"],
  ["sec", SecCard, "sec.getStatus", "SEC contact"],
  ["simplefin", SimplefinCard, "simplefin.getStatus", "SimpleFIN access URL"],
] as const;

function renderAs(role: "admin" | "viewer", Card: React.ComponentType) {
  render(
    <UserProvider user={{ name: "Alex", role, permissions: [] }}>
      <Card />
    </UserProvider>,
  );
}

beforeEach(() => trpcMock.resetTrpcMock());

describe.each(CARDS)("the %s card", (service, Card, path, what) => {
  it("names saved credentials it can't read, and the step", () => {
    trpcMock.setQuery(path, {
      credentials: "unreadable",
      lastSyncedAt: null,
    } as never);
    renderAs("admin", Card);
    const note = unreadableCredentialsNote(service, () => true);
    expect(note).toContain(`saved ${what}:`);
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it("tells a reader who can't take the step who can", () => {
    trpcMock.setQuery(path, {
      credentials: "unreadable",
      lastSyncedAt: null,
    } as never);
    renderAs("viewer", Card);
    expect(
      screen.getByText(unreadableCredentialsNote(service, () => false)),
    ).toBeInTheDocument();
  });

  it.each(["none", "ok"])("says nothing with credentials %s", (status) => {
    trpcMock.setQuery(path, {
      credentials: status,
      lastSyncedAt: null,
    } as never);
    renderAs("admin", Card);
    expect(screen.queryByText(/can't read the saved/)).not.toBeInTheDocument();
  });
});
