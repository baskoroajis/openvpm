"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { Search, Plus, Users } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/common/empty-state";
import { TableSkeleton } from "@/components/common/loading";
import { CLIENT_SEARCH_MAX_LENGTH } from "@/lib/clients/policy";
import { formatClinicalDate } from "@/lib/records/clinical-dates";
import { useLocale } from "@/lib/i18n/locale-provider";

function canManageClientsRole(role?: string | null): boolean {
  return (
    role === "admin" ||
    role === "veterinarian" ||
    role === "technician" ||
    role === "front_desk"
  );
}

export default function ClientsPage() {
  const router = useRouter();
  const { t } = useLocale();
  const { data: session } = useSession();
  const [search, setSearch] = useState("");
  const trimmedSearch = search.trim();
  const hasSearch = trimmedSearch.length > 0;
  const canManageClients = canManageClientsRole(session?.user?.role);

  const { data, isLoading, error } = trpc.clients.list.useQuery({
    search: hasSearch ? trimmedSearch : undefined,
    limit: 25,
    offset: 0,
  });
  const clientsMissing = !isLoading && !error && !data;
  const verifiedClientList = error || clientsMissing || !data ? null : data;
  const clientListTimeZone = verifiedClientList
    ? verifiedClientList.timezone
    : null;

  return (
    <div>
      <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold">{t("page.clients.heading")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("page.clients.subheading")}
          </p>
        </div>
        {canManageClients && (
          <Button
            onClick={() => router.push("/clients/new")}
            className="h-11 w-full sm:h-10 sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" />
            {t("page.clients.newClient")}
          </Button>
        )}
      </div>

      <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="relative w-full min-w-0 sm:max-w-sm sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("page.clients.searchPlaceholder")}
            value={search}
            maxLength={CLIENT_SEARCH_MAX_LENGTH}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 pl-9 sm:h-10"
          />
        </div>
        {verifiedClientList && (
          <p className="text-sm text-muted-foreground sm:shrink-0">
            {verifiedClientList.total}{" "}
            {t(
              verifiedClientList.total !== 1
                ? "page.clients.countPlural"
                : "page.clients.countSingular",
            )}
          </p>
        )}
      </div>

      {error || clientsMissing ? (
        <div className="mt-6 rounded-lg border border-destructive bg-destructive/10 p-4 text-sm text-destructive">
          {error?.message ?? t("page.clients.loadError")}
        </div>
      ) : isLoading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : verifiedClientList && verifiedClientList.items.length > 0 ? (
        <>
          <div className="mt-6 space-y-3 sm:hidden">
            {verifiedClientList.items.map((client) => {
              const fullName = `${client.firstName} ${client.lastName}`;

              return (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => router.push(`/clients/${client.id}`)}
                  aria-label={`Open client ${fullName}`}
                  className="min-h-11 w-full min-w-0 overflow-hidden rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                >
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {fullName}
                  </span>
                  <span className="mt-2 block min-w-0 space-y-1 text-sm text-muted-foreground">
                    <span className="block truncate">
                      {client.phone || t("page.clients.noPhone")}
                    </span>
                    <span className="block truncate">
                      {client.email || t("page.clients.noEmail")}
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-3 text-xs">
                      <span className="truncate">
                        {client.city || t("page.clients.cityNotListed")}
                      </span>
                      <span className="shrink-0">
                        {t("page.clients.added")}{" "}
                        {formatClinicalDate(
                          client.createdAt,
                          clientListTimeZone,
                          "—"
                        )}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-6 hidden overflow-x-auto rounded-lg border border-border sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  {t("page.clients.table.name")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  {t("page.clients.table.email")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  {t("page.clients.table.phone")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  {t("page.clients.table.city")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  {t("page.clients.table.created")}
                </th>
              </tr>
            </thead>
            <tbody>
              {verifiedClientList.items.map((client) => (
                <tr
                  key={client.id}
                  onClick={() => router.push(`/clients/${client.id}`)}
                  className="cursor-pointer border-b border-border last:border-0 hover:bg-muted/30 transition-colors"
                >
                  <td className="px-4 py-3 font-medium">
                    {client.firstName} {client.lastName}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {client.email || "\u2014"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {client.phone || "\u2014"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {client.city || "\u2014"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatClinicalDate(
                      client.createdAt,
                      clientListTimeZone,
                      "\u2014"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      ) : (
        <EmptyState
          className="mt-6"
          icon={Users}
          title={t(
            hasSearch
              ? "page.clients.emptySearchTitle"
              : "page.clients.emptyTitle",
          )}
          description={t(
            hasSearch
              ? "page.clients.emptySearchDescription"
              : "page.clients.emptyDescription",
          )}
          action={
            !hasSearch && canManageClients
              ? {
                  label: t("page.clients.addFirst"),
                  onClick: () => router.push("/clients/new"),
                  icon: Plus,
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
