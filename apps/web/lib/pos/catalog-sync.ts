import crypto from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "@openpims/db/client";
import { posCatalogMeta, posSyncState, services } from "@openpims/db";
import { withTenant } from "@/lib/tenant-db";
import { PosClient } from "./client";
import type { PosCatalogItem } from "./types";

/** `external_source` of every service copied from Vetline iPos. */
export const POS_EXTERNAL_SOURCE = "ipos4";

export type PosCatalogSyncResult = {
  seen: number;
  created: number;
  updated: number;
  removed: number;
  unchanged: number;
};

type Wanted = {
  externalId: string;
  name: string;
  code: string | null;
  category: string | null;
  defaultPrice: string;
  taxable: boolean;
  fingerprint: string;
};

const clip = (value: string | null | undefined, max: number): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

/**
 * The fingerprint is an identity stamp (OpenVPM requires one, and it must be
 * unique per practice), so it includes the iPos item id: two items with the
 * same name and price still get different fingerprints.
 */
export function posItemFingerprint(item: PosCatalogItem): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        source: POS_EXTERNAL_SOURCE,
        id: item.id,
        code: item.code ?? null,
        name: item.name,
        category: item.category ?? null,
        price: item.price,
        taxable: item.taxRate > 0,
      }),
    )
    .digest("hex");
}

export function toWanted(item: PosCatalogItem): Wanted {
  return {
    externalId: item.id,
    name: item.name.trim().slice(0, 255),
    code: clip(item.code, 32),
    category: clip(item.category, 128),
    defaultPrice: item.price.toFixed(2),
    taxable: item.taxRate > 0,
    fingerprint: posItemFingerprint(item),
  };
}

/**
 * Copy the iPos price list into `services` for one practice (inside the
 * caller's tenant transaction). Items iPos no longer returns, or marks
 * inactive, are archived (soft-deleted), never hard-deleted.
 */
export async function applyPosCatalog(
  tx: Database,
  practiceId: string,
  items: PosCatalogItem[],
): Promise<PosCatalogSyncResult> {
  const result: PosCatalogSyncResult = {
    seen: items.length,
    created: 0,
    updated: 0,
    removed: 0,
    unchanged: 0,
  };
  const now = new Date();

  const live = items.filter((i) => i.active);
  const wantedById = new Map(live.map((i) => [i.id, i]));

  const existing = await tx
    .select()
    .from(services)
    .where(
      and(
        eq(services.practiceId, practiceId),
        eq(services.externalSource, POS_EXTERNAL_SOURCE),
      ),
    );
  const existingById = new Map(existing.map((s) => [s.externalId, s]));

  const serviceIdByPosId = new Map<string, string>();

  for (const item of live) {
    const wanted = toWanted(item);
    const current = existingById.get(item.id);
    if (!current) {
      const [row] = await tx
        .insert(services)
        .values({
          practiceId,
          name: wanted.name,
          code: wanted.code,
          category: wanted.category,
          defaultPrice: wanted.defaultPrice,
          taxable: wanted.taxable,
          externalSource: POS_EXTERNAL_SOURCE,
          externalId: wanted.externalId,
          importFingerprint: wanted.fingerprint,
        })
        .returning({ id: services.id });
      serviceIdByPosId.set(item.id, row.id);
      result.created++;
      continue;
    }
    serviceIdByPosId.set(item.id, current.id);
    const same =
      current.deletedAt === null &&
      current.name === wanted.name &&
      current.code === wanted.code &&
      current.category === wanted.category &&
      Number(current.defaultPrice) === Number(wanted.defaultPrice) &&
      current.taxable === wanted.taxable;
    if (same) {
      result.unchanged++;
      continue;
    }
    await tx
      .update(services)
      .set({
        name: wanted.name,
        code: wanted.code,
        category: wanted.category,
        defaultPrice: wanted.defaultPrice,
        taxable: wanted.taxable,
        importFingerprint: wanted.fingerprint,
        deletedAt: null,
        updatedAt: now,
      })
      .where(
        and(eq(services.practiceId, practiceId), eq(services.id, current.id)),
      );
    result.updated++;
  }

  // Archive iPos-sourced services that are gone or inactive.
  const goneIds = existing
    .filter((s) => s.deletedAt === null && !wantedById.has(s.externalId ?? ""))
    .map((s) => s.id);
  if (goneIds.length > 0) {
    await tx
      .update(services)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(services.practiceId, practiceId),
          inArray(services.id, goneIds),
          isNull(services.deletedAt),
        ),
      );
    result.removed = goneIds.length;
  }

  // Extra facts the charge screen needs (stock, price/service-charge hints).
  for (const item of live) {
    const serviceId = serviceIdByPosId.get(item.id);
    if (!serviceId) continue;
    const meta = {
      posItemId: item.id,
      isService: item.isService,
      stock: item.stock,
      unit: clip(item.unit, 32),
      priceEditable: item.priceEditable,
      requiresServiceCharge: item.requiresServiceCharge,
      lastSeenAt: now,
    };
    await tx
      .insert(posCatalogMeta)
      .values({ practiceId, serviceId, ...meta })
      .onConflictDoUpdate({
        target: [posCatalogMeta.practiceId, posCatalogMeta.serviceId],
        set: { ...meta, updatedAt: now },
      });
  }

  return result;
}

async function recordState(
  tx: Database,
  practiceId: string,
  values: Partial<typeof posSyncState.$inferInsert>,
) {
  await tx
    .insert(posSyncState)
    .values({ practiceId, ...values })
    .onConflictDoUpdate({
      target: [posSyncState.practiceId],
      set: { ...values, updatedAt: new Date() },
    });
}

/** Fetch from iPos and apply, recording the outcome. Never throws for iPos errors. */
export async function runPosCatalogSync(
  db: Database,
  practiceId: string,
  client: PosClient = PosClient.fromEnv(),
): Promise<
  | { ok: true; result: PosCatalogSyncResult }
  | { ok: false; error: string }
> {
  try {
    const items = await client.getCatalog();
    const result = await withTenant(db, practiceId, async (tx) => {
      const applied = await applyPosCatalog(tx, practiceId, items);
      const newest = items
        .map((i) => i.updatedAt)
        .filter((v): v is string => !!v)
        .sort()
        .at(-1);
      await recordState(tx, practiceId, {
        lastCatalogSyncAt: new Date(),
        lastCatalogStatus: "ok",
        lastCatalogError: null,
        catalogWatermark: newest ? new Date(newest) : null,
        itemsSeen: applied.seen,
        itemsCreated: applied.created,
        itemsUpdated: applied.updated,
        itemsRemoved: applied.removed,
      });
      return applied;
    });
    return { ok: true, result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await withTenant(db, practiceId, (tx) =>
      recordState(tx, practiceId, {
        lastCatalogSyncAt: new Date(),
        lastCatalogStatus: "error",
        lastCatalogError: message.slice(0, 1000),
      }),
    ).catch(() => undefined);
    return { ok: false, error: message };
  }
}
