CREATE TABLE "app_stops" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"part" text,
	"reason" text NOT NULL,
	"exit_code" integer,
	"times" integer DEFAULT 1 NOT NULL,
	"first_at" timestamp with time zone NOT NULL,
	"last_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cluster_computers" ADD COLUMN "is_server" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "radar_findings" ADD COLUMN "ignored_reason" text;--> statement-breakpoint
ALTER TABLE "app_stops" ADD CONSTRAINT "app_stops_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_stops_project_id_last_at_index" ON "app_stops" USING btree ("project_id","last_at");--> statement-breakpoint
CREATE INDEX "app_stops_last_at_index" ON "app_stops" USING btree ("last_at");