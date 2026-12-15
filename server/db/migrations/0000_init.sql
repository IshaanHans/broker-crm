CREATE TYPE "public"."activity_kind" AS ENUM('note', 'status', 'broker', 'created');--> statement-breakpoint
CREATE TYPE "public"."lead_status" AS ENUM('Cold', 'Outbound Sent', 'Quote Sent', 'Signed', 'Lost');--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" "activity_kind" NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" text PRIMARY KEY NOT NULL,
	"client_name" text NOT NULL,
	"entity_type" text NOT NULL,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text NOT NULL,
	"address" text NOT NULL,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"industry" text NOT NULL,
	"annual_revenue" bigint NOT NULL,
	"employees" integer NOT NULL,
	"broker" text NOT NULL,
	"status" "lead_status" NOT NULL,
	"created_date" date NOT NULL,
	"status_changed_date" date NOT NULL,
	"signed_date" date,
	"insurance_type" text,
	"premium" numeric(12, 2),
	"lost_from" "lead_status",
	"lost_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leads_signed_date" CHECK (("leads"."status" = 'Signed') = ("leads"."signed_date" is not null)),
	CONSTRAINT "leads_lost_from" CHECK ("leads"."lost_from" is null or ("leads"."status" = 'Lost' and "leads"."lost_from" in ('Cold', 'Outbound Sent', 'Quote Sent'))),
	CONSTRAINT "leads_premium" CHECK ("leads"."premium" is null or "leads"."premium" >= 0)
);
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_lead_idx" ON "activities" USING btree ("lead_id","at");--> statement-breakpoint
CREATE INDEX "leads_broker_idx" ON "leads" USING btree ("broker");--> statement-breakpoint
CREATE INDEX "leads_status_idx" ON "leads" USING btree ("status");