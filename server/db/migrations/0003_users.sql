CREATE TYPE "public"."user_role" AS ENUM('manager', 'broker', 'visitor');--> statement-breakpoint
CREATE TABLE "ai_user_usage" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"requests" integer NOT NULL,
	CONSTRAINT "ai_user_usage_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"oid" text NOT NULL,
	"display_name" text NOT NULL,
	"role" "user_role" DEFAULT 'visitor' NOT NULL,
	"broker" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_broker" CHECK (("users"."role" = 'broker') = ("users"."broker" is not null))
);
--> statement-breakpoint
ALTER TABLE "ai_user_usage" ADD CONSTRAINT "ai_user_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_oid_idx" ON "users" USING btree ("oid");