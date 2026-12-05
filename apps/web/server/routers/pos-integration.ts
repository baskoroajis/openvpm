import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, count, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@openpims/db/client";
import {
  invoicePosHandoffs,
  posCatalogMeta,
  posSyncState,
  services,
  userPosStaffLinks,
  users,
} from "@openpims/db";
import { createRouter, protectedProcedure, requireRole } from "../trpc";
import { getPosConfig, isPosConfigured } from "@/lib/pos/config";
import { PosApiError, PosClient } from "@/lib/pos/client";
import { HandoffError, sendInvoiceToCashier } from "@/lib/pos/handoff";
import {
  POS_EXTERNAL_SOURCE,
  runPosCatalogSync,
} from "@/lib/pos/catalog-sync";

const adminProcedure = protectedProcedure.use(requireRole("admin"));
const sendProcedure = protectedProcedure.use(
  requireRole("admin", "veterinarian", "front_desk"),
);

export type PosItemMeta = {
  isService: boolean;
  /** Stock in iPos for stock-tracked items; null = unlimited. Display only. */
  stock: number | null;
  unit: string | null;
  priceEditable: boolean;
  requiresServiceCharge: boolean;
};

function notConfigured(): never {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message:
      "Vetline iPos is not configured. Set POS_HANDOFF_ENABLED, IPOS_BASE_URL and IPOS_API_KEY on the server.",
  });
}

function asTrpcError(error: unknown): never {
  if (error instanceof PosApiError) {
    throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
  }
  throw error;
}

export const posIntegrationRouter = createRouter({
  /** Connection settings (never the key), last sync and what was copied. */
  status: adminProcedure.query(async ({ ctx }) => {
    const config = getPosConfig();
    const [state] = await ctx.db
      .select()
      .from(posSyncState)
      .where(eq(posSyncState.practiceId, ctx.practiceId))
      .limit(1);
    const [synced] = await ctx.db
      .select({ n: count() })
      .from(services)
      .where(
        and(
          eq(services.practiceId, ctx.practiceId),
          eq(services.externalSource, POS_EXTERNAL_SOURCE),
          isNull(services.deletedAt),
        ),
      );
    const [stockTracked] = await ctx.db
      .select({ n: count() })
      .from(posCatalogMeta)
      .innerJoin(services, eq(services.id, posCatalogMeta.serviceId))
      .where(
        and(
          eq(posCatalogMeta.practiceId, ctx.practiceId),
          eq(posCatalogMeta.isService, false),
          isNull(services.deletedAt),
        ),
      );
    return {
      enabled: config.enabled,
      configured: isPosConfigured(),
      baseUrl: config.baseUrl,
      hasApiKey: config.hasApiKey,
      lastSyncAt: state?.lastCatalogSyncAt ?? null,
      lastStatus: state?.lastCatalogStatus ?? null,
      lastError: state?.lastCatalogError ?? null,
      lastResult: state
        ? {
            seen: state.itemsSeen,
            created: state.itemsCreated,
            updated: state.itemsUpdated,
            removed: state.itemsRemoved,
          }
        : null,
      syncedServices: synced?.n ?? 0,
      stockTrackedItems: stockTracked?.n ?? 0,
    };
  }),

  /**
   * For the charge screen: whether the iPos price list is in use, and the
   * iPos-only facts per service (stock, price and service-charge hints).
   * Any signed-in role may read it; it holds no secrets.
   */
  chargeCatalog: protectedProcedure.query(async ({ ctx }) => {
    if (!isPosConfigured()) {
      return { enabled: false as const, meta: {} as Record<string, PosItemMeta> };
    }
    const rows = await ctx.db
      .select({
        serviceId: posCatalogMeta.serviceId,
        isService: posCatalogMeta.isService,
        stock: posCatalogMeta.stock,
        unit: posCatalogMeta.unit,
        priceEditable: posCatalogMeta.priceEditable,
        requiresServiceCharge: posCatalogMeta.requiresServiceCharge,
      })
      .from(posCatalogMeta)
      .innerJoin(services, eq(services.id, posCatalogMeta.serviceId))
      .where(
        and(
          eq(posCatalogMeta.practiceId, ctx.practiceId),
          isNull(services.deletedAt),
        ),
      );
    const meta: Record<string, PosItemMeta> = {};
    for (const row of rows) {
      meta[row.serviceId] = {
        isService: row.isService,
        stock: row.stock,
        unit: row.unit,
        priceEditable: row.priceEditable,
        requiresServiceCharge: row.requiresServiceCharge,
      };
    }
    return { enabled: true as const, meta };
  }),

  /** Hand-off state for invoices (badges). Doctors see only what they need. */
  handoffStates: protectedProcedure
    .input(z.object({ invoiceIds: z.array(z.string().uuid()).max(100) }))
    .query(async ({ ctx, input }) => {
      if (input.invoiceIds.length === 0) return [];
      return ctx.db
        .select({
          invoiceId: invoicePosHandoffs.invoiceId,
          state: invoicePosHandoffs.state,
          heldSaleNumber: invoicePosHandoffs.posHeldSaleNumber,
          saleNumber: invoicePosHandoffs.posSaleNumber,
          sentTotal: invoicePosHandoffs.sentTotal,
          settledTotal: invoicePosHandoffs.settledTotal,
          variance: invoicePosHandoffs.variance,
          lastError: invoicePosHandoffs.lastError,
          cancelReason: invoicePosHandoffs.cancelReason,
          warnings: invoicePosHandoffs.warnings,
          sentAt: invoicePosHandoffs.sentAt,
        })
        .from(invoicePosHandoffs)
        .where(
          and(
            eq(invoicePosHandoffs.practiceId, ctx.practiceId),
            inArray(invoicePosHandoffs.invoiceId, input.invoiceIds),
          ),
        );
    }),

  /** Send a finished visit invoice to the iPos cashier. */
  sendToCashier: sendProcedure
    .input(
      z.object({
        invoiceId: z.string().uuid(),
        assistantStaffId: z.string().min(1).max(160).nullable(),
        serviceCharges: z.record(z.string().uuid(), z.number().min(0).max(100_000_000)),
        note: z.string().max(500).nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!isPosConfigured()) notConfigured();
      try {
        return await sendInvoiceToCashier(db, ctx.practiceId, {
          ...input,
          userId: ctx.user.id,
        });
      } catch (error) {
        if (error instanceof HandoffError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        throw error;
      }
    }),

  /** Ask iPos for staff and the catalog without changing anything. */
  testConnection: adminProcedure.mutation(async () => {
    if (!isPosConfigured()) notConfigured();
    try {
      const client = PosClient.fromEnv();
      const [catalog, staff] = await Promise.all([
        client.getCatalog(),
        client.getStaff(),
      ]);
      return { ok: true as const, catalogItems: catalog.length, staff: staff.length };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }),

  /** Pull the iPos price list into Services now. */
  refreshCatalog: adminProcedure.mutation(async ({ ctx }) => {
    if (!isPosConfigured()) notConfigured();
    const outcome = await runPosCatalogSync(db, ctx.practiceId);
    if (!outcome.ok) {
      throw new TRPCError({ code: "BAD_GATEWAY", message: outcome.error });
    }
    return outcome.result;
  }),

  /** Live iPos staff (name and type only), for the link and assistant pickers. */
  listPosStaff: protectedProcedure.query(async () => {
    if (!isPosConfigured()) return [];
    try {
      return await PosClient.fromEnv().getStaff();
    } catch (error) {
      asTrpcError(error);
    }
  }),

  /** Doctors and the iPos staff record each one is linked to. */
  listStaffLinks: adminProcedure.query(async ({ ctx }) => {
    const doctors = await ctx.db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        posStaffId: userPosStaffLinks.posStaffId,
        posStaffName: userPosStaffLinks.posStaffName,
      })
      .from(users)
      .leftJoin(
        userPosStaffLinks,
        and(
          eq(userPosStaffLinks.practiceId, users.practiceId),
          eq(userPosStaffLinks.userId, users.id),
        ),
      )
      .where(
        and(
          eq(users.practiceId, ctx.practiceId),
          isNull(users.deletedAt),
          or(eq(users.role, "veterinarian"), eq(users.isVeterinarian, true)),
        ),
      )
      .orderBy(users.name);
    return doctors;
  }),

  /** Link a doctor to an iPos staff record, or clear the link with null. */
  setStaffLink: adminProcedure
    .input(
      z.object({
        userId: z.string().uuid(),
        posStaffId: z.string().min(1).max(160).nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [user] = await ctx.db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.id, input.userId),
            eq(users.practiceId, ctx.practiceId),
            isNull(users.deletedAt),
          ),
        )
        .limit(1);
      if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Doctor not found." });

      if (input.posStaffId === null) {
        await ctx.db
          .delete(userPosStaffLinks)
          .where(
            and(
              eq(userPosStaffLinks.practiceId, ctx.practiceId),
              eq(userPosStaffLinks.userId, input.userId),
            ),
          );
        return { linked: false as const };
      }

      if (!isPosConfigured()) notConfigured();
      let staff;
      try {
        staff = await PosClient.fromEnv().getStaff();
      } catch (error) {
        asTrpcError(error);
      }
      const match = staff.find((s) => s.id === input.posStaffId);
      if (!match) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "That staff member does not exist in iPos.",
        });
      }
      const [taken] = await ctx.db
        .select({ userId: userPosStaffLinks.userId })
        .from(userPosStaffLinks)
        .where(
          and(
            eq(userPosStaffLinks.practiceId, ctx.practiceId),
            eq(userPosStaffLinks.posStaffId, match.id),
          ),
        )
        .limit(1);
      if (taken && taken.userId !== input.userId) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "That iPos staff member is already linked to another doctor.",
        });
      }
      await ctx.db
        .insert(userPosStaffLinks)
        .values({
          practiceId: ctx.practiceId,
          userId: input.userId,
          posStaffId: match.id,
          posStaffName: match.name,
        })
        .onConflictDoUpdate({
          target: [userPosStaffLinks.practiceId, userPosStaffLinks.userId],
          set: {
            posStaffId: match.id,
            posStaffName: match.name,
            updatedAt: new Date(),
          },
        });
      return { linked: true as const, posStaffName: match.name };
    }),
});
