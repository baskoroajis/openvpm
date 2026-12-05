CREATE TABLE "invoice_pos_handoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"practice_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"send_no" integer DEFAULT 1 NOT NULL,
	"state" varchar(16) DEFAULT 'pending' NOT NULL,
	"request_payload" jsonb NOT NULL,
	"sent_total" numeric(12, 2) NOT NULL,
	"pos_handoff_id" varchar(160),
	"pos_held_sale_number" varchar(64),
	"pos_sale_number" varchar(64),
	"warnings" jsonb,
	"settled_total" numeric(12, 2),
	"settled_lines" jsonb,
	"settled_at" timestamp with time zone,
	"variance" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_attempt_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"sent_by_user_id" uuid
);
--> statement-breakpoint
ALTER TABLE "invoice_pos_handoffs" ADD CONSTRAINT "invoice_pos_handoffs_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "public"."practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_pos_handoffs" ADD CONSTRAINT "invoice_pos_handoffs_invoice_tenant_fk" FOREIGN KEY ("practice_id","invoice_id") REFERENCES "public"."invoices"("practice_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_pos_handoffs_invoice_uq" ON "invoice_pos_handoffs" USING btree ("practice_id","invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_pos_handoffs_state_idx" ON "invoice_pos_handoffs" USING btree ("practice_id","state","next_attempt_at");