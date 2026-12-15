CREATE TABLE "ai_questions" (
	"key" text PRIMARY KEY NOT NULL,
	"question" text NOT NULL,
	"model" text NOT NULL,
	"query" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
