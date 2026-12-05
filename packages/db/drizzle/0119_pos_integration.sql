CREATE TABLE "pos_catalog_meta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"practice_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"pos_item_id" varchar(160) NOT NULL,
	"is_service" boolean DEFAULT true NOT NULL,
	"stock" numeric(13, 3),
	"unit" varchar(32),
	"price_editable" boolean DEFAULT false NOT NULL,
	"requires_service_charge" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pos_sync_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"practice_id" uuid NOT NULL,
	"last_catalog_sync_at" timestamp with time zone,
	"last_catalog_status" varchar(16),
	"last_catalog_error" text,
	"catalog_watermark" timestamp with time zone,
	"items_seen" integer DEFAULT 0 NOT NULL,
	"items_created" integer DEFAULT 0 NOT NULL,
	"items_updated" integer DEFAULT 0 NOT NULL,
	"items_removed" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_pos_staff_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"practice_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"pos_staff_id" varchar(160) NOT NULL,
	"pos_staff_name" varchar(255) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos_catalog_meta" ADD CONSTRAINT "pos_catalog_meta_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "public"."practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_catalog_meta" ADD CONSTRAINT "pos_catalog_meta_service_tenant_fk" FOREIGN KEY ("practice_id","service_id") REFERENCES "public"."services"("practice_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_sync_state" ADD CONSTRAINT "pos_sync_state_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "public"."practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_pos_staff_links" ADD CONSTRAINT "user_pos_staff_links_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "public"."practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_pos_staff_links" ADD CONSTRAINT "user_pos_staff_links_user_tenant_fk" FOREIGN KEY ("practice_id","user_id") REFERENCES "public"."users"("practice_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pos_catalog_meta_service_uq" ON "pos_catalog_meta" USING btree ("practice_id","service_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pos_catalog_meta_pos_item_uq" ON "pos_catalog_meta" USING btree ("practice_id","pos_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pos_sync_state_practice_uq" ON "pos_sync_state" USING btree ("practice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_pos_staff_links_user_uq" ON "user_pos_staff_links" USING btree ("practice_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_pos_staff_links_staff_uq" ON "user_pos_staff_links" USING btree ("practice_id","pos_staff_id");--> statement-breakpoint
CREATE INDEX "user_pos_staff_links_practice_idx" ON "user_pos_staff_links" USING btree ("practice_id");