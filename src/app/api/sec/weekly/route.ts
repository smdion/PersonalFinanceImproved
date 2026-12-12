import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSecContact } from "@/lib/sec/connection";
import {
  secFactsRefreshDue,
  syncSecurityFacts,
} from "@/server/services/investments/sec-facts";
import { log } from "@/lib/logger";
import { cronRoute } from "@/lib/auth/cron";

/** Weekly SEC fund-facts refresh — polled hourly by instrumentation.node.ts; runs once a week. */
export async function GET(request: Request) {
  if (process.env.DEMO_ONLY === "true") {
    return NextResponse.json(
      { error: "Forbidden: demo mode is read-only" },
      { status: 403 },
    );
  }
  return cronRoute(request, refreshSecFacts);
}

async function refreshSecFacts(): Promise<Response> {
  try {
    if ((await getSecContact(db)) === null)
      return NextResponse.json({ skipped: true, reason: "SEC not set up" });
    const now = new Date();
    if (!(await secFactsRefreshDue(db, now)))
      return NextResponse.json({ skipped: true, reason: "Checked this week" });
    const result = await syncSecurityFacts(db, { now });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    log("error", "sec_weekly_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: "An internal error occurred during the SEC refresh" },
      { status: 500 },
    );
  }
}
