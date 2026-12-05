import { z } from "zod";

/** Response contracts of the iPos integration API (SPEC §3). */

export const posCatalogItemSchema = z.object({
  id: z.string().min(1).max(160),
  code: z.string().max(200).nullable().optional(),
  name: z.string().min(1).max(500),
  category: z.string().max(200).nullable().optional(),
  price: z.number().min(0),
  isService: z.boolean(),
  taxRate: z.number().min(0).default(0),
  priceEditable: z.boolean().default(false),
  requiresServiceCharge: z.boolean().default(false),
  active: z.boolean().default(true),
  stock: z.number().nullable().default(null),
  unit: z.string().max(100).nullable().default(null),
  updatedAt: z.string().nullable().optional(),
});
export type PosCatalogItem = z.infer<typeof posCatalogItemSchema>;

export const posCatalogResponseSchema = z.object({
  data: z.array(posCatalogItemSchema),
  next: z.string().nullable().optional(),
});

export const posStaffSchema = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(255),
  type: z.string().max(50),
});
export type PosStaff = z.infer<typeof posStaffSchema>;

export const posStaffResponseSchema = z.object({ data: z.array(posStaffSchema) });

export const posHandoffLineSchema = z.object({
  itemId: z.string(),
  description: z.string().optional(),
  quantity: z.number(),
  unitPrice: z.number(),
  discount: z.number().optional(),
  lineTotal: z.number().optional(),
});

export const posHandoffCreatedSchema = z.object({
  handoffId: z.string().min(1),
  heldSaleNumber: z.string().nullable().optional(),
  state: z.string(),
  warnings: z.array(z.record(z.string(), z.unknown())).optional(),
});
export type PosHandoffCreated = z.infer<typeof posHandoffCreatedSchema>;

export const posHandoffViewSchema = z.object({
  invoiceId: z.string(),
  heldSaleNumber: z.string().nullable().optional(),
  state: z.enum(["held", "paid", "cancelled", "voided"]),
  saleNumber: z.string().nullable().optional(),
  paidAt: z.string().nullable().optional(),
  total: z.number().nullable().optional(),
  lines: z.array(posHandoffLineSchema).nullable().optional(),
  payments: z
    .array(z.object({ method: z.string(), amount: z.number() }))
    .nullable()
    .optional(),
  cancelReason: z.string().nullable().optional(),
});
export type PosHandoffView = z.infer<typeof posHandoffViewSchema>;

export const posHandoffViewsSchema = z.object({ data: z.array(posHandoffViewSchema) });
