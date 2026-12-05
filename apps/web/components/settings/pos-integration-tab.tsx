"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PlugZap,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";

const selectClass =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

function Row({ label, ok, children }: { label: string; ok?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-2.5 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 text-right font-medium">
        {ok === true && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
        {ok === false && <XCircle className="h-4 w-4 text-destructive" />}
        {children}
      </span>
    </div>
  );
}

function formatWhen(value: Date | string | null | undefined): string {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

/** Settings → Vetline iPos: connection, price list sync, doctor ↔ staff links. */
export function PosIntegrationTab() {
  const utils = trpc.useUtils();
  const status = trpc.posIntegration.status.useQuery();
  const links = trpc.posIntegration.listStaffLinks.useQuery();
  const posStaff = trpc.posIntegration.listPosStaff.useQuery(undefined, {
    enabled: status.data?.configured === true,
    retry: false,
  });
  const [testResult, setTestResult] = useState<
    { ok: true; catalogItems: number; staff: number } | { ok: false; error: string } | null
  >(null);

  const test = trpc.posIntegration.testConnection.useMutation({
    onSuccess: (result) => setTestResult(result),
    onError: (error) => setTestResult({ ok: false, error: error.message }),
  });
  const refresh = trpc.posIntegration.refreshCatalog.useMutation({
    onSuccess: async (result) => {
      toast.success(
        `Price list updated: ${result.created} new, ${result.updated} changed, ${result.removed} removed`,
      );
      await utils.posIntegration.status.invalidate();
      await utils.billing.listServices.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });
  const setLink = trpc.posIntegration.setStaffLink.useMutation({
    onSuccess: async () => {
      toast.success("Link saved");
      await utils.posIntegration.listStaffLinks.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  if (status.isLoading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading Vetline iPos settings...
      </div>
    );
  }
  if (status.error || !status.data) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        Could not load the iPos settings: {status.error?.message}
      </div>
    );
  }
  const s = status.data;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-heading text-lg font-semibold">Vetline iPos</h3>
        <p className="text-sm text-muted-foreground">
          The price list comes from iPos. Visits are sent to the cashier in iPos, where the
          payment is taken. Connection details are set on the server, not here.
        </p>
      </div>

      <section className="rounded-lg border border-border bg-card p-5">
        <h4 className="mb-2 font-medium">Connection</h4>
        <Row label="Integration switched on" ok={s.enabled}>
          {s.enabled ? "Yes" : "No (POS_HANDOFF_ENABLED)"}
        </Row>
        <Row label="iPos address" ok={s.baseUrl !== null}>
          {s.baseUrl ?? "Not set (IPOS_BASE_URL)"}
        </Row>
        <Row label="API key" ok={s.hasApiKey}>
          {s.hasApiKey ? "Set" : "Not set (IPOS_API_KEY)"}
        </Row>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!s.configured || test.isPending}
            onClick={() => test.mutate()}
          >
            {test.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="mr-2 h-4 w-4" />
            )}
            Test connection
          </Button>
          {testResult?.ok === true && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Connected: {testResult.catalogItems} items, {testResult.staff} staff
            </span>
          )}
          {testResult?.ok === false && (
            <span className="flex items-center gap-1.5 text-sm text-destructive">
              <XCircle className="h-4 w-4" />
              {testResult.error}
            </span>
          )}
        </div>
        {!s.configured && (
          <p className="mt-3 text-sm text-muted-foreground">
            Set <code>POS_HANDOFF_ENABLED=true</code>, <code>IPOS_BASE_URL</code> and{" "}
            <code>IPOS_API_KEY</code> in the server environment and restart the app.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h4 className="font-medium">Price list from iPos</h4>
          <Button
            size="sm"
            disabled={!s.configured || refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Refresh price list
          </Button>
        </div>
        <Row label="Items copied from iPos">{s.syncedServices}</Row>
        <Row label="Items that track stock in iPos">{s.stockTrackedItems}</Row>
        <Row label="Last refresh" ok={s.lastStatus === null ? undefined : s.lastStatus === "ok"}>
          {formatWhen(s.lastSyncAt)}
        </Row>
        {s.lastResult && s.lastStatus === "ok" && (
          <Row label="Last result">
            {s.lastResult.seen} seen · {s.lastResult.created} new · {s.lastResult.updated} changed ·{" "}
            {s.lastResult.removed} removed
          </Row>
        )}
        {s.lastStatus === "error" && s.lastError && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span>The last refresh failed: {s.lastError}</span>
          </div>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          Prices and items are changed in iPos only. They are read-only here and refresh
          automatically every few minutes.
        </p>
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h4 className="mb-1 font-medium">Doctors and iPos staff</h4>
        <p className="mb-3 text-sm text-muted-foreground">
          Link each doctor to their iPos staff record once. It fills in &ldquo;performed by&rdquo; on
          the cashier&rsquo;s sale.
        </p>
        {posStaff.error && (
          <p className="mb-3 text-sm text-destructive">
            Could not load iPos staff: {posStaff.error.message}
          </p>
        )}
        {links.isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : links.data && links.data.length > 0 ? (
          <div className="divide-y divide-border">
            {links.data.map((doctor) => (
              <div
                key={doctor.userId}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{doctor.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{doctor.email}</div>
                </div>
                <select
                  className={`${selectClass} sm:w-64`}
                  aria-label={`iPos staff for ${doctor.name}`}
                  value={doctor.posStaffId ?? ""}
                  disabled={!s.configured || !posStaff.data || setLink.isPending}
                  onChange={(e) =>
                    setLink.mutate({
                      userId: doctor.userId,
                      posStaffId: e.target.value === "" ? null : e.target.value,
                    })
                  }
                >
                  <option value="">Not linked</option>
                  {doctor.posStaffId && !posStaff.data?.some((p) => p.id === doctor.posStaffId) && (
                    <option value={doctor.posStaffId}>{doctor.posStaffName} (not in iPos list)</option>
                  )}
                  {posStaff.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.type})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No doctors found. Mark a user as a veterinarian under Staff first.
          </p>
        )}
      </section>
    </div>
  );
}
