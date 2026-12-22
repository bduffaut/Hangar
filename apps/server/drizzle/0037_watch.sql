CREATE TABLE "blocked_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"address" text NOT NULL,
	"reason" text NOT NULL,
	"by" text,
	"times" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"hits" integer DEFAULT 0 NOT NULL,
	"last_hit_at" timestamp with time zone,
	CONSTRAINT "blocked_addresses_address_unique" UNIQUE("address")
);
--> statement-breakpoint
CREATE TABLE "traffic_addresses" (
	"address" text NOT NULL,
	"day" text NOT NULL,
	"country" text,
	"agent" text,
	"app" text DEFAULT '' NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"refused" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"blocked" integer DEFAULT 0 NOT NULL,
	"attacks" integer DEFAULT 0 NOT NULL,
	"kinds" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "traffic_addresses_address_day_pk" PRIMARY KEY("address","day")
);
--> statement-breakpoint
CREATE TABLE "traffic_buckets" (
	"at" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"app" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"refused" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"attacks" integer DEFAULT 0 NOT NULL,
	"blocked" integer DEFAULT 0 NOT NULL,
	"bytes" double precision DEFAULT 0 NOT NULL,
	"ms" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "traffic_buckets_at_source_app_pk" PRIMARY KEY("at","source","app")
);
--> statement-breakpoint
CREATE TABLE "traffic_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"address" text NOT NULL,
	"app" text NOT NULL,
	"host" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer NOT NULL,
	"kind" text
);
--> statement-breakpoint
ALTER TABLE "security_events" ADD COLUMN "what" text;--> statement-breakpoint
ALTER TABLE "security_events" ADD COLUMN "target" text;--> statement-breakpoint
CREATE INDEX "traffic_addresses_day_index" ON "traffic_addresses" USING btree ("day");--> statement-breakpoint
CREATE INDEX "traffic_requests_at_index" ON "traffic_requests" USING btree ("at");--> statement-breakpoint
CREATE INDEX "traffic_requests_address_at_index" ON "traffic_requests" USING btree ("address","at");