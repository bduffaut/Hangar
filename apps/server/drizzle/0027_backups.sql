CREATE TYPE "public"."backup_run_kind" AS ENUM('backup', 'check', 'restore');--> statement-breakpoint
CREATE TYPE "public"."backup_run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');--> statement-breakpoint
ALTER TYPE "public"."alert_kind" ADD VALUE 'backup_failed';--> statement-breakpoint
CREATE TABLE "backup_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" "backup_run_kind" NOT NULL,
	"status" "backup_run_status" DEFAULT 'running' NOT NULL,
	"project_id" uuid,
	"from_run_id" uuid,
	"bytes_added" bigint,
	"bytes_total" bigint,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "backup_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"run_id" uuid NOT NULL,
	"project_id" uuid,
	"name" text NOT NULL,
	"service" text,
	"path" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"bytes" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backup_runs" ADD CONSTRAINT "backup_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_snapshots" ADD CONSTRAINT "backup_snapshots_run_id_backup_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."backup_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_snapshots" ADD CONSTRAINT "backup_snapshots_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "backup_runs_kind_started_at_index" ON "backup_runs" USING btree ("kind","started_at");--> statement-breakpoint
CREATE INDEX "backup_snapshots_project_id_created_at_index" ON "backup_snapshots" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "backup_snapshots_run_id_index" ON "backup_snapshots" USING btree ("run_id");