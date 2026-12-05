"use client";

import { trpc } from "@/lib/trpc";
import { addressLabels } from "./address-labels";

export function useAddressLabels() {
  const { data } = trpc.billing.getTaxConfig.useQuery(undefined, {
    staleTime: 5 * 60 * 1000,
  });
  return addressLabels(data?.country);
}
