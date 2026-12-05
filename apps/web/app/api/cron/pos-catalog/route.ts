import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { db } from "@openpims/db/client";
import { practices } from "@openpims/db";
import { alertOps } from "@/lib/alerts";
import { cronAuthError } from "@/lib/cron-auth";
import { isPosConfigured } from "@/lib/pos/config";
import { runPosCatalogSync } from "@/lib/pos/catalog-sync";
import { withSystem } from "@/lib/tenant-db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Pull the Vetline iPos price list into every active practice (single-clinic
 * deployment). Self-host only: trigger from host cron every 5 minutes with the
 * CRON_SECRET bearer token. Outcome and errors are stored in pos_sync_state.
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
    let failed = 0;
    const results = [];
    for (const practice of rows) {
      const outcome = await runPosCatalogSync(db, practice.id);
      if (!outcome.ok) {
        failed++;
        void alertOps("iPos catalog sync failed", outcome.error);
      }
      results.push(outcome.ok ? outcome.result : { error: "failed" });
    }
    return NextResponse.json({ practices: rows.length, failed, results });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void alertOps("iPos catalog sync crashed", message);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
