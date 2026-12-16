CREATE TABLE "demo_resets" (
	"day" date PRIMARY KEY NOT NULL,
	"reset_at" timestamp with time zone DEFAULT now() NOT NULL
);
