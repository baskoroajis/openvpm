/**
 * Dev/ops helper: pull the Vetline iPos price list into every practice.
 *   node --env-file=../../.env --import tsx scripts/pos-catalog-sync.ts
 * (The scheduled route /api/cron/pos-catalog does the same.)
 */
import { isNull } from "drizzle-orm";
import { db } from "@openpims/db/client";
import { practices } from "@openpims/db";
import { withSystem } from "@/lib/tenant-db";
import { isPosConfigured } from "@/lib/pos/config";
import { runPosCatalogSync } from "@/lib/pos/catalog-sync";

async function main() {
  if (!isPosConfigured()) {
    console.error("Set POS_HANDOFF_ENABLED=true, IPOS_BASE_URL and IPOS_API_KEY first.");
    process.exit(1);
  }
  const rows = await withSystem(db, (tx) =>
    tx.select({ id: practices.id, name: practices.name }).from(practices).where(isNull(practices.deletedAt)),
  );
  for (const p of rows) {
    const r = await runPosCatalogSync(db, p.id);
    console.log(p.name, r.ok ? JSON.stringify(r.result) : "ERROR " + r.error);
  }
  process.exit(0);
}
void main();
