"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";

export type PosSendLine = {
  id: string;
  description: string;
  requiresServiceCharge: boolean;
};

const selectClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

/**
 * Cashier hand-off for a visit invoice: status badge once sent, and the
 * "Send to cashier" form (assistant, doctor service charge) while it is a draft.
 */
export function PosSendPanel({
  invoiceId,
  isDraft,
  lines,
  formatMoney,
  disabled,
}: {
  invoiceId: string;
  isDraft: boolean;
  lines: PosSendLine[];
  formatMoney: (value: number | string) => string;
  /** True while there are unsaved charge edits: sending would miss them. */
  disabled: boolean;
}) {
  const utils = trpc.useUtils();
  const [assistantId, setAssistantId] = useState("");
  const [note, setNote] = useState("");
  const [charges, setCharges] = useState<Record<string, string>>({});

  const states = trpc.posIntegration.handoffStates.useQuery(
    { invoiceIds: [invoiceId] },
    {
      refetchInterval: (query) => {
        const state = query.state.data?.[0]?.state;
        return state === "held" || state === "pending" ? 15_000 : false;
      },
    },
  );
  const staff = trpc.posIntegration.listPosStaff.useQuery(undefined, {
    enabled: isDraft,
    retry: false,
  });
  const send = trpc.posIntegration.sendToCashier.useMutation({
    onSuccess: async (result) => {
      if (result.state === "held") {
        toast.success(`Sent to cashier${result.heldSaleNumber ? ` · ${result.heldSaleNumber}` : ""}`);
      } else {
        toast.message("iPos could not be reached. It will be retried automatically.");
      }
      await utils.posIntegration.handoffStates.invalidate();
      await utils.billing.listInvoices.invalidate();
      await utils.billing.getInvoice.invalidate({ id: invoiceId });
      await utils.encounters.getCloseout.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const handoff = states.data?.[0] ?? null;
  const chargeLines = lines.filter((l) => l.requiresServiceCharge);

  function submit() {
    const serviceCharges: Record<string, number> = {};
    for (const line of chargeLines) {
      const value = Number(charges[line.id] ?? 0);
      if (Number.isFinite(value) && value > 0) serviceCharges[line.id] = value;
    }
    send.mutate({
      invoiceId,
      assistantStaffId: assistantId || null,
      serviceCharges,
      note: note.trim() || null,
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {handoff ? (
        <div
          role="status"
          className={
            "flex items-start gap-2 rounded-md border p-3 text-sm " +
            (handoff.state === "paid"
              ? "border-emerald-500/40 bg-emerald-500/10"
              : handoff.state === "cancelled" || handoff.state === "voided"
                ? "border-destructive/40 bg-destructive/5"
                : "border-amber-500/40 bg-amber-500/10")
          }
        >
          {handoff.state === "paid" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          ) : handoff.state === "cancelled" || handoff.state === "voided" ? (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          ) : (
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          )}
          <div className="min-w-0">
            {handoff.state === "held" && (
              <>
                <p className="font-medium">Waiting for payment</p>
                <p className="text-xs text-muted-foreground">
                  Sent to the cashier{handoff.heldSaleNumber ? ` as ${handoff.heldSaleNumber}` : ""}. The cashier
                  can still change lines and prices.
                </p>
              </>
            )}
            {handoff.state === "pending" && (
              <>
                <p className="font-medium">Not delivered to the cashier yet</p>
                <p className="text-xs text-muted-foreground">
                  {handoff.lastError ?? "Waiting to send."} It is retried automatically.
                </p>
              </>
            )}
            {handoff.state === "paid" && (
              <>
                <p className="font-medium">
                  Paid at iPos{handoff.saleNumber ? ` · ${handoff.saleNumber}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Settled in iPos: {formatMoney(handoff.settledTotal ?? handoff.sentTotal)}
                  {handoff.variance
                    ? ` (the cashier changed the total from ${formatMoney(handoff.sentTotal)})`
                    : ""}
                  .
                </p>
              </>
            )}
            {(handoff.state === "cancelled" || handoff.state === "voided") && (
              <>
                <p className="font-medium">
                  {handoff.state === "cancelled" ? "Cancelled by the cashier" : "Voided in iPos"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {handoff.cancelReason ? `${handoff.cancelReason}. ` : ""}The invoice is back as a draft. You
                  can correct it and send it again.
                </p>
              </>
            )}
            {Array.isArray(handoff.warnings) && handoff.warnings.length > 0 ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-3 w-3" />
                iPos reported {handoff.warnings.length} warning
                {handoff.warnings.length === 1 ? "" : "s"} (for example low stock). The cashier will see them.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {isDraft ? (
        <div className="flex flex-col gap-3 rounded-md border border-border p-3">
          <p className="text-sm font-medium">Send to cashier</p>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Assisted by
            <select
              className={selectClass}
              value={assistantId}
              onChange={(e) => setAssistantId(e.target.value)}
              disabled={send.isPending || !staff.data}
            >
              <option value="">No assistant</option>
              {staff.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.type})
                </option>
              ))}
            </select>
          </label>
          {staff.error ? (
            <p className="text-xs text-destructive">Could not load iPos staff: {staff.error.message}</p>
          ) : null}
          {chargeLines.map((line) => (
            <label key={line.id} className="flex flex-col gap-1 text-xs text-muted-foreground">
              Doctor service charge · {line.description}
              <Input
                type="number"
                min={0}
                step="1000"
                inputMode="numeric"
                value={charges[line.id] ?? ""}
                placeholder="0"
                onChange={(e) => setCharges((c) => ({ ...c, [line.id]: e.target.value }))}
                disabled={send.isPending}
              />
            </label>
          ))}
          {chargeLines.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              The service charge is not billed to the customer. The cashier can still change it.
            </p>
          ) : null}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Note for the cashier (optional)
            <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} disabled={send.isPending} />
          </label>
          <Button onClick={submit} disabled={disabled || send.isPending}>
            {send.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Send to cashier
          </Button>
          {disabled ? (
            <p className="text-xs text-muted-foreground">Save the visit invoice first, then send it.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
