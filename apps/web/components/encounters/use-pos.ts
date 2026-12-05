"use client";

import { trpc } from "@/lib/trpc";

/** Whether Vetline iPos is switched on for this deployment (cached). */
export function usePosMode(): { posMode: boolean; ready: boolean } {
  const query = trpc.posIntegration.chargeCatalog.useQuery(undefined, {
    staleTime: 60 * 1000,
  });
  return { posMode: query.data?.enabled === true, ready: query.isSuccess };
}

/** Cashier hand-off state ("pending" | "held" | "paid" | "cancelled" | "voided") of an invoice. */
export function usePosHandoffState(invoiceId: string | null | undefined): string | null {
  const query = trpc.posIntegration.handoffStates.useQuery(
    { invoiceIds: invoiceId ? [invoiceId] : [] },
    { enabled: Boolean(invoiceId), refetchInterval: 15_000 },
  );
  return query.data?.[0]?.state ?? null;
}
