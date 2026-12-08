import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cronRoute } from "@/lib/auth/cron";
import { refreshMarketCloses } from "@/server/services/investments/market-close-refresh";

/** Stored market closes, refreshed in the background — polled every half hour by instrumentation.node.ts. */
export async function GET(request: Request) {
  if (process.env.DEMO_ONLY === "true") {
    return NextResponse.json(
      { error: "Forbidden: demo mode is read-only" },
      { status: 403 },
    );
  }
  return cronRoute(request, async () => {
    await refreshMarketCloses(db, new Date());
    return NextResponse.json({ ok: true });
  });
}
