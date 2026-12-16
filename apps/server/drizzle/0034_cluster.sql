CREATE TABLE "cluster_computers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"report" jsonb,
	"reported_at" timestamp with time zone,
	"away_until" timestamp with time zone,
	"away_set_at" timestamp with time zone,
	"paused" boolean DEFAULT false NOT NULL,
	"idle_minutes" integer DEFAULT 10 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cluster_computers_name_unique" UNIQUE("name"),
	CONSTRAINT "cluster_computers_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "cluster_jobs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"image" text NOT NULL,
	"command" text DEFAULT '' NOT NULL,
	"cores" real NOT NULL,
	"memory_gb" real NOT NULL,
	"gpu" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"computer_id" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"note" text,
	"log" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "cluster_jobs" ADD CONSTRAINT "cluster_jobs_computer_id_cluster_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."cluster_computers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cluster_jobs_status_created_at_index" ON "cluster_jobs" USING btree ("status","created_at");