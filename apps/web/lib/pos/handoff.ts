import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { Database } from "@openpims/db/client";
import {
  appointments,
  clients,
  invoiceItems,
  invoicePosHandoffs,
  invoices,
  patients,
  payments,
  posCatalogMeta,
  services,
  userPosStaffLinks,
} from "@openpims/db";
import { markCompletedVisitCloseoutPaid } from "@/server/visit-billing-integrity";
import { withTenant } from "@/lib/tenant-db";
import { POS_EXTERNAL_SOURCE } from "./catalog-sync";
import { PosApiError, PosClient } from "./client";
import type { PosHandoffView } from "./types";

export const POS_MAX_SEND_ATTEMPTS = 10;

export type HandoffLine = {
  itemId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  serviceCharge: number;
};

export type HandoffPayload = {
  invoiceId: string;
  appointmentId: string | null;
  visitAt: string;
  client: { name: string; phone: string | null };
  patient: { name: string; species: string; breed: string | null };
  doctor: { staffId: string; name: string };
  assistant: { staffId: string; name: string } | null;
  note: string | null;
  lines: HandoffLine[];
};

/** Reference iPos sees: the invoice id, plus "#n" when sent again after a cancel. */
export function handoffRef(invoiceId: string, sendNo: number): string {
  return sendNo <= 1 ? invoiceId : `${invoiceId}#${sendNo}`;
}

/** Wait before retry n (1-based): 1, 2, 4 … capped at 60 minutes. */
export function retryDelayMinutes(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts - 1));
}

const cents = (value: number | string) => Math.round(Number(value) * 100);

/** True when iPos charged a different total than we sent (cashier's price wins). */
export function hasVariance(sentTotal: number | string, settledTotal: number | string) {
  return cents(sentTotal) !== cents(settledTotal);
}

export class HandoffError extends Error {
  constructor(
    message: string,
    readonly code: "PRECONDITION_FAILED" | "CONFLICT" | "BAD_REQUEST" = "PRECONDITION_FAILED",
  ) {
    super(message);
    this.name = "HandoffError";
  }
}

export type SendToCashierInput = {
  invoiceId: string;
  userId: string;
  assistantStaffId: string | null;
  /** Service charge per invoice line id, only for items that ask for one. */
  serviceCharges: Record<string, number>;
  note: string | null;
};

export type SendOutcome =
  | { state: "held"; heldSaleNumber: string | null; warnings: unknown[] }
  | { state: "pending"; error: string };

/**
 * Validate the invoice, create the hand-off row (locking the invoice by moving
 * it to "sent"), then try to deliver it to iPos. A delivery failure is not an
 * error for the doctor: the row stays pending and the status job retries.
 */
export async function sendInvoiceToCashier(
  db: Database,
  practiceId: string,
  input: SendToCashierInput,
  client: PosClient = PosClient.fromEnv(),
): Promise<SendOutcome> {
  // Only look the assistant up when one was chosen, so a send still queues
  // (and retries) when iPos is briefly unreachable.
  let assistant: { id: string; name: string } | null = null;
  if (input.assistantStaffId) {
    const staff = await client.getStaff().catch((error: unknown) => {
      throw new HandoffError(
        error instanceof Error ? error.message : "Could not load iPos staff.",
      );
    });
    assistant = staff.find((s) => s.id === input.assistantStaffId) ?? null;
    if (!assistant) {
      throw new HandoffError("That assistant does not exist in iPos.", "BAD_REQUEST");
    }
  }

  const rowId = await withTenant(db, practiceId, async (tx) => {
    const [invoice] = await tx
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.id, input.invoiceId),
          eq(invoices.practiceId, practiceId),
          isNull(invoices.deletedAt),
        ),
      )
      .for("update")
      .limit(1);
    if (!invoice) throw new HandoffError("Invoice not found.", "BAD_REQUEST");
    if (invoice.isEstimate || invoice.status !== "draft") {
      throw new HandoffError("Only a draft visit invoice can be sent to the cashier.", "CONFLICT");
    }
    if (!invoice.appointmentId || !invoice.patientId) {
      throw new HandoffError("The invoice must belong to a visit with a patient.");
    }

    const lines = await tx
      .select({
        id: invoiceItems.id,
        description: invoiceItems.description,
        quantity: invoiceItems.quantity,
        unitPrice: invoiceItems.unitPrice,
        itemType: invoiceItems.itemType,
        serviceId: invoiceItems.itemId,
        externalSource: services.externalSource,
        externalId: services.externalId,
        requiresServiceCharge: posCatalogMeta.requiresServiceCharge,
      })
      .from(invoiceItems)
      .leftJoin(services, eq(services.id, invoiceItems.itemId))
      .leftJoin(posCatalogMeta, eq(posCatalogMeta.serviceId, invoiceItems.itemId))
      .where(and(eq(invoiceItems.invoiceId, invoice.id), isNull(invoiceItems.deletedAt)));
    if (lines.length === 0) throw new HandoffError("Add at least one charge first.");
    const notPos = lines.filter(
      (l) => l.itemType !== "service" || l.externalSource !== POS_EXTERNAL_SOURCE || !l.externalId,
    );
    if (notPos.length > 0) {
      throw new HandoffError(
        `These lines are not iPos items: ${notPos.map((l) => l.description).join(", ")}. Remove them and pick from the iPos price list.`,
      );
    }

    const [appointment] = await tx
      .select({ startTime: appointments.startTime, doctorId: appointments.doctorId })
      .from(appointments)
      .where(and(eq(appointments.id, invoice.appointmentId), eq(appointments.practiceId, practiceId)))
      .limit(1);
    if (!appointment) throw new HandoffError("Visit not found.", "BAD_REQUEST");
    const doctorUserId = appointment.doctorId ?? input.userId;
    const [link] = await tx
      .select()
      .from(userPosStaffLinks)
      .where(
        and(
          eq(userPosStaffLinks.practiceId, practiceId),
          eq(userPosStaffLinks.userId, doctorUserId),
        ),
      )
      .limit(1);
    if (!link) {
      throw new HandoffError(
        "This doctor is not linked to an iPos staff member yet. An admin can link them in Settings → Vetline iPos.",
      );
    }
    const [owner] = await tx
      .select({ firstName: clients.firstName, lastName: clients.lastName, phone: clients.phone })
      .from(clients)
      .where(and(eq(clients.id, invoice.clientId), eq(clients.practiceId, practiceId)))
      .limit(1);
    const [patient] = await tx
      .select({ name: patients.name, species: patients.species, breed: patients.breed })
      .from(patients)
      .where(and(eq(patients.id, invoice.patientId), eq(patients.practiceId, practiceId)))
      .limit(1);
    if (!owner || !patient) throw new HandoffError("Client or patient not found.", "BAD_REQUEST");

    const handoffLines: HandoffLine[] = lines.map((l) => ({
      itemId: l.externalId!,
      description: l.description,
      quantity: l.quantity,
      unitPrice: Number(l.unitPrice),
      serviceCharge: l.requiresServiceCharge
        ? Math.max(0, Number(input.serviceCharges[l.id] ?? 0))
        : 0,
    }));

    const [existing] = await tx
      .select()
      .from(invoicePosHandoffs)
      .where(
        and(
          eq(invoicePosHandoffs.practiceId, practiceId),
          eq(invoicePosHandoffs.invoiceId, invoice.id),
        ),
      )
      .for("update")
      .limit(1);
    if (existing && !["cancelled", "voided"].includes(existing.state)) {
      throw new HandoffError("This invoice was already sent to the cashier.", "CONFLICT");
    }
    const sendNo = (existing?.sendNo ?? 0) + 1;
    const payload: HandoffPayload = {
      invoiceId: handoffRef(invoice.id, sendNo),
      appointmentId: invoice.appointmentId,
      visitAt: appointment.startTime.toISOString(),
      client: { name: `${owner.firstName} ${owner.lastName}`.trim(), phone: owner.phone },
      patient: { name: patient.name, species: String(patient.species), breed: patient.breed },
      doctor: { staffId: link.posStaffId, name: link.posStaffName },
      assistant: assistant ? { staffId: assistant.id, name: assistant.name } : null,
      note: input.note?.trim() || null,
      lines: handoffLines,
    };
    const sentTotal = handoffLines
      .reduce((sum, l) => sum + cents(l.quantity * l.unitPrice), 0) / 100;

    const values = {
      practiceId,
      invoiceId: invoice.id,
      sendNo,
      state: "pending",
      requestPayload: payload,
      sentTotal: sentTotal.toFixed(2),
      posHandoffId: null,
      posHeldSaleNumber: null,
      posSaleNumber: null,
      warnings: null,
      settledTotal: null,
      settledLines: null,
      settledAt: null,
      variance: false,
      attempts: 0,
      lastError: null,
      nextAttemptAt: new Date(),
      sentAt: null,
      cancelledAt: null,
      cancelReason: null,
      sentByUserId: input.userId,
    };
    let id: string;
    if (existing) {
      await tx.update(invoicePosHandoffs).set(values).where(eq(invoicePosHandoffs.id, existing.id));
      id = existing.id;
    } else {
      const [created] = await tx.insert(invoicePosHandoffs).values(values).returning({ id: invoicePosHandoffs.id });
      id = created!.id;
    }
    await tx.update(invoices).set({ status: "sent" }).where(eq(invoices.id, invoice.id));
    return id;
  });

  return attemptDelivery(db, practiceId, rowId, client);
}

/** Try to deliver one pending hand-off to iPos and record the result. */
export async function attemptDelivery(
  db: Database,
  practiceId: string,
  rowId: string,
  client: PosClient,
): Promise<SendOutcome> {
  const [row] = await withTenant(db, practiceId, (tx) =>
    tx.select().from(invoicePosHandoffs).where(eq(invoicePosHandoffs.id, rowId)).limit(1),
  );
  if (!row) throw new HandoffError("Hand-off not found.", "BAD_REQUEST");
  const payload = row.requestPayload as HandoffPayload;
  try {
    const created = await client.createHandoff(payload, payload.invoiceId);
    const warnings = created.warnings ?? [];
    await withTenant(db, practiceId, (tx) =>
      tx
        .update(invoicePosHandoffs)
        .set({
          state: "held",
          posHandoffId: created.handoffId,
          posHeldSaleNumber: created.heldSaleNumber ?? null,
          warnings,
          attempts: row.attempts + 1,
          lastError: null,
          nextAttemptAt: null,
          sentAt: new Date(),
        })
        .where(eq(invoicePosHandoffs.id, rowId)),
    );
    return { state: "held", heldSaleNumber: created.heldSaleNumber ?? null, warnings };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const attempts = row.attempts + 1;
    // A 4xx (except timeouts) will not fix itself: stop retrying, show the doctor.
    const permanent =
      error instanceof PosApiError && error.status !== null && error.status >= 400 && error.status < 500;
    const giveUp = permanent || attempts >= POS_MAX_SEND_ATTEMPTS;
    await withTenant(db, practiceId, (tx) =>
      tx
        .update(invoicePosHandoffs)
        .set({
          attempts,
          lastError: message,
          nextAttemptAt: giveUp
            ? null
            : new Date(Date.now() + retryDelayMinutes(attempts) * 60_000),
        })
        .where(eq(invoicePosHandoffs.id, rowId)),
    );
    return { state: "pending", error: message };
  }
}

/** Apply what iPos says about one held hand-off. */
async function applyView(db: Database, practiceId: string, row: typeof invoicePosHandoffs.$inferSelect, view: PosHandoffView) {
  if (view.state === "held") return false;
  await withTenant(db, practiceId, async (tx) => {
    if (view.state === "paid") {
      const settled = view.total ?? Number(row.sentTotal);
      await tx
        .update(invoicePosHandoffs)
        .set({
          state: "paid",
          posSaleNumber: view.saleNumber ?? null,
          settledTotal: settled.toFixed(2),
          settledLines: view.lines ?? null,
          settledAt: view.paidAt ? new Date(view.paidAt) : new Date(),
          variance: hasVariance(row.sentTotal, settled),
        })
        .where(eq(invoicePosHandoffs.id, row.id));
      const externalId = `ipos:${view.saleNumber ?? row.id}`;
      const [already] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(eq(payments.externalId, externalId))
        .limit(1);
      if (!already) {
        await tx.insert(payments).values({
          invoiceId: row.invoiceId,
          amount: settled.toFixed(2),
          method: "other",
          externalId,
          notes: `Paid at iPos cashier${view.saleNumber ? ` (${view.saleNumber})` : ""}`,
        });
      }
      await tx
        .update(invoices)
        // iPos is the master for money: the invoice takes the settled total so
        // total, payment and balance agree. The doctor's original total stays
        // in invoice_pos_handoffs.sent_total.
        .set({
          status: "paid",
          subtotal: settled.toFixed(2),
          tax: "0.00",
          total: settled.toFixed(2),
          paidAmount: settled.toFixed(2),
        })
        .where(eq(invoices.id, row.invoiceId));
      // If the doctor already completed the visit (stored as pay-later), settle it.
      await markCompletedVisitCloseoutPaid(
        { db: tx, practiceId },
        {
          appointmentId: (row.requestPayload as HandoffPayload).appointmentId,
          invoiceId: row.invoiceId,
          source: "ipos",
          paymentExternalId: externalId,
        },
      );
    } else {
      // cancelled / voided: give the invoice back to the doctor.
      await tx
        .update(invoicePosHandoffs)
        .set({
          state: view.state,
          cancelledAt: new Date(),
          cancelReason: view.cancelReason ?? null,
        })
        .where(eq(invoicePosHandoffs.id, row.id));
      await tx
        .update(invoices)
        .set({ status: "draft" })
        .where(and(eq(invoices.id, row.invoiceId), eq(invoices.status, "sent")));
    }
  });
  return true;
}

export type HandoffSyncResult = { retried: number; delivered: number; paid: number; cancelled: number; stillWaiting: number };

/** One pass of the status job: retry undelivered hand-offs, then check held ones. */
export async function runPosHandoffSync(
  db: Database,
  practiceId: string,
  client: PosClient = PosClient.fromEnv(),
): Promise<HandoffSyncResult> {
  const result: HandoffSyncResult = { retried: 0, delivered: 0, paid: 0, cancelled: 0, stillWaiting: 0 };
  const due = await withTenant(db, practiceId, (tx) =>
    tx
      .select({ id: invoicePosHandoffs.id })
      .from(invoicePosHandoffs)
      .where(
        and(
          eq(invoicePosHandoffs.practiceId, practiceId),
          eq(invoicePosHandoffs.state, "pending"),
          lte(invoicePosHandoffs.nextAttemptAt, sql`now()`),
        ),
      ),
  );
  for (const { id } of due) {
    result.retried++;
    const outcome = await attemptDelivery(db, practiceId, id, client);
    if (outcome.state === "held") result.delivered++;
  }

  const held = await withTenant(db, practiceId, (tx) =>
    tx
      .select()
      .from(invoicePosHandoffs)
      .where(
        and(eq(invoicePosHandoffs.practiceId, practiceId), eq(invoicePosHandoffs.state, "held")),
      ),
  );
  if (held.length === 0) return result;
  const views = await client.getHandoffs(held.map((h) => (h.requestPayload as HandoffPayload).invoiceId));
  const byRef = new Map(views.map((v) => [v.invoiceId, v]));
  for (const row of held) {
    const view = byRef.get((row.requestPayload as HandoffPayload).invoiceId);
    if (!view || !(await applyView(db, practiceId, row, view))) {
      result.stillWaiting++;
      continue;
    }
    if (view.state === "paid") result.paid++;
    else result.cancelled++;
  }
  return result;
}

