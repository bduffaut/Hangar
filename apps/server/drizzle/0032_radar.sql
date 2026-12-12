ALTER TYPE "public"."alert_kind" ADD VALUE 'security_finding';--> statement-breakpoint
CREATE TABLE "module_state" (
	"module" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "module_state_module_key_pk" PRIMARY KEY("module","key")
);
--> statement-breakpoint
CREATE TABLE "radar_findings" (
	"key" text PRIMARY KEY NOT NULL,
	"check" text NOT NULL,
	"sweep" text NOT NULL,
	"severity" text NOT NULL,
	"project_id" uuid,
	"title" text NOT NULL,
	"detail" text NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fix" jsonb,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"ignored_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" text NOT NULL,
	"ip" text NOT NULL,
	"subject" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "radar_findings" ADD CONSTRAINT "radar_findings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "radar_findings_resolved_at_index" ON "radar_findings" USING btree ("resolved_at");--> statement-breakpoint
CREATE INDEX "radar_findings_project_id_index" ON "radar_findings" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "security_events_at_index" ON "security_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "security_events_kind_at_index" ON "security_events" USING btree ("kind","at");