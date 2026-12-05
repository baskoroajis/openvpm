import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { db } from "@openpims/db/client";
import { practices } from "@openpims/db";
import { alertOps } from "@/lib/alerts";
import { cronAuthError } from "@/lib/cron-auth";
import { isPosConfigured } from "@/lib/pos/config";
import { runPosHandoffSync } from "@/lib/pos/handoff";
import { withSystem } from "@/lib/tenant-db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Deliver pending hand-offs to the iPos cashier and pick up paid / cancelled
 * results. Self-host only: trigger from host cron every minute with the
 * CRON_SECRET bearer token.
 */
export async function GET(request: Request) {
  const authError = cronAuthError(request);
  if (authError) return authError;
  if (!isPosConfigured()) {
    return NextResponse.json({ skipped: "iPos integration is not configured" });
  }
  try {
    const rows = await withSystem(db, (tx) =>
      tx.select({ id: practices.id }).from(practices).where(isNull(practices.deletedAt)),
    );
    const results = [];
    let failed = 0;
    for (const practice of rows) {
      try {
        results.push(await runPosHandoffSync(db, practice.id));
      } catch (error) {
        failed++;
        const message = error instanceof Error ? error.message : String(error);
        void alertOps("iPos hand-off sync failed", message);
        results.push({ error: message });
      }
    }
    return NextResponse.json({ practices: rows.length, failed, results });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void alertOps("iPos hand-off sync crashed", message);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
