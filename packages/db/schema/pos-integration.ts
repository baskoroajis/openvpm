import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { baseColumns } from "./common";
import { practices } from "./practices";
import { invoices, services } from "./billing";
import { users } from "./users";

/**
 * Vetline iPos integration (POS hand-off).
 *
 * iPos is the master for billable items and prices. Items are copied into
 * `services` (price list only). This table keeps the extra facts the charge
 * screen needs and that `services` has no column for: stock for stock-tracked
 * items (read-only, owned by iPos) and the price / service-charge hints.
 */
export const posCatalogMeta = pgTable(
  "pos_catalog_meta",
  {
    ...baseColumns(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id),
    serviceId: uuid("service_id").notNull(),
    /** iPos `Item.Id`. Mirrors services.external_id for fast lookups. */
    posItemId: varchar("pos_item_id", { length: 160 }).notNull(),
    /** True for non-stock ("unlimited") items. */
    isService: boolean("is_service").notNull().default(true),
    /** Stock in the base unit; NULL for non-stock items. Display only. */
    stock: numeric("stock", { precision: 13, scale: 3, mode: "number" }),
    unit: varchar("unit", { length: 32 }),
    /** iPos sells this at price 0: the doctor suggests an amount, the cashier sets the final price. */
    priceEditable: boolean("price_editable").notNull().default(false),
    /** iPos asks for a doctor service charge on this item (payroll basis, not billed). */
    requiresServiceCharge: boolean("requires_service_charge")
      .notNull()
      .default(false),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    serviceUq: uniqueIndex("pos_catalog_meta_service_uq").on(
      table.practiceId,
      table.serviceId,
    ),
    posItemUq: uniqueIndex("pos_catalog_meta_pos_item_uq").on(
      table.practiceId,
      table.posItemId,
    ),
    serviceTenantFk: foreignKey({
      columns: [table.practiceId, table.serviceId],
      foreignColumns: [services.practiceId, services.id],
      name: "pos_catalog_meta_service_tenant_fk",
    }),
  }),
);

/** One row per practice: the outcome of the last catalog pull from iPos. */
export const posSyncState = pgTable(
  "pos_sync_state",
  {
    ...baseColumns(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id),
    lastCatalogSyncAt: timestamp("last_catalog_sync_at", { withTimezone: true }),
    /** "ok" | "error" */
    lastCatalogStatus: varchar("last_catalog_status", { length: 16 }),
    lastCatalogError: text("last_catalog_error"),
    /** Greatest iPos `updatedAt` seen; passed back as `updatedSince`. */
    catalogWatermark: timestamp("catalog_watermark", { withTimezone: true }),
    itemsSeen: integer("items_seen").notNull().default(0),
    itemsCreated: integer("items_created").notNull().default(0),
    itemsUpdated: integer("items_updated").notNull().default(0),
    itemsRemoved: integer("items_removed").notNull().default(0),
  },
  (table) => ({
    practiceUq: uniqueIndex("pos_sync_state_practice_uq").on(table.practiceId),
  }),
);

/** Links a doctor (OpenVPM user) to their iPos staff record, once. */
export const userPosStaffLinks = pgTable(
  "user_pos_staff_links",
  {
    ...baseColumns(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id),
    userId: uuid("user_id").notNull(),
    /** iPos `Staff.Id`. */
    posStaffId: varchar("pos_staff_id", { length: 160 }).notNull(),
    /** Name as last seen in iPos, for display only. */
    posStaffName: varchar("pos_staff_name", { length: 255 }).notNull(),
  },
  (table) => ({
    userUq: uniqueIndex("user_pos_staff_links_user_uq").on(
      table.practiceId,
      table.userId,
    ),
    staffUq: uniqueIndex("user_pos_staff_links_staff_uq").on(
      table.practiceId,
      table.posStaffId,
    ),
    practiceIdx: index("user_pos_staff_links_practice_idx").on(
      table.practiceId,
    ),
    userTenantFk: foreignKey({
      columns: [table.practiceId, table.userId],
      foreignColumns: [users.practiceId, users.id],
      name: "user_pos_staff_links_user_tenant_fk",
    }),
  }),
);

/**
 * One row per invoice sent to the iPos cashier. `state` drives the badges in
 * the vet app: pending (not delivered yet) → held (waiting for payment) →
 * paid | cancelled | voided. The cashier's final price wins: settled_* keeps
 * what iPos actually charged and `variance` flags a difference from what we sent.
 */
export const invoicePosHandoffs = pgTable(
  "invoice_pos_handoffs",
  {
    ...baseColumns(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id),
    invoiceId: uuid("invoice_id").notNull(),
    /** 1 for the first send; +1 each time a cancelled hand-off is sent again. */
    sendNo: integer("send_no").notNull().default(1),
    /** pending | held | paid | cancelled | voided */
    state: varchar("state", { length: 16 }).notNull().default("pending"),
    /** Exact JSON sent to iPos, kept so retries resend the same thing. */
    requestPayload: jsonb("request_payload").notNull(),
    sentTotal: numeric("sent_total", { precision: 12, scale: 2 }).notNull(),
    posHandoffId: varchar("pos_handoff_id", { length: 160 }),
    posHeldSaleNumber: varchar("pos_held_sale_number", { length: 64 }),
    posSaleNumber: varchar("pos_sale_number", { length: 64 }),
    warnings: jsonb("warnings"),
    settledTotal: numeric("settled_total", { precision: 12, scale: 2 }),
    settledLines: jsonb("settled_lines"),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    variance: boolean("variance").notNull().default(false),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    sentByUserId: uuid("sent_by_user_id"),
  },
  (table) => ({
    invoiceUq: uniqueIndex("invoice_pos_handoffs_invoice_uq").on(
      table.practiceId,
      table.invoiceId,
    ),
    stateIdx: index("invoice_pos_handoffs_state_idx").on(
      table.practiceId,
      table.state,
      table.nextAttemptAt,
    ),
    invoiceTenantFk: foreignKey({
      columns: [table.practiceId, table.invoiceId],
      foreignColumns: [invoices.practiceId, invoices.id],
      name: "invoice_pos_handoffs_invoice_tenant_fk",
    }),
  }),
);
